"""Sends login codes: by WhatsApp in production, or a fixed code in development."""

from typing import Protocol

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from accounts.whatsapp import WhatsAppOtpProvider


class OtpProvider(Protocol):
    def generate_code(self, length: int) -> str: ...

    def send(self, phone: str, code: str, language: str) -> None: ...


class DevOtpProvider:
    """Development only. Every code is 123456, so nothing has to be logged or sent."""

    CODE = "123456"

    def generate_code(self, length: int) -> str:
        return self.CODE[:length].ljust(length, "0")

    def send(self, phone: str, code: str, language: str) -> None:
        return None


def get_otp_provider() -> OtpProvider:
    name = settings.OTP_PROVIDER
    if name == "dev":
        if settings.ENVIRONMENT == "production":
            raise ImproperlyConfigured("OTP_PROVIDER=dev is not allowed in production.")
        return DevOtpProvider()
    if name == "whatsapp":
        return WhatsAppOtpProvider()
    raise ImproperlyConfigured(
        f"Unknown OTP_PROVIDER {name!r}. Add the provider in accounts/otp_providers.py."
    )
