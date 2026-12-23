"""Per-IP request limits applied in the Rust layer. Tests send many requests from one address, so they get
high limits; the business limits (OTP per phone and per IP) are checked in the services and stay on."""

from django.conf import settings


def rps(value: int) -> int:
    return 10_000 if settings.TESTING else value


def burst(value: int) -> int:
    return 20_000 if settings.TESTING else value
