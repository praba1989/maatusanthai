"""Authentication backends and guards. App users and staff use separate token audiences."""

from typing import cast

from django.conf import settings
from django_bolt import Request
from django_bolt.auth import IsAuthenticated, JWTAuthentication, Requires

from accounts.models import Staff, StaffRole, User
from accounts.tokens import STAFF_AUDIENCE, USER_AUDIENCE
from core.errors import ApiError

user_auth = JWTAuthentication(secret=settings.JWT_ACCESS_SECRET, audience=USER_AUDIENCE)
staff_auth = JWTAuthentication(secret=settings.JWT_ACCESS_SECRET, audience=STAFF_AUDIENCE)

USER = {"auth": [user_auth], "guards": [IsAuthenticated()]}
MODERATOR = {
    "auth": [staff_auth],
    "guards": [
        Requires("role", StaffRole.MODERATOR.value, StaffRole.SUPER_ADMIN.value, message="Staff only")
    ],
}
SUPER_ADMIN = {
    "auth": [staff_auth],
    "guards": [Requires("role", StaffRole.SUPER_ADMIN.value, message="Super admin only")],
}

_LOGIN_AGAIN = ApiError(401, "unauthorized", "Please log in again")


def _subject(request: Request) -> int:
    context = cast(dict[str, object] | None, request.context)
    raw = context.get("user_id") if context else None
    if not isinstance(raw, str) or not raw.isdigit():
        raise _LOGIN_AGAIN
    return int(raw)


def current_user(request: Request) -> User:
    user = User.objects.filter(pk=_subject(request), deleted_at__isnull=True).first()
    if user is None:
        raise _LOGIN_AGAIN
    return user


def current_staff(request: Request, *roles: str) -> Staff:
    """Loads the staff member and checks the role in the database too, not only in the token."""
    staff = Staff.objects.filter(pk=_subject(request), active=True).first()
    if staff is None:
        raise _LOGIN_AGAIN
    allowed = roles or (StaffRole.MODERATOR, StaffRole.SUPER_ADMIN)
    if staff.role not in allowed:
        raise ApiError(403, "forbidden", "You do not have access to this")
    return staff
