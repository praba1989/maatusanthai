from collections.abc import Callable
from datetime import datetime, timedelta

import pytest
from django.utils import timezone
from django_bolt.testing import TestClient

from accounts.models import AuditLog, User
from catalog.models import Breed, RejectionReason
from listings.models import Listing, MediaStatus
from notifications.models import Notification
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


def pending(hours_ago: float) -> Listing:
    item = f.listing(status="pending")
    Listing.objects.filter(pk=item.pk).update(submitted_at=timezone.now() - timedelta(hours=hours_ago))
    return item


def test_queue_lists_waiting_posts_oldest_first_and_flags_slow_ones(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    newer, older = pending(1), pending(30)
    f.listing(status="live")
    session = staff_login("moderator")
    body = client.get("/admin/queue", headers=session.headers).json()
    assert [i["listing_id"] for i in body] == [older.pk, newer.pk]
    assert body[0]["waiting_too_long"] is True and body[1]["waiting_too_long"] is False

    dashboard = client.get("/admin/dashboard", headers=session.headers).json()
    assert dashboard["pending_posts"] == 2 and dashboard["live_posts"] == 1


def test_moderator_approves_and_rejects_from_the_queue_and_each_decision_is_audited(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    first, second = pending(2), pending(1)
    session = staff_login("moderator")
    approved = client.post(f"/admin/listings/{first.pk}/approve", headers=session.headers)
    assert approved.status_code == 200 and approved.json()["status"] == "live"

    reason = RejectionReason.objects.get(code="phone_number")
    rejected = client.post(
        f"/admin/listings/{second.pk}/reject", headers=session.headers, json={"reason_id": reason.pk}
    )
    assert rejected.status_code == 200 and rejected.json()["status"] == "draft"
    assert client.get("/admin/queue", headers=session.headers).json() == []

    actions = set(AuditLog.objects.filter(target_type="listing").values_list("action", flat=True))
    assert actions == {"listing.approve", "listing.reject"}


def test_second_moderator_cannot_decide_the_same_post(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    item = pending(1)
    one, two = staff_login("moderator"), staff_login("super_admin")
    assert client.post(f"/admin/listings/{item.pk}/approve", headers=one.headers).status_code == 200
    reason = RejectionReason.objects.get(code="unclear_photos")
    late = client.post(
        f"/admin/listings/{item.pk}/reject", headers=two.headers, json={"reason_id": reason.pk}
    )
    assert late.status_code == 409
    assert late.json()["code"] == "already_decided"


def test_listing_detail_has_seller_history_but_never_the_phone_number(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    item = pending(1)
    session = staff_login("moderator")
    body = client.get(f"/admin/listings/{item.pk}", headers=session.headers)
    assert body.status_code == 200
    data = body.json()
    assert data["seller"]["posts_total"] == 1
    assert item.seller.phone and item.seller.phone not in body.text
    assert item.seller.phone[-10:] not in body.text
    assert data["media"][0]["url"].startswith("http")  # short-lived signed link


def test_post_opens_when_a_photo_has_only_the_small_size(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    item = pending(1)
    photo = f.ready_photo(item)
    photo.processed = {"sizes": {"320": "processed/small.jpg"}, "public": False}
    photo.save()
    body = client.get(f"/admin/listings/{item.pk}", headers=staff_login("moderator").headers)
    assert body.status_code == 200
    small = next(m for m in body.json()["media"] if m["id"] == photo.pk)
    assert "small.jpg" in small["url"] and "small.jpg" in small["large_url"]


def test_moderator_does_not_see_files_that_failed_to_upload(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    item = pending(1)
    failed = f.ready_photo(item)
    failed.status = MediaStatus.FAILED
    failed.save()
    data = client.get(f"/admin/listings/{item.pk}", headers=staff_login("moderator").headers).json()
    assert failed.pk not in [m["id"] for m in data["media"]]
    assert len(data["media"]) == 1


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("patch", "/admin/master-data/animal-types/1", {"active": False}),
        (
            "post",
            "/admin/master-data/breeds",
            {"animal_type_id": 1, "code": "x_y", "name_en": "X", "name_ta": "X"},
        ),
        ("patch", "/admin/master-data/rejection-reasons/1", {"active": False}),
        ("patch", "/admin/locations/village/1", {"active": False}),
    ],
)
def test_moderators_cannot_change_master_data_or_locations(
    client: TestClient,
    seeded: None,
    staff_login: Callable[[str], Session],
    method: str,
    path: str,
    payload: dict[str, object],
) -> None:
    session = staff_login("moderator")
    response = getattr(client, method)(path, headers=session.headers, json=payload)
    assert response.status_code == 403


def test_super_admin_adds_a_breed_and_turns_a_village_off_with_audit(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    session = staff_login("super_admin")
    cow = client.get("/admin/master-data/animal-types", headers=session.headers).json()[0]
    created = client.post(
        "/admin/master-data/breeds",
        headers=session.headers,
        json={
            "animal_type_id": cow["id"],
            "code": "malnad_gidda",
            "name_en": "Malnad Gidda",
            "name_ta": "மலநாடு கிட்டா",
        },
    )
    assert created.status_code == 201
    assert Breed.objects.filter(code="malnad_gidda").exists()

    state = client.get("/admin/locations?level=state", headers=session.headers).json()[0]
    assert state["is_sample"] is True
    off = client.patch(
        f"/admin/locations/state/{state['id']}", headers=session.headers, json={"active": False}
    )
    assert off.status_code == 200 and off.json()["active"] is False
    assert client.get("/locations?level=state").json() == []
    assert AuditLog.objects.filter(action="location.state.update").exists()


def test_user_search_by_last_digits(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    seller = f.user()
    session = staff_login("moderator")
    body = client.get(f"/admin/users?q={seller.phone[-4:]}", headers=session.headers).json()  # type: ignore[index]
    assert [u["id"] for u in body["items"]] == [seller.pk]
    assert seller.phone and seller.phone not in str(body)


def test_only_a_super_admin_sees_a_full_number_and_each_look_is_recorded(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    seller = f.user()
    seller.alternate_phone = "+919811122233"
    seller.save()
    path = f"/admin/users/{seller.pk}/contact"

    refused = client.get(path, headers=staff_login("moderator").headers)
    assert refused.status_code == 403
    assert client.get(path).status_code == 401
    assert not AuditLog.objects.filter(action="user.view_contact").exists()

    boss = staff_login("super_admin")
    body = client.get(path, headers=boss.headers).json()
    assert body["phone"] == seller.phone and body["alternate_phone"] == "+919811122233"
    log = AuditLog.objects.get(action="user.view_contact")
    assert log.target_id == str(seller.pk)
    assert seller.phone and seller.phone not in str(log.data)

    seller.deleted_at = timezone.now()
    seller.save()
    assert client.get(path, headers=boss.headers).status_code == 404


def test_drafts_are_split_and_unfinished_or_private_ones_stay_out_of_the_normal_list(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    live, unfinished = f.listing(status="live"), f.listing(status="draft")
    reason = RejectionReason.objects.get(code="phone_number")
    rejected = f.listing(status="draft", rejection_reason=reason)
    private = f.listing(status="draft", is_private=True)
    headers = staff_login("moderator").headers

    def ids(query: str) -> list[int]:
        return [r["id"] for r in client.get(f"/admin/listings{query}", headers=headers).json()["items"]]

    assert ids("") == [rejected.pk, live.pk]
    assert ids("?status=unfinished") == [unfinished.pk]
    assert ids("?status=rejected") == [rejected.pk]
    assert ids("?status=private") == [private.pk]
    row = client.get("/admin/listings?status=rejected", headers=headers).json()["items"][0]
    assert (row["rejection_en"], row["is_private"]) == (reason.text_en, False)


def test_staff_send_a_message_about_a_post_once(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    item, other = f.listing(status="live"), f.listing(status="live")
    session = staff_login("moderator")
    path = f"/admin/users/{item.seller_id}/message"
    body = {"text": "Please add a photo {of} the udder", "listing_id": item.pk, "request_id": "abc-12345"}
    assert client.post(path, json=body).status_code == 401
    for _ in range(2):  # a second tap or a retry sends nothing more
        assert client.post(path, headers=session.headers, json=body).status_code == 204
    note = Notification.objects.get(user=item.seller)
    assert note.body == "Please add a photo {of} the udder"
    assert note.data["listing_id"] == str(item.pk) and note.push_after is not None
    log = AuditLog.objects.get(action="user.message")
    assert log.data == {"notification_id": note.pk, "listing_id": item.pk}

    def refused(**change: object) -> int:
        new = {**body, "request_id": "other-12345", **change}
        return client.post(path, headers=session.headers, json=new).status_code

    assert refused(text="Call me on 98765 43210") == 400
    assert refused(text="   ") == 400
    assert refused(text="x" * 301) >= 400
    assert refused(listing_id=other.pk) == 404  # somebody else's post
    User.objects.filter(pk=item.seller_id).update(deleted_at=timezone.now())
    assert refused() == 404
    assert Notification.objects.count() == 1


def test_metrics_and_lists_follow_the_india_dates(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    def at(moment: str) -> datetime:
        return datetime.fromisoformat(moment)

    before, first, last = f.listing(status="live"), f.listing(status="live"), f.listing(status="live")
    # India days 10 to 12 December: 9 Dec 18:30 UTC is already the 10th in India.
    for item, moment in [
        (before, "2026-12-09T18:29:59+00:00"),
        (first, "2026-12-09T18:30:00+00:00"),
        (last, "2026-12-12T18:29:59+00:00"),
    ]:
        Listing.objects.filter(pk=item.pk).update(created_at=at(moment), first_live_at=at(moment))
        User.objects.filter(pk=item.seller_id).update(created_at=at(moment))
        history = item.history.create(from_status="draft", to_status="pending", actor_type="user")
        again = item.history.create(from_status="draft", to_status="pending", actor_type="user")
        type(history).objects.filter(pk=history.pk).update(created_at=at(moment))
        type(history).objects.filter(pk=again.pk).update(created_at=at("2026-12-11T06:00:00+00:00"))
    days = "start=2026-12-10&end=2026-12-12"
    boss, moderator = staff_login("super_admin"), staff_login("moderator")

    body = client.get(f"/admin/metrics?{days}", headers=boss.headers).json()
    assert (body["new_users"], body["posts_sent"], body["posts_approved"]) == (2, 2, 2)
    assert body["income_paise"] == 0
    assert client.get(f"/admin/metrics?{days}", headers=moderator.headers).json()["income_paise"] is None
    assert client.get("/admin/metrics").status_code == 401

    posts = client.get(f"/admin/listings?{days}", headers=moderator.headers).json()["items"]
    assert [p["id"] for p in posts] == [last.pk, first.pk]
    people = client.get(f"/admin/users?{days}", headers=moderator.headers).json()["items"]
    assert [u["id"] for u in people] == [last.seller_id, first.seller_id]
    for path in ("reports", "orders", "audit-logs"):
        assert client.get(f"/admin/{path}?{days}", headers=boss.headers).status_code == 200
    for bad in ("start=yesterday", "start=2026-12-12&end=2026-12-10", "end=9999-12-31"):
        for path in ("metrics", "listings", "users", "reports", "orders", "audit-logs"):
            assert client.get(f"/admin/{path}?{bad}", headers=boss.headers).status_code == 400
