"""The weekly question "Is this animal still for sale?" (PLAN.md, Listings)."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from django.utils import timezone
from django_bolt.testing import TestClient

from core.errors import ApiError
from listings import service
from listings.models import Listing
from notifications.models import Notification
from notifications.service import INDIA
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db
SELLER = "9876500300"
NOON = timezone.now().astimezone(INDIA).replace(hour=12, minute=0, second=0, microsecond=0)


def live(seller: Any = None, **fields: object) -> Listing:
    values = {"available_at": NOON - timedelta(days=7), "expires_at": NOON + timedelta(days=20), **fields}
    return f.listing(seller=seller, status="live", **values)


def listed(client: TestClient, item: Listing) -> bool:
    return client.get(f"/public/animals/{item.pk}").status_code == 200


def test_asks_after_7_days_and_hides_after_2(
    client: TestClient,
    seeded: None,
    login: Callable[[str], Session],
    django_capture_on_commit_callbacks: Callable[..., Any],
) -> None:
    session = login(SELLER)
    item = live()
    Listing.objects.filter(pk=item.pk).update(seller_id=session.user_id)

    def run(days: float) -> dict[str, int]:
        with django_capture_on_commit_callbacks(execute=True):
            return service.ask_still_for_sale(NOON + timedelta(days=days))

    def question() -> object:
        return client.get("/me/listings", headers=session.headers).json()[0]["sale_question"]

    assert run(-0.1) == {"asked": 0, "hidden": 0}
    assert run(0) == {"asked": 1, "hidden": 0}
    assert run(0) == {"asked": 0, "hidden": 0}  # safe to run twice
    assert question() == "asked" and listed(client, item)
    assert run(1.9) == {"asked": 0, "hidden": 0}
    assert run(2) == {"asked": 0, "hidden": 1}
    assert run(2) == {"asked": 0, "hidden": 0}
    assert question() == "hidden" and not listed(client, item)
    kinds = Notification.objects.filter(user_id=session.user_id).values_list("kind", flat=True)
    assert sorted(kinds) == ["sale_hidden", "sale_question"]

    path = f"/listings/{item.pk}/still-for-sale"
    before = Listing.objects.get(pk=item.pk).expires_at
    answer = client.post(path, headers=session.headers)
    assert (answer.json()["status"], answer.json()["sale_question"]) == ("live", None)
    assert client.post(path, headers=session.headers).status_code == 200
    assert listed(client, item)
    assert Listing.objects.get(pk=item.pk).expires_at == before  # the 30 days kept running


def test_only_the_owner_can_answer(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    item = live(asked_at=NOON, hidden_at=NOON)
    path = f"/listings/{item.pk}/still-for-sale"
    assert client.post(path).status_code == 401
    assert client.post(path, headers=login(SELLER).headers).status_code == 404
    assert not listed(client, item)


def test_a_hidden_post_can_be_sold_and_a_held_one_is_not_live(seeded: None) -> None:
    item = live(asked_at=NOON, hidden_at=NOON)
    assert service.mark_sold(item.seller, item.pk).status == "sold"
    held = f.listing(status="on_hold")
    with pytest.raises(ApiError):
        service.confirm_for_sale(held.seller, held.pk)


def test_who_is_not_asked(seeded: None) -> None:
    live(is_private=True)
    live(available_at=NOON - timedelta(days=6))
    f.listing(status="on_hold", available_at=NOON - timedelta(days=30))
    assert service.ask_still_for_sale(NOON) == {"asked": 0, "hidden": 0}


def test_no_question_at_night(seeded: None) -> None:
    live()
    assert service.ask_still_for_sale(NOON + timedelta(hours=10))["asked"] == 0
    assert service.ask_still_for_sale(NOON + timedelta(hours=20))["asked"] == 1


def test_activating_starts_a_new_week(seeded: None) -> None:
    item = f.listing(status="on_hold", asked_at=NOON, hidden_at=NOON)
    fresh = service.activate(item.seller, item.pk)
    assert fresh.asked_at is None and fresh.hidden_at is None and fresh.available_at is not None
