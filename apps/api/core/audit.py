"""Records admin actions. Never put phone numbers or exact locations in `data`."""

from accounts.models import AuditLog, Staff
from core.errors import JsonValue


def record(
    staff: Staff | None,
    action: str,
    *,
    target_type: str = "",
    target_id: str | int = "",
    data: dict[str, JsonValue] | None = None,
    ip: str | None = None,
) -> AuditLog:
    return AuditLog.objects.create(
        staff=staff,
        action=action,
        target_type=target_type,
        target_id=str(target_id),
        data=data or {},
        ip=ip,
    )
