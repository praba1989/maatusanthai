from collections.abc import Callable

import pytest
from django.test import override_settings
from django_bolt.testing import TestClient

from accounts import pin_service
from accounts.models import LoginTry, OtpRequest, User
from core.errors import ApiError
from tests.conftest import DEV_CODE, Session, allow_new_otp

pytestmark = pytest.mark.django_db

PHONE = "9876543210"
PIN = "2580"
Login = Callable[[str], Session]


def register(client: TestClient, login: Login) -> Session:
    session = login(PHONE)
    response = client.post("/me/pin", json={"pin": PIN}, headers=session.headers)
    assert response.status_code == 200, response.text
    assert response.json()["has_pin"] is True
    return session


def pin_login(client: TestClient, pin: str, phone: str = PHONE) -> tuple[int, dict[str, object]]:
    response = client.post("/auth/pin/login", json={"phone": phone, "pin": pin})
    return response.status_code, response.json()


def test_after_registering_the_number_logs_in_with_the_pin_and_no_code_is_sent(
    client: TestClient, login: Login
) -> None:
    session = register(client, login)
    sent = OtpRequest.objects.count()

    asked = client.post("/auth/otp/request", json={"phone": PHONE})
    assert asked.json() == {"login_with": "pin", "resend_after_seconds": 0}
    status, body = pin_login(client, PIN)
    assert status == 200
    assert body["new_account"] is False
    assert isinstance(body["user"], dict)
    assert body["user"]["id"] == session.user_id
    assert OtpRequest.objects.count() == sent


def test_a_number_without_a_pin_gets_a_code(client: TestClient, login: Login) -> None:
    assert client.post("/auth/otp/request", json={"phone": PHONE}).json()["login_with"] == "code"
    login("9876543211")  # registered, but stopped before choosing a PIN
    allow_new_otp()
    assert client.post("/auth/otp/request", json={"phone": "9876543211"}).json()["login_with"] == "code"


def test_the_pin_is_not_stored_or_returned(client: TestClient, login: Login) -> None:
    session = register(client, login)
    user = User.objects.get()
    assert user.pin_hash
    assert PIN not in user.pin_hash.split("$")
    assert "pin_hash" not in client.get("/me", headers=session.headers).text


def test_five_wrong_pins_lock_it_even_for_the_right_pin(client: TestClient, login: Login) -> None:
    register(client, login)
    for _ in range(4):
        assert pin_login(client, "9999")[1]["code"] == "pin_invalid"
    assert pin_login(client, "9999")[1]["code"] == "pin_locked"
    status, body = pin_login(client, PIN)
    assert (status, body["code"]) == (429, "pin_locked")


def test_a_right_pin_starts_the_count_again(client: TestClient, login: Login) -> None:
    register(client, login)
    for _ in range(2):
        for _ in range(4):
            assert pin_login(client, "9999")[1]["code"] == "pin_invalid"
        assert pin_login(client, PIN)[0] == 200


def test_forgotten_pin_a_code_opens_the_locked_account_and_a_new_pin_is_set(
    client: TestClient, login: Login
) -> None:
    old = register(client, login)
    for _ in range(5):
        pin_login(client, "9999")
    allow_new_otp()
    asked = client.post("/auth/otp/request", json={"phone": PHONE, "forgot_pin": True})
    assert asked.json()["login_with"] == "code"
    body = client.post("/auth/otp/verify", json={"phone": PHONE, "code": DEV_CODE}).json()
    assert body["user"]["id"] == old.user_id
    assert body["user"]["has_pin"] is False
    # The sessions from before the reset are ended, and the old PIN is gone.
    assert client.post("/auth/refresh", json={"refresh_token": old.refresh}).status_code == 401
    assert pin_login(client, PIN)[1]["code"] == "pin_invalid"

    headers = {"Authorization": f"Bearer {body['tokens']['access_token']}"}
    assert client.post("/me/pin", json={"pin": "1397"}, headers=headers).status_code == 200
    assert pin_login(client, "1397")[0] == 200


def test_asking_for_a_code_alone_does_not_remove_the_pin(client: TestClient, login: Login) -> None:
    register(client, login)
    allow_new_otp()
    client.post("/auth/otp/request", json={"phone": PHONE, "forgot_pin": True})
    assert pin_login(client, PIN)[0] == 200


def test_a_set_pin_cannot_be_replaced_without_a_code(client: TestClient, login: Login) -> None:
    session = register(client, login)
    response = client.post("/me/pin", json={"pin": "1397"}, headers=session.headers)
    assert (response.status_code, response.json()["code"]) == (409, "pin_already_set")
    assert client.post("/me/pin", json={"pin": "1397"}).status_code == 401


@pytest.mark.parametrize("pin", ["0000", "7777", "1234", "4321", "7890"])
def test_easy_pins_are_refused(client: TestClient, login: Login, pin: str) -> None:
    session = login(PHONE)
    response = client.post("/me/pin", json={"pin": pin}, headers=session.headers)
    assert (response.status_code, response.json()["code"]) == (400, "pin_too_easy")


@pytest.mark.parametrize("pin", ["123", "12345", "12a4", "", "2580\n", "௧௨௩௫"])
def test_a_pin_is_exactly_four_digits(client: TestClient, login: Login, pin: str) -> None:
    session = login(PHONE)
    assert client.post("/me/pin", json={"pin": pin}, headers=session.headers).status_code == 422


def test_an_unknown_number_and_a_wrong_pin_get_the_same_answer(client: TestClient, login: Login) -> None:
    register(client, login)
    assert pin_login(client, "9999") == pin_login(client, "9999", "9123456789")


@override_settings(PIN_MAX_TRIES_PER_IP_PER_HOUR=3)
def test_limit_per_ip_covers_wrong_pins_and_checks_of_numbers(client: TestClient, login: Login) -> None:
    register(client, login)
    LoginTry.objects.all().delete()
    ip = "203.0.113.7"
    assert pin_service.uses_pin(PHONE, ip)
    for phone in ("9123456780", "9123456781"):
        with pytest.raises(ApiError) as wrong:
            pin_service.login(phone, "9999", ip)
        assert wrong.value.code == "pin_invalid"
    for call in (lambda: pin_service.uses_pin(PHONE, ip), lambda: pin_service.login(PHONE, PIN, ip)):
        with pytest.raises(ApiError) as limited:
            call()
        assert limited.value.code == "login_rate_limited"
    assert pin_service.login(PHONE, PIN, "198.51.100.1")


def test_deleting_the_account_removes_the_pin(client: TestClient, login: Login) -> None:
    session = register(client, login)
    assert client.delete("/me", headers=session.headers).status_code == 204
    assert User.objects.get().pin_hash == ""
    assert pin_login(client, PIN)[1]["code"] == "pin_invalid"
