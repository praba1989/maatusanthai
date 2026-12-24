from collections.abc import Callable
from datetime import timedelta

import pytest
from django.utils import timezone
from django_bolt.testing import TestClient

from accounts.models import AuditLog
from catalog.models import Breed, RejectionReason
from listings.models import Listing, MediaStatus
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
