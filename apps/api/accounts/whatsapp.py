"""Login codes by WhatsApp: Meta's Cloud API with an approved "authentication" template.

Meta fixes the text of these messages ("123456 is your verification code") and adds a copy button.
Never log the phone number, the code or Meta's error text: only the error number.
"""

import logging

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from core.errors import JsonValue
from core.security import random_otp

logger = logging.getLogger(__name__)

GRAPH_URL = "https://graph.facebook.com/v27.0"
TIMEOUT = (5, 10)  # seconds to connect, seconds to answer
LANGUAGES = ("ta", "en")
NOT_ON_WHATSAPP = 131026


class CodeNotSent(Exception):
    def __init__(self, no_whatsapp: bool = False) -> None:
        super().__init__("The code was not sent")
        self.no_whatsapp = no_whatsapp


def setting(name: str) -> str:
    value: str = getattr(settings, name)
    if not value:
        raise ImproperlyConfigured(f"{name} is empty. Codes by WhatsApp need it (docs/runbook.md).")
    return value


def headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {setting('WHATSAPP_ACCESS_TOKEN')}"}


def error_code(response: requests.Response) -> int | None:
    try:
        body: object = response.json()
    except ValueError:
        return None
    error = body.get("error") if isinstance(body, dict) else None
    code = error.get("code") if isinstance(error, dict) else None
    return code if isinstance(code, int) else None


class WhatsAppOtpProvider:
    def generate_code(self, length: int) -> str:
        return random_otp(length)

    def send(self, phone: str, code: str, language: str) -> None:
        value: JsonValue = [{"type": "text", "text": code}]
        message: dict[str, JsonValue] = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": phone,
            "type": "template",
            "template": {
                "name": settings.WHATSAPP_TEMPLATE,
                "language": {"code": language},
                "components": [
                    {"type": "body", "parameters": value},
                    {"type": "button", "sub_type": "url", "index": "0", "parameters": value},
                ],
            },
        }
        url = f"{GRAPH_URL}/{setting('WHATSAPP_PHONE_NUMBER_ID')}/messages"
        try:
            response = requests.post(url, json=message, headers=headers(), timeout=TIMEOUT)
        except requests.ReadTimeout:
            # Meta may have taken the message, so keep the code valid and count it.
            logger.warning("WhatsApp did not answer in time for a login code")
            return
        except requests.RequestException as failure:
            logger.error("WhatsApp could not be reached for a login code (%s)", type(failure).__name__)
            raise CodeNotSent from None
        if response.ok:
            return
        number = error_code(response)
        if number == NOT_ON_WHATSAPP:
            raise CodeNotSent(no_whatsapp=True)
        logger.error("WhatsApp refused a login code (HTTP %s, error %s)", response.status_code, number)
        raise CodeNotSent
