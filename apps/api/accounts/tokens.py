"""Access tokens (short JWTs) and refresh tokens (random, stored hashed, rotated on each use)."""

import uuid
from dataclasses import dataclass
from datetime import timedelta

import jwt
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from accounts.models import RefreshToken, Staff, User
from core.errors import ApiError
from core.security import random_token, refresh_token_hash

USER_AUDIENCE = "app"
STAFF_AUDIENCE = "admin"


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str
    expires_in: int


def _access_token(subject: str, audience: str, extra: dict[str, str] | None = None) -> str:
    now = timezone.now()
    claims: dict[str, object] = {
        "sub": subject,
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=settings.ACCESS_TOKEN_SECONDS)).timestamp()),
        "jti": uuid.uuid4().hex,
        **(extra or {}),
    }
    return jwt.encode(claims, settings.JWT_ACCESS_SECRET, algorithm="HS256")


def _new_refresh(owner: User | Staff, family: uuid.UUID) -> str:
    token = random_token()
    days = settings.USER_REFRESH_TOKEN_DAYS if isinstance(owner, User) else settings.STAFF_REFRESH_TOKEN_DAYS
    RefreshToken.objects.create(
        user=owner if isinstance(owner, User) else None,
        staff=owner if isinstance(owner, Staff) else None,
        token_hash=refresh_token_hash(token),
        family=family,
        expires_at=timezone.now() + timedelta(days=days),
    )
    return token


def _pair(owner: User | Staff, family: uuid.UUID) -> TokenPair:
    if isinstance(owner, User):
        access = _access_token(str(owner.pk), USER_AUDIENCE)
    else:
        access = _access_token(str(owner.pk), STAFF_AUDIENCE, {"role": owner.role})
    return TokenPair(access, _new_refresh(owner, family), settings.ACCESS_TOKEN_SECONDS)


def issue(owner: User | Staff) -> TokenPair:
    return _pair(owner, uuid.uuid4())


_INVALID = ApiError(401, "invalid_refresh_token", "Please log in again")


def rotate(token: str, audience: str) -> tuple[User | Staff, TokenPair]:
    """Swaps a refresh token for a new pair. Reusing an old token revokes the whole family."""
    now = timezone.now()
    with transaction.atomic():
        row = (
            RefreshToken.objects.select_for_update(of=("self",))
            .select_related("user", "staff")
            .filter(token_hash=refresh_token_hash(token))
            .first()
        )
        owner: User | Staff | None = None
        if row is not None:
            owner = row.user if audience == USER_AUDIENCE else row.staff
        if row is None or owner is None:
            raise _INVALID
        if row.used_at is not None or row.revoked_at is not None:
            # A used token came back: someone may have copied it. End every session of this family.
            # This update must be saved, so the error is raised after the transaction.
            RefreshToken.objects.filter(family=row.family, revoked_at__isnull=True).update(revoked_at=now)
            pair = None
        else:
            active = owner.is_active if isinstance(owner, User) else owner.active
            if row.expires_at <= now or not active:
                raise _INVALID
            row.used_at = now
            row.save(update_fields=["used_at"])
            pair = _pair(owner, row.family)
    if pair is None:
        raise _INVALID
    return owner, pair


def revoke(token: str) -> None:
    RefreshToken.objects.filter(token_hash=refresh_token_hash(token), revoked_at__isnull=True).update(
        revoked_at=timezone.now()
    )


def revoke_all_for(owner: User | Staff) -> None:
    rows = RefreshToken.objects.filter(revoked_at__isnull=True)
    rows = rows.filter(user=owner) if isinstance(owner, User) else rows.filter(staff=owner)
    rows.update(revoked_at=timezone.now())
