"""Date filters of the admin panel. The dates are India days; the database keeps UTC."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Q

from core.errors import ApiError

INDIA = ZoneInfo("Asia/Kolkata")


def _midnight(value: str) -> datetime:
    try:
        return datetime.combine(date.fromisoformat(value), time(0), tzinfo=INDIA)
    except ValueError:
        raise ApiError(400, "invalid_date", "Use a date like 2026-12-31") from None


def in_days(field: str, start: str | None, end: str | None) -> Q:
    """Rows whose `field` is on or after `start` and on or before `end`. Both days count fully."""
    first = _midnight(start) if start else None
    last = _midnight(end) if end else None
    if first and last and first > last:
        raise ApiError(400, "invalid_date", "The start date is after the end date")
    query = Q()
    if first:
        query &= Q(**{f"{field}__gte": first})
    if last:
        try:
            query &= Q(**{f"{field}__lt": last + timedelta(days=1)})
        except OverflowError:
            raise ApiError(400, "invalid_date", "Use a date like 2026-12-31") from None
    return query
