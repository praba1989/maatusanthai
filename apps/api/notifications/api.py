"""Device tokens, the in-app notification list and notification settings."""

from typing import Annotated, Literal

import msgspec
from django.db import transaction
from django.utils import timezone
from django_bolt import Request, Router

from accounts.auth import USER, current_user
from catalog.models import AnimalType
from core.errors import ApiError
from notifications.models import DeviceToken, Notification, NotificationSettings

router = Router(tags=["notifications"])


class DeviceTokenIn(msgspec.Struct, forbid_unknown_fields=True):
    token: Annotated[str, msgspec.Meta(min_length=20, max_length=512)]
    platform: Literal["android"] = "android"


class NotificationOut(msgspec.Struct):
    id: int
    kind: str
    title: str
    body: str
    data: dict[str, str]
    read: bool
    created_at: str


class NotificationPage(msgspec.Struct):
    items: list[NotificationOut]
    next_cursor: int | None
    unread: int


class ReadIn(msgspec.Struct, forbid_unknown_fields=True):
    ids: Annotated[list[int], msgspec.Meta(max_length=200)] | None = None  # None: mark all as read


class SettingsOut(msgspec.Struct):
    new_animals: bool
    enquiries: bool
    animal_type_codes: list[str]


class SettingsIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    new_animals: bool | None = None
    enquiries: bool | None = None
    animal_type_codes: Annotated[list[str], msgspec.Meta(max_length=10)] | None = None


@router.post("/me/device-tokens", status_code=204, **USER)
def register_device(request: Request, data: DeviceTokenIn) -> None:
    """A token moves to the user who logged in last on that phone."""
    user = current_user(request)
    with transaction.atomic():
        DeviceToken.objects.update_or_create(
            token=data.token, defaults={"user": user, "platform": data.platform}
        )


@router.post("/me/device-tokens/remove", status_code=204, **USER)
def remove_device(request: Request, data: DeviceTokenIn) -> None:
    """Called at logout, so the phone stops getting this user's messages."""
    DeviceToken.objects.filter(token=data.token, user=current_user(request)).delete()


@router.get("/me/notifications", **USER)
def my_notifications(request: Request, cursor: int | None = None) -> NotificationPage:
    user = current_user(request)
    rows = Notification.objects.filter(user=user).order_by("-id")
    if cursor:
        rows = rows.filter(id__lt=cursor)
    page = list(rows[:51])
    return NotificationPage(
        items=[
            NotificationOut(
                id=n.pk,
                kind=n.kind,
                title=n.title,
                body=n.body,
                data={str(k): str(v) for k, v in n.data.items()},
                read=n.read_at is not None,
                created_at=n.created_at.isoformat(),
            )
            for n in page[:50]
        ],
        next_cursor=page[49].pk if len(page) > 50 else None,
        unread=Notification.objects.filter(user=user, read_at__isnull=True).count(),
    )


@router.post("/me/notifications/read", status_code=204, **USER)
def mark_read(request: Request, data: ReadIn) -> None:
    rows = Notification.objects.filter(user=current_user(request), read_at__isnull=True)
    if data.ids is not None:
        rows = rows.filter(pk__in=data.ids)
    rows.update(read_at=timezone.now())


def _settings_out(row: NotificationSettings) -> SettingsOut:
    return SettingsOut(
        new_animals=row.new_animals, enquiries=row.enquiries, animal_type_codes=row.animal_type_codes
    )


@router.get("/me/notification-settings", **USER)
def get_settings(request: Request) -> SettingsOut:
    row, _ = NotificationSettings.objects.get_or_create(user=current_user(request))
    return _settings_out(row)


@router.patch("/me/notification-settings", **USER)
def update_settings(request: Request, data: SettingsIn) -> SettingsOut:
    row, _ = NotificationSettings.objects.get_or_create(user=current_user(request))
    if data.animal_type_codes is not None:
        known = set(AnimalType.objects.filter(active=True).values_list("code", flat=True))
        unknown = sorted(set(data.animal_type_codes) - known)
        if unknown:
            raise ApiError(400, "invalid_animal_type", "Unknown animal type", {"codes": list(unknown)})
        row.animal_type_codes = sorted(set(data.animal_type_codes))
    if data.new_animals is not None:
        row.new_animals = data.new_animals
    if data.enquiries is not None:
        row.enquiries = data.enquiries
    row.save()
    return _settings_out(row)


def remember_search(user_id: int, animal_type_id: int) -> None:
    """Keeps the last three animal types a buyer searched, for new-animal alerts."""
    code = AnimalType.objects.filter(pk=animal_type_id).values_list("code", flat=True).first()
    if code is None:
        return
    row, _ = NotificationSettings.objects.get_or_create(user_id=user_id)
    recent = [code, *[c for c in row.recent_animal_type_codes if c != code]][:3]
    if recent != row.recent_animal_type_codes:
        row.recent_animal_type_codes = recent
        row.save(update_fields=["recent_animal_type_codes", "updated_at"])
