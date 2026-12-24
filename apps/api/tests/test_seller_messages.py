"""The seller hears about every decision on a post, and can delete an unfinished post."""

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
from catalog.models import RejectionReason
from listings import service
from listings.models import Listing, ListingMedia
from notifications import service as notification_service
from notifications import tasks
from notifications.models import DeviceToken, Notification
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
def noon(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(timezone, "now", lambda: datetime(2026, 12, 10, 12, tzinfo=INDIA))


def reason() -> RejectionReason:
    row = RejectionReason.objects.filter(active=True).first()
    assert row is not None
    return row


def kinds(item: Listing) -> list[str]:
    rows = Notification.objects.filter(user=item.seller).order_by("pk")
    return list(rows.values_list("kind", flat=True))


def test_approved_post_tells_the_seller_once(
    seeded: None, noon: None, pushes: FakePushProvider, django_capture_on_commit_callbacks: Capture
) -> None:
    item = f.listing(status="pending")
    DeviceToken.objects.create(user=item.seller, token="seller-device-token-0000000000")
    with django_capture_on_commit_callbacks(execute=True):
        service.approve(f.staff(), item.pk)
    assert kinds(item) == ["post_approved"]
    assert [p.data["screen"] for p in pushes.sent] == ["my_listing"]
    key = Notification.objects.get(user=item.seller).dedupe_key or ""
    tasks.listing_decided(item.pk, "post_approved", key.removeprefix("post_approved:"))  # the job runs twice
    assert kinds(item) == ["post_approved"]


def test_approved_without_a_plan_says_what_to_do(
    seeded: None, noon: None, django_capture_on_commit_callbacks: Capture
) -> None:
    f.payments(on=True)
    item = f.listing(status="pending")
    with django_capture_on_commit_callbacks(execute=True):
        service.approve(f.staff(), item.pk)
    assert kinds(item) == ["post_needs_plan"]


def test_each_rejection_gives_the_reason_in_the_sellers_language(
    seeded: None, django_capture_on_commit_callbacks: Capture
) -> None:
    item = f.listing()
    why = reason()
    User.objects.filter(pk=item.seller_id).update(language="ta")
    for _ in range(2):  # corrected and sent again: a second message
        with django_capture_on_commit_callbacks(execute=True):
            service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
            service.reject(f.staff(), item.pk, why.pk, "Only for the app")
    notes = list(Notification.objects.filter(user=item.seller))
    assert [n.kind for n in notes] == ["post_rejected", "post_rejected"]
    assert why.text_ta.rstrip(". ") in notes[0].body
    assert "Only for the app" not in notes[0].body


def test_changes_of_a_live_post(seeded: None, django_capture_on_commit_callbacks: Capture) -> None:
    item = f.listing(status="live")
    for approve in (True, False):
        service.update(item.seller, item.pk, {"age_months": 40 if approve else 50}, None)
        service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
        with django_capture_on_commit_callbacks(execute=True):
            if approve:
                service.approve(f.staff(), item.pk)
            else:
                service.reject(f.staff(), item.pk, reason().pk)
    assert kinds(item) == ["changes_approved", "changes_rejected"]


def test_changes_of_a_post_on_hold(seeded: None, django_capture_on_commit_callbacks: Capture) -> None:
    item = f.listing(status="on_hold")
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    with django_capture_on_commit_callbacks(execute=True):
        service.approve(f.staff(), item.pk)
    assert kinds(item) == ["changes_on_hold"]


def test_removed_post_tells_the_seller(seeded: None, django_capture_on_commit_callbacks: Capture) -> None:
    item = f.listing(status="live")
    with django_capture_on_commit_callbacks(execute=True):
        service.remove(f.staff(), item.pk, "Staff only")
    assert kinds(item) == ["post_removed"]
    assert "Staff only" not in Notification.objects.get(user=item.seller).body


def test_push_at_night_waits_for_the_morning(
    seeded: None,
    pushes: FakePushProvider,
    monkeypatch: pytest.MonkeyPatch,
    django_capture_on_commit_callbacks: Capture,
) -> None:
    now = [datetime(2026, 12, 10, 23, tzinfo=INDIA)]
    monkeypatch.setattr(timezone, "now", lambda: now[0])
    item = f.listing(status="pending")
    DeviceToken.objects.create(user=item.seller, token="seller-device-token-0000000000")
    with django_capture_on_commit_callbacks(execute=True):
        service.approve(f.staff(), item.pk)
    assert kinds(item) == ["post_approved"]
    assert pushes.sent == []
    now[0] = datetime(2026, 12, 11, 7, 5, tzinfo=INDIA)
    notification_service.deliver_due()
    assert len(pushes.sent) == 1


def test_seller_deletes_a_draft_and_its_files(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9000000001")
    item = f.listing(seller=User.objects.get(pk=session.user_id))
    other = f.listing()
    assert client.delete(f"/listings/{other.pk}", headers=session.headers).status_code == 404
    assert client.delete(f"/listings/{item.pk}").status_code == 401
    for _ in range(2):  # twice is fine
        assert client.delete(f"/listings/{item.pk}", headers=session.headers).status_code == 204
    assert client.get("/me/listings", headers=session.headers).json() == []
    assert not ListingMedia.objects.filter(listing=item).exists()
    assert not Notification.objects.filter(kind="post_removed").exists()


@pytest.mark.parametrize("status", ["pending", "awaiting_plan", "live", "on_hold", "sold", "closed"])
def test_only_drafts_can_be_deleted(
    client: TestClient, seeded: None, login: Callable[[str], Session], status: str
) -> None:
    session = login("9000000001")
    item = f.listing(seller=User.objects.get(pk=session.user_id), status=status)
    refused = client.delete(f"/listings/{item.pk}", headers=session.headers)
    assert (refused.status_code, refused.json()["code"]) == (409, "listing_not_deletable")
    assert Listing.objects.get(pk=item.pk).status == status
    assert ListingMedia.objects.filter(listing=item).exists()


def test_weekly_cleanup_deletes_files_of_sold_and_removed_posts_only(
    seeded: None, monkeypatch: pytest.MonkeyPatch, django_capture_on_commit_callbacks: Capture
) -> None:
    from listings import tasks as listing_tasks

    deleted: list[str] = []
    monkeypatch.setattr(
        listing_tasks.delete_objects,
        "delay",
        lambda keys, bucket: deleted.extend(f"{bucket}/{k}" for k in keys),
    )
    states = ("draft", "pending", "awaiting_plan", "live", "on_hold", "closed", "sold", "removed")
    posts = {status: f.listing(status=status) for status in states}
    sold_photo = ListingMedia.objects.get(listing=posts["sold"])
    sold_photo.processed = {**sold_photo.processed, "public": True}
    sold_photo.save()
    with django_capture_on_commit_callbacks(execute=True):
        assert listing_tasks.cleanup_ended_posts() == 2
    left = set(ListingMedia.objects.values_list("listing__status", flat=True))
    assert left == set(states) - {"sold", "removed"}
    assert f"{settings.S3_BUCKET_PRIVATE}/{sold_photo.original_key}" in deleted
    assert any(key.startswith(f"{settings.S3_BUCKET_PUBLIC}/processed/") for key in deleted)
    assert Listing.objects.filter(pk=posts["sold"].pk).exists()
    assert listing_tasks.cleanup_ended_posts() == 0  # running it twice is fine
