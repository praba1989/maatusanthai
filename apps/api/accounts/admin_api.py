"""Admin panel login, staff management and the audit log. Every action is audited."""

from django.contrib.auth.hashers import check_password, make_password
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django_bolt import Request, Router
from django_bolt.auth import AllowAny
from django_bolt.middleware import rate_limit

from accounts import tokens
from accounts.auth import MODERATOR, SUPER_ADMIN, current_staff
from accounts.models import AuditLog, Staff, StaffRole
from accounts.schemas import (
    AuditLogOut,
    Page,
    RefreshIn,
    StaffCreateIn,
    StaffLoginIn,
    StaffLoginOut,
    StaffOut,
    StaffPatchIn,
    TokensOut,
)
from core import audit
from core.dates import in_days
from core.errors import ApiError, JsonValue
from core.ratelimits import burst, rps
from core.requests import client_ip
from core.search import as_number

router = Router(prefix="/admin", tags=["admin"])

# Compared when the email is unknown, so a wrong email takes as long as a wrong password.
_DUMMY_HASH = make_password("not-a-real-password-for-timing")


def staff_out(staff: Staff) -> StaffOut:
    return StaffOut(id=staff.pk, email=staff.email, name=staff.name, role=staff.role, active=staff.active)


def _tokens_out(pair: tokens.TokenPair) -> TokensOut:
    return TokensOut(
        access_token=pair.access_token, refresh_token=pair.refresh_token, expires_in=pair.expires_in
    )


@router.post("/auth/login", guards=[AllowAny()])
@rate_limit(rps=rps(1), burst=burst(5))
def login(request: Request, data: StaffLoginIn) -> StaffLoginOut:
    email = data.email.strip().lower()
    staff = Staff.objects.filter(email=email).first()
    ok = check_password(data.password, staff.password_hash if staff else _DUMMY_HASH)
    if staff is None or not ok or not staff.active:
        audit.record(
            staff,
            "staff.login_failed",
            target_type="staff",
            target_id=staff.pk if staff else "",
            ip=client_ip(request),
        )
        raise ApiError(401, "login_failed", "Email or password is wrong")
    staff.last_login_at = timezone.now()
    staff.save(update_fields=["last_login_at"])
    audit.record(staff, "staff.login", target_type="staff", target_id=staff.pk, ip=client_ip(request))
    return StaffLoginOut(tokens=_tokens_out(tokens.issue(staff)), staff=staff_out(staff))


@router.post("/auth/refresh", guards=[AllowAny()])
@rate_limit(rps=rps(2), burst=burst(10))
def refresh(data: RefreshIn) -> TokensOut:
    _, pair = tokens.rotate(data.refresh_token, tokens.STAFF_AUDIENCE)
    return _tokens_out(pair)


@router.post("/auth/logout", guards=[AllowAny()], status_code=204)
def logout(data: RefreshIn) -> None:
    tokens.revoke(data.refresh_token)


@router.get("/auth/me", **MODERATOR)
def me(request: Request) -> StaffOut:
    return staff_out(current_staff(request))


@router.get("/staff", **SUPER_ADMIN)
def list_staff(request: Request) -> list[StaffOut]:
    current_staff(request, StaffRole.SUPER_ADMIN)
    return [staff_out(s) for s in Staff.objects.order_by("id")]


@router.post("/staff", status_code=201, **SUPER_ADMIN)
def create_staff(request: Request, data: StaffCreateIn) -> StaffOut:
    actor = current_staff(request, StaffRole.SUPER_ADMIN)
    try:
        with transaction.atomic():
            staff = Staff.objects.create(
                email=data.email.strip().lower(),
                name=data.name.strip(),
                role=data.role,
                password_hash=make_password(data.password),
            )
            audit.record(
                actor,
                "staff.create",
                target_type="staff",
                target_id=staff.pk,
                data={"role": staff.role},
                ip=client_ip(request),
            )
    except IntegrityError as exc:
        raise ApiError(409, "email_taken", "A staff account with this email exists") from exc
    return staff_out(staff)


@router.patch("/staff/{staff_id}", **SUPER_ADMIN)
def update_staff(request: Request, staff_id: int, data: StaffPatchIn) -> StaffOut:
    actor = current_staff(request, StaffRole.SUPER_ADMIN)
    with transaction.atomic():
        staff = Staff.objects.select_for_update().filter(pk=staff_id).first()
        if staff is None:
            raise ApiError(404, "not_found", "Staff account not found")
        if staff.pk == actor.pk and (data.active is False or data.role == "moderator"):
            raise ApiError(409, "cannot_demote_self", "You cannot remove your own super admin access")
        changed: dict[str, JsonValue] = {}
        if data.name is not None:
            staff.name = data.name.strip()
            changed["name"] = True
        if data.role is not None:
            staff.role = data.role
            changed["role"] = data.role
        if data.active is not None:
            staff.active = data.active
            changed["active"] = data.active
        if data.password is not None:
            staff.password_hash = make_password(data.password)
            changed["password"] = True
        staff.save()
        if data.active is False or data.role is not None or data.password is not None:
            tokens.revoke_all_for(staff)
        audit.record(
            actor,
            "staff.update",
            target_type="staff",
            target_id=staff.pk,
            data=changed,
            ip=client_ip(request),
        )
    return staff_out(staff)


@router.get("/audit-logs", **SUPER_ADMIN)
def list_audit_logs(
    request: Request,
    q: str | None = None,
    start: str | None = None,
    end: str | None = None,
    cursor: int | None = None,
    limit: int = 50,
) -> Page:
    current_staff(request, StaffRole.SUPER_ADMIN)
    limit = max(1, min(limit, 100))
    rows = AuditLog.objects.filter(in_days("created_at", start, end)).order_by("-id")
    if q and q.strip():  # the staff name, the action, or what it was done to
        term = q.strip()
        number = as_number(term)
        words = Q(action__icontains=term) | Q(target_type__icontains=term) | Q(staff__name__icontains=term)
        rows = rows.filter(words if number is None else Q(target_id=str(number)))
    if cursor is not None:
        rows = rows.filter(id__lt=cursor)
    items = list(rows[: limit + 1])
    next_cursor = items[limit - 1].pk if len(items) > limit else None
    return Page(
        items=[
            AuditLogOut(
                id=row.pk,
                staff_id=row.staff_id,
                action=row.action,
                target_type=row.target_type,
                target_id=row.target_id,
                data=row.data,
                created_at=row.created_at.isoformat(),
            )
            for row in items[:limit]
        ],
        next_cursor=next_cursor,
    )
