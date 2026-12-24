import secrets
from collections.abc import Callable, Iterator
from dataclasses import dataclass

import pytest
from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.db import connection
from django_bolt.testing import TestClient
from pytest_django import DjangoDbBlocker

from accounts.models import OtpRequest, Staff, StaffRole
from config.api import api

DEV_CODE = "123456"


@pytest.fixture(scope="session")
def django_db_setup(django_db_setup: None, django_db_blocker: DjangoDbBlocker) -> None:
    """Test files and local development share the storage buckets, and file names hold these ids.

    So test posts get high ids: a test never overwrites or deletes the photos of a local post.
    """
    start = 1_000_000_000 + secrets.randbelow(1_000_000) * 1000
    with django_db_blocker.unblock(), connection.cursor() as cursor:
        for table in ("listings", "listing_media"):
            cursor.execute("SELECT setval(pg_get_serial_sequence(%s, 'id'), %s)", [table, start])


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(api, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def seeded(db: None) -> None:
    call_command("seed", verbosity=0)


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@dataclass
class Session:
    access: str
    refresh: str
    user_id: int

    @property
    def headers(self) -> dict[str, str]:
        return bearer(self.access)


def allow_new_otp(phone_hash: str | None = None) -> None:
    """Moves earlier OTP requests back in time, so the resend wait and hourly limit do not apply."""
    from datetime import timedelta

    from django.utils import timezone

    rows = (
        OtpRequest.objects.all() if phone_hash is None else OtpRequest.objects.filter(phone_hash=phone_hash)
    )
    rows.update(created_at=timezone.now() - timedelta(days=2))


@pytest.fixture
def login(client: TestClient, db: None) -> Callable[[str], Session]:
    def _login(phone: str) -> Session:
        allow_new_otp()
        assert client.post("/auth/otp/request", json={"phone": phone}).status_code == 200
        response = client.post("/auth/otp/verify", json={"phone": phone, "code": DEV_CODE})
        assert response.status_code == 200, response.text
        body = response.json()
        return Session(body["tokens"]["access_token"], body["tokens"]["refresh_token"], body["user"]["id"])

    return _login


@pytest.fixture
def staff_login(client: TestClient, db: None) -> Callable[[str], Session]:
    def _login(role: str) -> Session:
        email = f"{role}@example.test"
        password = "a-long-test-password"
        staff, _ = Staff.objects.get_or_create(
            email=email, defaults={"name": role, "role": role, "password_hash": make_password(password)}
        )
        response = client.post("/admin/auth/login", json={"email": email, "password": password})
        assert response.status_code == 200, response.text
        tokens = response.json()["tokens"]
        return Session(tokens["access_token"], tokens["refresh_token"], staff.pk)

    return _login


__all__ = ["DEV_CODE", "Session", "StaffRole", "allow_new_otp", "bearer"]
