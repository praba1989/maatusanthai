from collections.abc import Callable

import pytest
from django.test import override_settings
from django_bolt.testing import TestClient

from accounts.models import OtpRequest, RefreshToken, User
from core.security import phone_hash
from tests.conftest import DEV_CODE, Session, allow_new_otp, bearer

pytestmark = pytest.mark.django_db

PHONE = "9876543210"


def request_otp(client: TestClient, phone: str = PHONE) -> None:
    response = client.post("/auth/otp/request", json={"phone": phone})
    assert response.status_code == 200, response.text


def verify(client: TestClient, code: str, phone: str = PHONE) -> tuple[int, dict[str, object]]:
    response = client.post("/auth/otp/verify", json={"phone": phone, "code": code})
    return response.status_code, response.json()


def test_login_refresh_logout(client: TestClient) -> None:
    request_otp(client)
    status, body = verify(client, DEV_CODE)
    assert status == 200
    assert body["new_account"] is True
    tokens = body["tokens"]
    assert isinstance(tokens, dict)

    me = client.get("/me", headers=bearer(tokens["access_token"]))
    assert me.status_code == 200
    assert me.json()["phone_last4"] == "3210"

    refreshed = client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert refreshed.status_code == 200
    new_refresh = refreshed.json()["refresh_token"]
    assert new_refresh != tokens["refresh_token"]

    assert client.post("/auth/logout", json={"refresh_token": new_refresh}).status_code == 204
    again = client.post("/auth/refresh", json={"refresh_token": new_refresh})
    assert again.status_code == 401
    assert again.json()["code"] == "invalid_refresh_token"


def test_phone_number_is_stored_normalised_and_not_returned(client: TestClient) -> None:
    request_otp(client, "+91 98765 43210")
    status, body = verify(client, DEV_CODE, "09876543210")
    assert status == 200
    assert User.objects.get().phone == "+919876543210"
    assert "9876543210" not in str(body)


def test_sixth_wrong_attempt_is_blocked_even_with_the_right_code(client: TestClient) -> None:
    request_otp(client)
    for _ in range(5):
        status, body = verify(client, "000000")
        assert status == 400
        assert body["code"] == "otp_invalid"

    status, body = verify(client, DEV_CODE)
    assert status == 429
    assert body["code"] == "otp_locked"
    assert not User.objects.exists()


def test_used_otp_cannot_be_used_again(client: TestClient) -> None:
    request_otp(client)
    assert verify(client, DEV_CODE)[0] == 200
    status, body = verify(client, DEV_CODE)
    assert status == 400
    assert body["code"] == "otp_invalid"


def test_expired_otp_is_refused(client: TestClient) -> None:
    from datetime import timedelta

    from django.utils import timezone

    request_otp(client)
    OtpRequest.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    assert verify(client, DEV_CODE)[1]["code"] == "otp_invalid"


def test_resend_wait_and_hourly_limit_per_phone(client: TestClient) -> None:
    request_otp(client)
    second = client.post("/auth/otp/request", json={"phone": PHONE})
    assert second.status_code == 429
    assert second.json()["code"] == "otp_rate_limited"

    from datetime import timedelta

    from django.utils import timezone

    hashed = phone_hash("+91" + PHONE)
    for minutes in (50, 40, 30, 20):
        OtpRequest.objects.create(
            phone_hash=hashed, code_hash="x", expires_at=timezone.now(), consumed_at=timezone.now()
        )
        OtpRequest.objects.filter(phone_hash=hashed).update(
            created_at=timezone.now() - timedelta(minutes=minutes)
        )
    blocked = client.post("/auth/otp/request", json={"phone": PHONE})
    assert blocked.status_code == 429


@override_settings(OTP_MAX_PER_IP_PER_HOUR=3)
def test_limit_per_ip_address() -> None:
    from accounts import otp_service
    from core.errors import ApiError

    for phone in ("9123456780", "9123456781", "9123456782"):
        otp_service.request_otp(phone, "203.0.113.7")
    with pytest.raises(ApiError) as caught:
        otp_service.request_otp("9123456783", "203.0.113.7")
    assert caught.value.status_code == 429
    # Another address is not affected.
    otp_service.request_otp("9123456784", "198.51.100.1")


def test_invalid_phone_is_refused(client: TestClient) -> None:
    response = client.post("/auth/otp/request", json={"phone": "1234567890"})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_phone"


def test_reused_refresh_token_ends_the_whole_session_family(
    client: TestClient, login: Callable[[str], Session]
) -> None:
    session = login(PHONE)
    first = client.post("/auth/refresh", json={"refresh_token": session.refresh}).json()["refresh_token"]

    stolen = client.post("/auth/refresh", json={"refresh_token": session.refresh})
    assert stolen.status_code == 401
    # The token issued before the reuse is revoked too.
    assert client.post("/auth/refresh", json={"refresh_token": first}).status_code == 401
    assert not RefreshToken.objects.filter(revoked_at__isnull=True).exists()


def test_requests_without_or_with_a_staff_token_get_401_on_app_routes(
    client: TestClient, staff_login: Callable[[str], Session]
) -> None:
    assert client.get("/me").status_code == 401
    staff = staff_login("super_admin")
    assert client.get("/me", headers=staff.headers).status_code == 401


def test_new_otp_replaces_the_old_one(client: TestClient) -> None:
    request_otp(client)
    allow_new_otp()
    request_otp(client)
    assert OtpRequest.objects.filter(consumed_at__isnull=True).count() == 1
