"""Payment providers. Google Play in the app; a fake one for development and tests.

Google Play Developer API, checked December 2026:
- Purchase status: GET .../applications/{packageName}/purchases/productsv2/tokens/{token}
  (purchases.productsv2.getproductpurchasev2), returning ProductPurchaseV2.
- Consume: POST .../applications/{packageName}/purchases/products/{productId}/tokens/{token}:consume.
  Consuming also acknowledges; an unacknowledged purchase is refunded after three days.
- Voided purchases: GET .../applications/{packageName}/purchases/voidedpurchases (last 30 days).
- OAuth scope: https://www.googleapis.com/auth/androidpublisher
"""

import enum
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from core.errors import ApiError


class PurchaseState(enum.Enum):
    PURCHASED = "PURCHASED"
    PENDING = "PENDING"
    CANCELLED = "CANCELLED"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class Purchase:
    token: str
    state: PurchaseState
    product_id: str
    quantity: int
    order_id: str
    account_ref: str  # obfuscatedExternalAccountId
    profile_ref: str  # obfuscatedExternalProfileId
    is_test: bool


@dataclass(frozen=True)
class Voided:
    token: str
    order_id: str
    voided_at: datetime
    quantity: int | None  # None: the whole purchase


class PaymentProvider(Protocol):
    name: str

    def get_purchase(self, token: str) -> Purchase: ...

    def consume(self, product_id: str, token: str) -> None: ...

    def voided_since(self, since: datetime) -> list[Voided]: ...

    def check_webhook(self, authorization: str | None) -> bool: ...


@dataclass
class FakePaymentProvider:
    """Purchases are set up by tests with `add`. Tokens are never sent anywhere."""

    name: str = "google_play"
    purchases: dict[str, Purchase] = field(default_factory=dict)
    consumed: list[str] = field(default_factory=list)
    voided: list[Voided] = field(default_factory=list)
    webhook_secret: str = "test-webhook"  # noqa: S105 (only for the fake)

    def add(self, purchase: Purchase) -> None:
        self.purchases[purchase.token] = purchase

    def get_purchase(self, token: str) -> Purchase:
        purchase = self.purchases.get(token)
        if purchase is None:
            raise ApiError(400, "purchase_not_found", "Google Play does not know this purchase")
        return purchase

    def consume(self, product_id: str, token: str) -> None:
        self.consumed.append(token)

    def voided_since(self, since: datetime) -> list[Voided]:
        return [v for v in self.voided if v.voided_at >= since]

    def check_webhook(self, authorization: str | None) -> bool:
        return authorization == f"Bearer {self.webhook_secret}"


class GooglePlayProvider:
    name = "google_play"
    SCOPE = "https://www.googleapis.com/auth/androidpublisher"
    BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"

    def __init__(
        self, package_name: str, service_account_file: str, pubsub_audience: str, pubsub_email: str
    ) -> None:
        from google.oauth2 import service_account

        self.package = package_name
        self.credentials = service_account.Credentials.from_service_account_file(  # type: ignore[no-untyped-call]
            service_account_file, scopes=[self.SCOPE]
        )
        self.pubsub_audience = pubsub_audience
        self.pubsub_email = pubsub_email
        self.session = requests.Session()
        self.lock = threading.Lock()

    def _headers(self) -> dict[str, str]:
        from google.auth.transport.requests import Request

        with self.lock:
            if not self.credentials.valid:
                self.credentials.refresh(Request())
            return {"Authorization": f"Bearer {self.credentials.token}"}

    def _call(self, method: str, url: str, params: dict[str, str] | None = None) -> dict[str, object]:
        try:
            response = self.session.request(method, url, headers=self._headers(), params=params, timeout=15)
        except requests.RequestException as exc:
            raise ApiError(
                503, "payment_provider_unavailable", "Google Play could not be reached; try again"
            ) from exc
        if response.status_code in (400, 404, 410):
            raise ApiError(400, "purchase_not_found", "Google Play does not know this purchase")
        if response.status_code >= 300:
            raise ApiError(503, "payment_provider_unavailable", "Google Play could not be reached; try again")
        if not response.content:
            return {}
        body = response.json()
        return body if isinstance(body, dict) else {}

    def get_purchase(self, token: str) -> Purchase:
        body = self._call("GET", f"{self.BASE}/{self.package}/purchases/productsv2/tokens/{token}")
        state_context = body.get("purchaseStateContext")
        raw_state = state_context.get("purchaseState") if isinstance(state_context, dict) else None
        state = (
            PurchaseState(raw_state)
            if raw_state in {s.value for s in PurchaseState}
            else PurchaseState.UNKNOWN
        )
        items = body.get("productLineItem")
        first = items[0] if isinstance(items, list) and items and isinstance(items[0], dict) else {}
        offer = first.get("productOfferDetails")
        quantity = offer.get("quantity", 1) if isinstance(offer, dict) else 1
        return Purchase(
            token=token,
            state=state,
            product_id=str(first.get("productId", "")),
            quantity=quantity if isinstance(quantity, int) and quantity > 0 else 1,
            order_id=str(body.get("orderId", "")),
            account_ref=str(body.get("obfuscatedExternalAccountId", "")),
            profile_ref=str(body.get("obfuscatedExternalProfileId", "")),
            is_test=isinstance(body.get("testPurchaseContext"), dict),
        )

    def consume(self, product_id: str, token: str) -> None:
        self._call(
            "POST", f"{self.BASE}/{self.package}/purchases/products/{product_id}/tokens/{token}:consume"
        )

    def voided_since(self, since: datetime) -> list[Voided]:
        from datetime import UTC

        result: list[Voided] = []
        params = {"startTime": str(int(since.timestamp() * 1000)), "type": "0"}
        while True:
            body = self._call("GET", f"{self.BASE}/{self.package}/purchases/voidedpurchases", params)
            rows = body.get("voidedPurchases")
            for row in rows if isinstance(rows, list) else []:
                if not isinstance(row, dict):
                    continue
                quantity = row.get("voidedQuantity")
                result.append(
                    Voided(
                        token=str(row.get("purchaseToken", "")),
                        order_id=str(row.get("orderId", "")),
                        voided_at=datetime.fromtimestamp(
                            int(str(row.get("voidedTimeMillis", "0"))) / 1000, tz=UTC
                        ),
                        quantity=quantity if isinstance(quantity, int) else None,
                    )
                )
            page = body.get("tokenPagination")
            next_token = page.get("nextPageToken") if isinstance(page, dict) else None
            if not isinstance(next_token, str) or not next_token:
                return result
            params = {"pageSelection.token": next_token}

    def check_webhook(self, authorization: str | None) -> bool:
        """Pub/Sub push sends a Google-signed OIDC token for our service account."""
        if not authorization or not authorization.startswith("Bearer "):
            return False
        from google.auth.transport.requests import Request
        from google.oauth2 import id_token

        try:
            claims = id_token.verify_oauth2_token(  # type: ignore[no-untyped-call]
                authorization.removeprefix("Bearer "), Request(), audience=self.pubsub_audience
            )
        except ValueError:
            return False
        return bool(claims.get("email_verified")) and claims.get("email") == self.pubsub_email


_provider: PaymentProvider | None = None


def get_provider() -> PaymentProvider:
    global _provider
    if _provider is None:
        if settings.PAYMENT_PROVIDER == "google_play":
            needed = (
                settings.GOOGLE_PLAY_PACKAGE_NAME,
                settings.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE,
                settings.GOOGLE_PLAY_PUBSUB_AUDIENCE,
                settings.GOOGLE_PLAY_PUBSUB_EMAIL,
            )
            if not all(needed):
                raise ImproperlyConfigured("Fill in the GOOGLE_PLAY_* values in .env")
            _provider = GooglePlayProvider(*needed)
        elif settings.PAYMENT_PROVIDER == "fake":
            if settings.ENVIRONMENT == "production":
                raise ImproperlyConfigured("The fake payment provider cannot be used in production")
            _provider = FakePaymentProvider()
        else:
            raise ImproperlyConfigured("PAYMENT_PROVIDER must be google_play or fake")
    return _provider


def set_provider(provider: PaymentProvider | None) -> None:
    """For tests."""
    global _provider
    _provider = provider
