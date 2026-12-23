from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from datetime import datetime
from typing import Protocol
from zoneinfo import ZoneInfo

import pytest
from django.conf import settings
from django.utils import timezone
from django_bolt.testing import TestClient

from accounts.models import User
from catalog.models import AnimalType, RejectionReason
from listings import service as listing_service
from listings.models import Listing
from notifications import service, tasks
from notifications.models import DeviceToken, Notification, NotificationSettings
from notifications.providers import FakePushProvider, set_provider
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db
INDIA = ZoneInfo("Asia/Kolkata")


class Capture(Protocol):
    def __call__(self, *, execute: bool = ...) -> AbstractContextManager[list[Callable[[], None]]]: ...


@pytest.fixture
def pushes() -> Iterator[FakePushProvider]:
    fake = FakePushProvider()
    set_provider(fake)
    yield fake
    set_provider(None)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Callable[[datetime], None]:
    def set_to(moment: datetime) -> None:
        monkeypatch.setattr(timezone, "now", lambda: moment)

    return set_to


def india(hour: int, minute: int = 0, day: int = 10) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=INDIA)


def buyer(types: list[str] | None = None, phone_token: str | None = None) -> User:
    user = f.user()
    NotificationSettings.objects.create(user=user, animal_type_codes=types if types is not None else ["cow"])
    DeviceToken.objects.create(user=user, token=phone_token or f"device-token-for-user-{user.pk}-xxxxxxxx")
    return user


def approve(item: Listing, capture: Capture) -> None:
    with capture(execute=True):
        listing_service.approve(f.staff(), item.pk)


def test_approving_a_new_post_alerts_matching_buyers_once(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    match, other_type = buyer(["cow"]), buyer(["goat"])
    recent = buyer([])
    NotificationSettings.objects.filter(user=recent).update(recent_animal_type_codes=["cow"])
    opted_out = buyer(["cow"])
    NotificationSettings.objects.filter(user=opted_out).update(new_animals=False)
    item = f.listing(status="pending")
    approve(item, django_capture_on_commit_callbacks)

    alerted = set(Notification.objects.filter(kind="new_listing").values_list("user_id", flat=True))
    assert alerted == {match.pk, recent.pk}
    assert {p.data["listing_id"] for p in pushes.sent} == {str(item.pk)}
    assert len(pushes.sent) == 2

    tasks.match_new_listing(item.pk)  # the job runs twice
    service.deliver_due()
    assert Notification.objects.filter(kind="new_listing").count() == 2
    assert len(pushes.sent) == 2
    assert other_type.pk not in alerted and item.seller_id not in alerted


def test_buyers_in_other_districts_are_not_alerted(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    far = buyer(["cow"])
    from locations.models import District

    other = District.objects.exclude(pk=far.district_id or 0).first()
    assert other is not None
    User.objects.filter(pk=far.pk).update(district=other)
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert not Notification.objects.filter(user=far).exists()


def test_pending_rejected_and_reactivated_posts_alert_nobody(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    buyer(["cow"])
    with django_capture_on_commit_callbacks(execute=True):
        draft = f.listing()
        listing_service.submit(draft.seller, draft.pk, settings.DECLARATION_VERSION)
        listing_service.reject(f.staff(), draft.pk, RejectionReason.objects.first().pk)  # type: ignore[union-attr]
        held = f.listing(status="on_hold")
        listing_service.activate(held.seller, held.pk)
    assert not Notification.objects.filter(kind="new_listing").exists()
    assert pushes.sent == []


def test_fourth_alert_in_a_day_is_combined(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(9))
    reader = buyer(["cow"])
    for _ in range(3):
        approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert len(pushes.sent) == 3
    clock(india(15))
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert len(pushes.sent) == 5
    assert pushes.sent[3].data == {"screen": "home", "view": "buy"}
    assert "new animals" in pushes.sent[3].title or "புதிய" in pushes.sent[3].title
    # All five stay in the in-app list.
    assert Notification.objects.filter(user=reader, kind="new_listing").count() == 5
    # The next day the limit starts again.
    clock(india(9, day=11))
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert pushes.sent[-1].data["screen"] == "listing"


def test_post_approved_at_11_pm_alerts_after_7_am(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(23))
    buyer(["cow"])
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert pushes.sent == []
    note = Notification.objects.get(kind="new_listing")
    assert note.push_after == india(7, day=11)
    clock(india(6, 55, day=11))
    service.deliver_due()
    assert pushes.sent == []
    clock(india(7, 5, day=11))
    service.deliver_due()
    assert len(pushes.sent) == 1


def test_window_edges() -> None:
    assert service.next_alert_time(india(7)) == india(7)
    assert service.next_alert_time(india(19, 59)) == india(19, 59)
    assert service.next_alert_time(india(20)) == india(7, day=11)
    assert service.next_alert_time(india(3)) == india(7)


def test_sold_before_7_am_is_not_pushed(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(22))
    buyer(["cow"])
    item = f.listing(status="pending")
    approve(item, django_capture_on_commit_callbacks)
    listing_service.mark_sold(item.seller, item.pk)
    clock(india(8, day=11))
    service.deliver_due()
    assert pushes.sent == []


def test_invalid_device_tokens_are_removed(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    gone = buyer(["cow"], phone_token="invalid-token-of-a-removed-app-000")
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    assert not DeviceToken.objects.filter(user=gone).exists()
    assert Notification.objects.filter(user=gone).exists()  # still in the in-app list


def test_enquiry_and_visit_messages_go_out_at_night_without_numbers(
    client: TestClient,
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    login: Callable[[str], Session],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    seller_session = login("9876522221")
    buyer_session = login("9876522222")
    clock(india(23))  # after logging in: tokens are checked against the real clock
    seller = User.objects.get(pk=seller_session.user_id)
    DeviceToken.objects.create(user=seller, token="seller-device-token-0000000000")
    item = f.listing(seller=seller, status="live")
    with django_capture_on_commit_callbacks(execute=True):
        enquiry = client.post(
            f"/listings/{item.pk}/enquiries", headers=buyer_session.headers, json={"kind": "visit"}
        )
    assert enquiry.status_code == 201
    assert len(pushes.sent) == 1
    assert pushes.sent[0].data == {"screen": "enquiries", "listing_id": str(item.pk), "view": "sell"}
    DeviceToken.objects.create(user_id=buyer_session.user_id, token="buyer-device-token-00000000000")
    with django_capture_on_commit_callbacks(execute=True):
        client.post(f"/enquiries/{enquiry.json()['id']}/accept", headers=seller_session.headers)
    assert pushes.sent[1].data["screen"] == "enquiry" and pushes.sent[1].data["view"] == "buy"
    for push in pushes.sent:
        assert "98765" not in push.body and "11.0000" not in push.body


def test_messages_use_the_users_language(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    tamil, english = buyer(["cow"]), buyer(["cow"])
    User.objects.filter(pk=english.pk).update(language="en")
    approve(f.listing(status="pending"), django_capture_on_commit_callbacks)
    cow = AnimalType.objects.get(code="cow")
    assert cow.name_ta in Notification.objects.get(user=tamil).title
    assert cow.name_en in Notification.objects.get(user=english).title


def test_hold_reminder_three_days_before_and_on_hold(
    seeded: None,
    pushes: FakePushProvider,
    clock: Callable[[datetime], None],
    django_capture_on_commit_callbacks: Capture,
) -> None:
    clock(india(10))
    item = f.listing(status="live", expires_at=india(9, day=13))
    DeviceToken.objects.create(user=item.seller, token="seller-device-token-1111111111")
    assert tasks.hold_reminders() == 1
    tasks.hold_reminders()
    assert Notification.objects.filter(kind="hold_soon").count() == 1
    with django_capture_on_commit_callbacks(execute=True):
        listing_service.run_expiry(india(10, day=13))
    assert Notification.objects.filter(kind="on_hold", user=item.seller).count() == 1
    assert pushes.sent[-1].data == {"screen": "my_listing", "listing_id": str(item.pk), "view": "sell"}


def test_notification_api(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    session = login("9876522223")
    h = session.headers
    assert client.post("/me/device-tokens", headers=h, json={"token": "a" * 40}).status_code == 204
    settings_body = client.patch(
        "/me/notification-settings", headers=h, json={"animal_type_codes": ["goat", "cow"]}
    )
    assert settings_body.json()["animal_type_codes"] == ["cow", "goat"]
    bad = client.patch("/me/notification-settings", headers=h, json={"animal_type_codes": ["dragon"]})
    assert bad.status_code == 400
    user = User.objects.get(pk=session.user_id)
    service.notify(user, "visit_declined", {}, {"screen": "home", "view": "buy"}, "k1", None)
    page = client.get("/me/notifications", headers=h).json()
    assert page["unread"] == 1
    client.post("/me/notifications/read", headers=h, json={})
    assert client.get("/me/notifications", headers=h).json()["unread"] == 0


def test_searching_a_type_is_remembered_for_alerts(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876522224")
    goat = AnimalType.objects.get(code="goat")
    client.get(f"/listings?animal_type_id={goat.pk}", headers=session.headers)
    row = NotificationSettings.objects.get(user_id=session.user_id)
    assert row.recent_animal_type_codes == ["goat"]


def test_rupee_grouping() -> None:
    from notifications.messages import rupees

    assert rupees(65_000_00) == "65,000"
    assert rupees(1_25_000_00) == "1,25,000"
    assert rupees(1_00_00_000_00) == "1,00,00,000"
    assert rupees(500_00) == "500"
