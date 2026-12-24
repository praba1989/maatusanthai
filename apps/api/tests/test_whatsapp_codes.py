"""Codes by WhatsApp. Meta is never called: `requests` is replaced."""

import json
import logging
from io import StringIO
from unittest.mock import patch

import pytest
import requests
from django.core.exceptions import ImproperlyConfigured
from django.core.management import CommandError, call_command
from django.test import override_settings
from django_bolt.testing import TestClient

from accounts.models import OtpRequest
from accounts.whatsapp import WhatsAppOtpProvider

pytestmark = pytest.mark.django_db

PHONE = "9876543210"
ON = override_settings(
    OTP_PROVIDER="whatsapp",
    WHATSAPP_ACCESS_TOKEN="test-token",
    WHATSAPP_PHONE_NUMBER_ID="111",
    WHATSAPP_BUSINESS_ACCOUNT_ID="222",
)


def answer(status: int, body: object) -> requests.Response:
    response = requests.Response()
    response.status_code = status
    response._content = json.dumps(body).encode()
    return response


def refused(code: int) -> requests.Response:
    return answer(400, {"error": {"code": code, "message": f"about +91{PHONE}"}})


SENT = answer(200, {"messages": [{"id": "wamid.1"}]})


@ON
def test_the_sent_code_logs_the_user_in(client: TestClient) -> None:
    with patch("accounts.whatsapp.requests.post", return_value=SENT) as post:
        response = client.post("/auth/otp/request", json={"phone": PHONE, "language": "en"})
    assert response.status_code == 200, response.text
    assert post.call_args.args[0].endswith("/111/messages")
    assert post.call_args.kwargs["headers"] == {"Authorization": "Bearer test-token"}
    message = post.call_args.kwargs["json"]
    assert message["to"] == f"+91{PHONE}"
    assert message["template"]["name"] == "login_code"
    assert message["template"]["language"] == {"code": "en"}
    body, button = message["template"]["components"]
    code = body["parameters"][0]["text"]
    assert len(code) == 6 and code.isdigit()
    assert button["parameters"][0]["text"] == code
    assert code not in response.text
    login = client.post("/auth/otp/verify", json={"phone": PHONE, "code": code})
    assert login.status_code == 200, login.text


def test_codes_are_random() -> None:
    assert len({WhatsAppOtpProvider().generate_code(6) for _ in range(20)}) > 10


@ON
@pytest.mark.parametrize(
    ("result", "status", "code"),
    [
        (refused(131026), 400, "no_whatsapp"),
        (refused(190), 503, "otp_not_sent"),
        (answer(502, "bad gateway"), 503, "otp_not_sent"),
        (requests.ConnectionError(f"to +91{PHONE}"), 503, "otp_not_sent"),
    ],
)
def test_a_code_that_was_not_sent_is_not_counted_and_nothing_private_is_logged(
    client: TestClient,
    caplog: pytest.LogCaptureFixture,
    result: requests.Response | Exception,
    status: int,
    code: str,
) -> None:
    with caplog.at_level(logging.DEBUG), patch("accounts.whatsapp.requests.post", side_effect=[result, SENT]):
        first = client.post("/auth/otp/request", json={"phone": PHONE})
        assert (first.status_code, first.json()["code"]) == (status, code)
        assert not OtpRequest.objects.exists()
        # No 60 second wait after a failure.
        assert client.post("/auth/otp/request", json={"phone": PHONE}).status_code == 200
    assert PHONE not in caplog.text
    assert "test-token" not in caplog.text


@ON
def test_no_answer_in_time_keeps_the_code_because_it_may_still_arrive(client: TestClient) -> None:
    with patch("accounts.whatsapp.requests.post", side_effect=requests.ReadTimeout):
        assert client.post("/auth/otp/request", json={"phone": PHONE}).status_code == 200
    assert OtpRequest.objects.count() == 1


@override_settings(WHATSAPP_ACCESS_TOKEN="", WHATSAPP_PHONE_NUMBER_ID="111")
def test_an_empty_setting_is_named() -> None:
    with pytest.raises(ImproperlyConfigured, match="WHATSAPP_ACCESS_TOKEN"):
        WhatsAppOtpProvider().send("+919876543210", "123456", "ta")


@ON
def test_setup_creates_only_the_missing_language() -> None:
    out = StringIO()
    answers = [
        answer(200, {"data": [{"name": "login_code", "language": "ta", "status": "APPROVED"}]}),
        answer(200, {"id": "1", "status": "PENDING"}),
    ]
    with patch("requests.request", side_effect=answers) as request:
        call_command("whatsapp_setup", stdout=out)
    assert [call.args[0] for call in request.call_args_list] == ["GET", "POST"]
    created = request.call_args.kwargs["json"]
    assert (created["language"], created["category"]) == ("en", "authentication")
    assert "login_code (en): PENDING" in out.getvalue()
    assert "Not ready" in out.getvalue()


@ON
def test_setup_reports_a_refusal() -> None:
    with patch("requests.request", return_value=refused(190)), pytest.raises(CommandError, match="error 190"):
        call_command("whatsapp_setup", stdout=StringIO())
