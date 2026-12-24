"""Creates the WhatsApp login code message in Tamil and English, and shows whether Meta approved it."""

import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from accounts.whatsapp import GRAPH_URL, LANGUAGES, TIMEOUT, error_code, headers, setting
from core.errors import JsonValue


def template(language: str) -> dict[str, JsonValue]:
    return {
        "name": settings.WHATSAPP_TEMPLATE,
        "language": language,
        "category": "authentication",
        # Meta drops a message it could not deliver before the code runs out.
        "message_send_ttl_seconds": settings.OTP_TTL_SECONDS,
        "components": [
            {"type": "body", "add_security_recommendation": True},
            {"type": "footer", "code_expiration_minutes": settings.OTP_TTL_SECONDS // 60},
            {"type": "buttons", "buttons": [{"type": "otp", "otp_type": "copy_code"}]},
        ],
    }


class Command(BaseCommand):
    help = "Create the login code message on WhatsApp if missing, and show its status. Safe to run twice."

    def handle(self, *args: object, **options: object) -> None:
        url = f"{GRAPH_URL}/{setting('WHATSAPP_BUSINESS_ACCOUNT_ID')}/message_templates"
        found = self.call(
            "GET", url, params={"name": settings.WHATSAPP_TEMPLATE, "fields": "name,language,status"}
        ).get("data")
        status = {
            item.get("language"): item.get("status")
            for item in (found if isinstance(found, list) else [])
            if isinstance(item, dict) and item.get("name") == settings.WHATSAPP_TEMPLATE
        }
        for language in LANGUAGES:
            if language not in status:
                status[language] = self.call("POST", url, json=template(language)).get("status")
            self.stdout.write(f"{settings.WHATSAPP_TEMPLATE} ({language}): {status[language]}")
        if all(status[language] == "APPROVED" for language in LANGUAGES):
            self.stdout.write(self.style.SUCCESS("Ready. Codes can be sent with OTP_PROVIDER=whatsapp."))
        else:
            self.stdout.write("Not ready: every line must say APPROVED. Run this again later.")

    def call(
        self,
        method: str,
        url: str,
        params: dict[str, str] | None = None,
        json: dict[str, JsonValue] | None = None,
    ) -> dict[str, object]:
        try:
            response = requests.request(
                method, url, params=params, json=json, headers=headers(), timeout=TIMEOUT
            )
        except requests.RequestException as failure:
            raise CommandError(f"WhatsApp could not be reached ({type(failure).__name__}).") from None
        if not response.ok:
            raise CommandError(
                f"WhatsApp refused (HTTP {response.status_code}, error {error_code(response)}). "
                "See the error list in docs/runbook.md."
            )
        body: object = response.json()
        return body if isinstance(body, dict) else {}
