"""Hashing and token helpers. Phone numbers and OTP codes are stored only as keyed hashes."""

import hashlib
import hmac
import re
import secrets

from django.conf import settings

_INDIAN_MOBILE = re.compile(r"^[6-9]\d{9}$")


def normalize_indian_mobile(raw: str) -> str | None:
    """Returns +91XXXXXXXXXX for a valid Indian mobile number, else None."""
    digits = re.sub(r"[\s\-()]", "", raw)
    if digits.startswith("+91"):
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not _INDIAN_MOBILE.match(digits):
        return None
    return f"+91{digits}"


def keyed_hash(value: str, key: str | None = None) -> str:
    secret = (key or settings.PHONE_HASH_KEY).encode()
    return hmac.new(secret, value.encode(), hashlib.sha256).hexdigest()


def phone_hash(phone: str) -> str:
    return keyed_hash(f"phone:{phone}")


def otp_code_hash(phone: str, code: str) -> str:
    return keyed_hash(f"otp:{phone}:{code}")


def refresh_token_hash(token: str) -> str:
    return keyed_hash(token, settings.JWT_REFRESH_SECRET)


def random_token() -> str:
    return secrets.token_urlsafe(48)


def random_otp(length: int) -> str:
    return "".join(secrets.choice("0123456789") for _ in range(length))


def constant_time_equal(a: str, b: str) -> bool:
    return hmac.compare_digest(a, b)


def last_four(phone: str | None) -> str:
    return phone[-4:] if phone else ""
