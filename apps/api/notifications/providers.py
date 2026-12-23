"""Push providers. FCM in staging and production; a fake one in development and tests."""

import enum
import json
import logging
import threading
from dataclasses import dataclass, field
from typing import Protocol

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

log = logging.getLogger(__name__)


class PushResult(enum.Enum):
    SENT = "sent"
    INVALID_TOKEN = "invalid_token"  # noqa: S105 (not a secret)
    # the app was removed or the token expired: delete it
    RETRY = "retry"  # a temporary problem at the provider


@dataclass(frozen=True)
class Push:
    token: str
    title: str
    body: str
    data: dict[str, str]


class PushProvider(Protocol):
    def send(self, push: Push) -> PushResult: ...


@dataclass
class FakePushProvider:
    """Keeps pushes in memory. Tokens starting with "invalid" act like removed apps."""

    sent: list[Push] = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock)

    def send(self, push: Push) -> PushResult:
        if push.token.startswith("invalid"):
            return PushResult.INVALID_TOKEN
        with self.lock:
            self.sent.append(push)
        return PushResult.SENT


class FcmPushProvider:
    """Firebase Cloud Messaging, HTTP v1 API, with a service account from FCM_SERVICE_ACCOUNT_FILE.

    https://firebase.google.com/docs/cloud-messaging/send/v1-api
    """

    SCOPE = "https://www.googleapis.com/auth/firebase.messaging"

    def __init__(self, project_id: str, service_account_file: str) -> None:
        from google.oauth2 import service_account

        self.url = f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
        self.credentials = service_account.Credentials.from_service_account_file(  # type: ignore[no-untyped-call]
            service_account_file, scopes=[self.SCOPE]
        )
        self.session = requests.Session()
        self.lock = threading.Lock()

    def _token(self) -> str:
        from google.auth.transport.requests import Request

        with self.lock:
            if not self.credentials.valid:
                self.credentials.refresh(Request())
            return str(self.credentials.token)

    def send(self, push: Push) -> PushResult:
        message = {
            "message": {
                "token": push.token,
                "notification": {"title": push.title, "body": push.body},
                "data": push.data,
                "android": {"priority": "high", "notification": {"channel_id": "default"}},
            }
        }
        try:
            response = self.session.post(
                self.url,
                data=json.dumps(message),
                headers={"Authorization": f"Bearer {self._token()}", "Content-Type": "application/json"},
                timeout=10,
            )
        except requests.RequestException:
            return PushResult.RETRY
        if response.status_code == 200:
            return PushResult.SENT
        if response.status_code == 404 or "UNREGISTERED" in response.text:
            return PushResult.INVALID_TOKEN
        if response.status_code == 400 and "registration token" in response.text.lower():
            return PushResult.INVALID_TOKEN
        log.warning("FCM send failed with status %s", response.status_code)  # never log the token
        return PushResult.RETRY


_provider: PushProvider | None = None


def get_provider() -> PushProvider:
    global _provider
    if _provider is None:
        if settings.PUSH_PROVIDER == "fcm":
            if not settings.FCM_PROJECT_ID or not settings.FCM_SERVICE_ACCOUNT_FILE:
                raise ImproperlyConfigured("Set FCM_PROJECT_ID and FCM_SERVICE_ACCOUNT_FILE in .env")
            _provider = FcmPushProvider(settings.FCM_PROJECT_ID, settings.FCM_SERVICE_ACCOUNT_FILE)
        elif settings.PUSH_PROVIDER == "fake":
            if settings.ENVIRONMENT == "production":
                raise ImproperlyConfigured("The fake push provider cannot be used in production")
            _provider = FakePushProvider()
        else:
            raise ImproperlyConfigured("PUSH_PROVIDER must be fcm or fake")
    return _provider


def set_provider(provider: PushProvider | None) -> None:
    """For tests."""
    global _provider
    _provider = provider
