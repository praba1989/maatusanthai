"""OTP login rules: limits by phone and by IP, five wrong attempts, one use per code."""

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from accounts.brokers import carry_rejection
from accounts.models import OtpRequest, User
from accounts.otp_providers import get_otp_provider
from accounts.whatsapp import CodeNotSent
from core.errors import ApiError
from core.security import constant_time_equal, normalize_indian_mobile, otp_code_hash, phone_hash


def require_phone(raw: str) -> str:
    phone = normalize_indian_mobile(raw)
    if phone is None:
        raise ApiError(400, "invalid_phone", "Enter a valid 10-digit mobile number")
    return phone


def _too_many(retry_after: int) -> ApiError:
    return ApiError(
        429,
        "otp_rate_limited",
        "Too many OTP requests. Try again later.",
        {"retry_after_seconds": retry_after},
    )


def request_otp(raw_phone: str, ip: str | None, language: str = "ta") -> int:
    """Creates and sends an OTP. Returns the seconds before another OTP can be requested."""
    phone = require_phone(raw_phone)
    hashed = phone_hash(phone)
    now = timezone.now()
    recent = OtpRequest.objects.filter(phone_hash=hashed)

    last = recent.order_by("-created_at").values_list("created_at", flat=True).first()
    if last and (now - last).total_seconds() < settings.OTP_RESEND_SECONDS:
        raise _too_many(settings.OTP_RESEND_SECONDS - int((now - last).total_seconds()))
    if recent.filter(created_at__gte=now - timedelta(hours=1)).count() >= settings.OTP_MAX_PER_PHONE_PER_HOUR:
        raise _too_many(3600)
    if recent.filter(created_at__gte=now - timedelta(days=1)).count() >= settings.OTP_MAX_PER_PHONE_PER_DAY:
        raise _too_many(86400)
    if ip and (
        OtpRequest.objects.filter(ip=ip, created_at__gte=now - timedelta(hours=1)).count()
        >= settings.OTP_MAX_PER_IP_PER_HOUR
    ):
        raise _too_many(3600)

    provider = get_otp_provider()
    code = provider.generate_code(settings.OTP_LENGTH)
    with transaction.atomic():
        # A new code replaces any older code that was not used.
        OtpRequest.objects.filter(phone_hash=hashed, consumed_at__isnull=True).update(consumed_at=now)
        otp = OtpRequest.objects.create(
            phone_hash=hashed,
            code_hash=otp_code_hash(phone, code),
            ip=ip,
            expires_at=now + timedelta(seconds=settings.OTP_TTL_SECONDS),
        )
    try:
        provider.send(phone, code, language)
    except CodeNotSent as failure:
        # Nothing was sent, so the user may try again at once and the try is not counted.
        otp.delete()
        if failure.no_whatsapp:
            raise ApiError(400, "no_whatsapp", "This number has no WhatsApp") from None
        raise ApiError(503, "otp_not_sent", "The code could not be sent. Try again.") from None
    return settings.OTP_RESEND_SECONDS


_INVALID = ApiError(400, "otp_invalid", "The OTP is wrong or has expired")


def verify_otp(raw_phone: str, code: str) -> tuple[User, bool]:
    """Checks the code. Returns the user and whether the account is new."""
    phone = require_phone(raw_phone)
    now = timezone.now()
    with transaction.atomic():
        otp = (
            OtpRequest.objects.select_for_update()
            .filter(phone_hash=phone_hash(phone), consumed_at__isnull=True, expires_at__gt=now)
            .order_by("-created_at")
            .first()
        )
        if otp is None:
            raise _INVALID
        if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
            locked = True
        else:
            locked = False
            if constant_time_equal(otp.code_hash, otp_code_hash(phone, code.strip())):
                otp.consumed_at = now
                otp.save(update_fields=["consumed_at"])
                user, created = User.objects.get_or_create(phone=phone)
                if created:
                    carry_rejection(user)
                return user, created
            # Save the wrong attempt; the error is raised after the transaction so the count is kept.
            OtpRequest.objects.filter(pk=otp.pk).update(attempts=F("attempts") + 1)
    if locked:
        raise ApiError(429, "otp_locked", "Too many wrong attempts. Request a new OTP.")
    raise _INVALID
