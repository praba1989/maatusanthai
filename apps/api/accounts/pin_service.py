"""PIN login. A code is sent only to register or after a forgotten PIN; every other login uses the PIN.

A 4-digit PIN is easy to guess, so five wrong tries lock it until the user logs in with a code.
"""

from datetime import timedelta
from itertools import pairwise

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone

from accounts import tokens
from accounts.models import LoginTry, User
from accounts.otp_service import require_phone
from core.errors import ApiError
from core.security import keyed_hash


def _keyed(user_id: int, pin: str) -> str:
    # The server key makes a copied database useless for guessing the 10,000 possible PINs.
    return keyed_hash(f"pin:{user_id}:{pin}")


def is_easy(pin: str) -> bool:
    """1111, 1234 and 4321 are the first PINs anyone tries."""
    steps = {(int(b) - int(a)) % 10 for a, b in pairwise(pin)}
    return steps in ({0}, {1}, {9})


def _check_ip(ip: str | None) -> None:
    if ip is None:
        return
    since = timezone.now() - timedelta(hours=1)
    if (
        LoginTry.objects.filter(ip=ip, created_at__gte=since).count()
        >= settings.PIN_MAX_TRIES_PER_IP_PER_HOUR
    ):
        raise ApiError(429, "login_rate_limited", "Too many tries. Try again later.")


def _record_try(ip: str | None) -> None:
    if ip is None:
        return
    LoginTry.objects.filter(created_at__lt=timezone.now() - timedelta(days=1)).delete()
    LoginTry.objects.create(ip=ip)


def uses_pin(raw_phone: str, ip: str | None) -> bool:
    """Whether this number logs in with a PIN. Counted per IP, so nobody can check long lists of numbers."""
    phone = require_phone(raw_phone)
    if not User.objects.filter(phone=phone).exclude(pin_hash="").exists():
        return False
    _check_ip(ip)
    _record_try(ip)
    return True


def set_pin(user_id: int, pin: str) -> None:
    """Sets the first PIN. An existing PIN is replaced only by logging in with a code, which clears it."""
    if is_easy(pin):
        raise ApiError(400, "pin_too_easy", "Choose a PIN that is harder to guess")
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user_id)
        if user.pin_hash:
            raise ApiError(409, "pin_already_set", "This account already has a PIN")
        user.pin_hash = make_password(_keyed(user.pk, pin))
        user.pin_attempts = 0
        user.save(update_fields=["pin_hash", "pin_attempts", "updated_at"])


def clear_pin(user: User) -> None:
    """After a login with a code: remove the old PIN and end the sessions opened with it."""
    if not user.pin_hash:
        return
    with transaction.atomic():
        User.objects.filter(pk=user.pk).update(pin_hash="", pin_attempts=0)
        tokens.revoke_all_for(user)


_INVALID = ApiError(400, "pin_invalid", "The mobile number or PIN is wrong")


def login(raw_phone: str, pin: str, ip: str | None) -> User:
    phone = require_phone(raw_phone)
    _check_ip(ip)
    with transaction.atomic():
        user = User.objects.select_for_update().filter(phone=phone).exclude(pin_hash="").first()
        locked = user is not None and user.pin_attempts >= settings.PIN_MAX_ATTEMPTS
        if user is not None and not locked:
            if check_password(_keyed(user.pk, pin), user.pin_hash):
                user.pin_attempts = 0
                user.save(update_fields=["pin_attempts", "updated_at"])
                return user
            # Saved here; the errors are raised after the transaction so the count is kept.
            user.pin_attempts += 1
            user.save(update_fields=["pin_attempts", "updated_at"])
            locked = user.pin_attempts >= settings.PIN_MAX_ATTEMPTS
    _record_try(ip)
    if locked:
        raise ApiError(429, "pin_locked", "Too many wrong PINs. Log in with a code.")
    raise _INVALID
