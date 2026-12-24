"""Creates notifications and sends their pushes.

Every notification is saved for the in-app list. New-animal alerts are pushed only from 7 am to
8 pm India time, at most 3 a day per buyer; the rest are combined into one message.
"""

import logging
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.models import User
from listings.models import Listing
from notifications import messages
from notifications.models import DeviceToken, Notification
from notifications.providers import Push, PushResult, get_provider

log = logging.getLogger(__name__)
INDIA = ZoneInfo("Asia/Kolkata")
NEW_LISTING = "new_listing"
COMBINED = "new_listings_combined"


def in_alert_window(moment: datetime) -> bool:
    hour = moment.astimezone(INDIA).hour
    return settings.ALERT_WINDOW_START_HOUR <= hour < settings.ALERT_WINDOW_END_HOUR


def next_alert_time(now: datetime) -> datetime:
    """Now if inside the window, otherwise the next 7 am India time."""
    if in_alert_window(now):
        return now
    local = now.astimezone(INDIA)
    day = local.date() if local.hour < settings.ALERT_WINDOW_START_HOUR else local.date() + timedelta(days=1)
    return datetime.combine(day, time(settings.ALERT_WINDOW_START_HOUR), tzinfo=INDIA)


def india_day_start(moment: datetime) -> datetime:
    local = moment.astimezone(INDIA)
    return datetime.combine(local.date(), time(0), tzinfo=INDIA)


def notify(
    user: User,
    kind: str,
    values: dict[str, str | int],
    data: dict[str, str],
    dedupe_key: str,
    push_after: datetime | None,
) -> Notification | None:
    """Saves one notification. Returns None when the same key was already used (safe to run twice)."""
    title, body = messages.render(kind, user.language, **values)
    try:
        with transaction.atomic():
            return Notification.objects.create(
                user=user,
                kind=kind,
                title=title,
                body=body,
                data=data,
                dedupe_key=dedupe_key,
                push_after=push_after,
            )
    except IntegrityError:
        return None


def staff_message(user: User, text: str, listing: Listing | None, request_id: str) -> Notification | None:
    """A message from our team. In the list at once; the push goes out from 7 am to 8 pm."""
    push_after = next_alert_time(timezone.now())
    key = f"staff:{user.pk}:{request_id}"
    if listing is None:
        return notify(
            user,
            "staff_message",
            {"text": text},
            {"screen": "home", "view": "buy"},
            key,
            push_after,
        )
    kind = listing.animal_type
    return notify(
        user,
        "staff_message_post",
        {"text": text, "animal": kind.name_ta if user.language == "ta" else kind.name_en},
        {"screen": "my_listing", "listing_id": str(listing.pk), "view": "sell"},
        key,
        push_after,
    )


def _push_to_user(user_id: int, title: str, body: str, data: dict[str, str]) -> None:
    provider = get_provider()
    for device in DeviceToken.objects.filter(user_id=user_id):
        result = provider.send(Push(token=device.token, title=title, body=body, data=data))
        if result is PushResult.INVALID_TOKEN:
            device.delete()
        elif result is PushResult.RETRY:
            log.warning("Push to a device failed for now; it stays in the in-app list")


def deliver_due(now: datetime | None = None) -> int:
    """Sends the pushes that are due. Runs every few minutes; safe to run twice or in parallel."""
    now = now or timezone.now()
    sent = 0
    due_users = (
        Notification.objects.filter(pushed_at__isnull=True, push_after__lte=now)
        .values_list("user_id", flat=True)
        .distinct()
    )
    for user_id in list(due_users[:5000]):
        sent += _deliver_for_user(user_id, now)
    return sent


def _deliver_for_user(user_id: int, now: datetime) -> int:
    with transaction.atomic():
        due = list(
            Notification.objects.select_for_update(skip_locked=True)
            .filter(user_id=user_id, pushed_at__isnull=True, push_after__lte=now)
            .order_by("id")
        )
        if not due:
            return 0
        pushes: list[tuple[str, str, dict[str, str]]] = []
        alerts = [n for n in due if n.kind == NEW_LISTING]
        for n in due:
            if n.kind != NEW_LISTING:
                pushes.append((n.title, n.body, n.data))
                n.pushed_at = now
        if alerts and not in_alert_window(now):
            Notification.objects.filter(pk__in=[n.pk for n in alerts]).update(push_after=next_alert_time(now))
            alerts = []
        if alerts:
            from listings.models import BUYERS_SEE

            live = set(
                Listing.objects.filter(
                    BUYERS_SEE, pk__in=[int(n.data["listing_id"]) for n in alerts]
                ).values_list("pk", flat=True)
            )
            sent_today = Notification.objects.filter(
                user_id=user_id, kind=NEW_LISTING, combined=False, pushed_at__gte=india_day_start(now)
            ).count()
            room = max(0, settings.NEW_ANIMAL_ALERTS_PER_DAY - sent_today)
            leftovers: list[Notification] = []
            for n in alerts:
                n.pushed_at = now
                if int(n.data["listing_id"]) not in live:
                    n.combined = True  # sold or removed meanwhile: keep it in the list, do not push
                elif room > 0:
                    pushes.append((n.title, n.body, n.data))
                    room -= 1
                else:
                    n.combined = True
                    leftovers.append(n)
            if leftovers:
                user = User.objects.get(pk=user_id)
                title, body = messages.render(COMBINED, user.language, count=len(leftovers))
                pushes.append((title, body, {"screen": "home", "view": "buy"}))
        Notification.objects.bulk_update(due, ["pushed_at", "combined"])
    for title, body, data in pushes:
        _push_to_user(user_id, title, body, data)
    return len(pushes)


def send_now(notification: Notification | None) -> None:
    """Pushes an enquiry or visit message at once (these go out at any time)."""
    if notification is not None:
        deliver_due_for(notification.user_id)


def deliver_due_for(user_id: int) -> None:
    _deliver_for_user(user_id, timezone.now())
