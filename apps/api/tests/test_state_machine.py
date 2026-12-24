from datetime import timedelta
from itertools import product

import pytest
from django.conf import settings
from django.utils import timezone

from billing import credits
from catalog.models import RejectionReason
from core.errors import ApiError
from listings import service
from listings.models import EditStatus, Listing, ListingEdit, ListingStatusHistory
from listings.state_machine import TRANSITIONS, Actor, can_transition, transition
from tests import factories as f

pytestmark = pytest.mark.django_db

STATES = list(TRANSITIONS)
ALLOWED = [(a, b) for a in STATES for b in TRANSITIONS[a]]
REFUSED = [(a, b) for a, b in product(STATES, STATES) if b not in TRANSITIONS[a]]

EXPECTED = {
    ("draft", "pending"),
    ("draft", "removed"),
    ("draft", "sold"),  # only a private post of a broker
    ("pending", "live"),
    ("pending", "awaiting_plan"),
    ("pending", "on_hold"),
    ("pending", "draft"),
    ("pending", "removed"),
    ("awaiting_plan", "live"),
    ("awaiting_plan", "pending"),
    ("awaiting_plan", "removed"),
    ("live", "on_hold"),
    ("live", "sold"),
    ("live", "removed"),
    ("on_hold", "live"),
    ("on_hold", "pending"),
    ("on_hold", "sold"),
    ("on_hold", "closed"),
    ("on_hold", "removed"),
}


def test_table_matches_plan() -> None:
    assert set(ALLOWED) == EXPECTED


@pytest.mark.parametrize(("from_status", "to_status"), ALLOWED)
def test_every_allowed_change_works_and_is_recorded(seeded: None, from_status: str, to_status: str) -> None:
    item = f.listing(status=from_status)
    transition(item, to_status, Actor.system())
    item.refresh_from_db()
    assert item.status == to_status
    row = ListingStatusHistory.objects.get(listing=item)
    assert (row.from_status, row.to_status) == (from_status, to_status)


@pytest.mark.parametrize(("from_status", "to_status"), REFUSED)
def test_every_other_change_is_refused(seeded: None, from_status: str, to_status: str) -> None:
    assert not can_transition(from_status, to_status)
    item = f.listing(status=from_status)
    with pytest.raises(ApiError) as caught:
        transition(item, to_status, Actor.system())
    assert caught.value.status_code == 409
    item.refresh_from_db()
    assert item.status == from_status
    assert not ListingStatusHistory.objects.filter(listing=item).exists()


# --- The rules around each change -------------------------------------------------------------


def test_submit_needs_complete_details_and_a_ready_photo(seeded: None) -> None:
    item = f.listing(price_paise=None)
    with pytest.raises(ApiError) as caught:
        service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    assert caught.value.code == "listing_incomplete"
    details = caught.value.details
    assert isinstance(details, dict) and "price" in str(details["missing"])


def test_submit_needs_the_current_declaration(seeded: None) -> None:
    item = f.listing()
    with pytest.raises(ApiError):
        service.submit(item.seller, item.pk, "old-version")
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    item.refresh_from_db()
    assert item.status == "pending" and item.declaration_version == settings.DECLARATION_VERSION
    assert item.declared_at is not None


def test_approve_with_payments_off_goes_live_free_for_30_days(seeded: None) -> None:
    item = f.listing(status="pending")
    service.approve(f.staff(), item.pk)
    item.refresh_from_db()
    assert item.status == "live"
    assert item.expires_at is not None
    assert abs((item.expires_at - timezone.now()) - timedelta(days=30)) < timedelta(seconds=10)
    assert credits.balance_of(item.seller, "post") == 0


def test_approve_with_payments_on_uses_one_post(seeded: None) -> None:
    f.payments(True)
    item = f.listing(status="pending")
    f.give_posts(item.seller, 2)
    service.approve(f.staff(), item.pk)
    assert credits.balance_of(item.seller, "post") == 1


def test_approve_without_posts_waits_for_a_plan_then_seller_activates(seeded: None) -> None:
    f.payments(True)
    item = f.listing(status="pending")
    service.approve(f.staff(), item.pk)
    item.refresh_from_db()
    assert item.status == "awaiting_plan"

    with pytest.raises(ApiError) as caught:
        service.activate(item.seller, item.pk)
    assert caught.value.code == "no_posts_left"

    f.give_posts(item.seller, 1)
    item.refresh_from_db()
    assert item.status == "awaiting_plan"  # topping up does not activate
    service.activate(item.seller, item.pk)
    item.refresh_from_db()
    assert item.status == "live" and item.first_live_at is not None
    assert credits.balance_of(item.seller, "post") == 0


def test_reject_returns_to_draft_with_reason_and_can_be_resubmitted(seeded: None) -> None:
    item = f.listing(status="pending")
    reason = RejectionReason.objects.get(code="unclear_photos")
    service.reject(f.staff(), item.pk, reason.pk, "Please add a side view")
    item.refresh_from_db()
    assert item.status == "draft" and item.rejection_reason == reason
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    item.refresh_from_db()
    assert item.status == "pending" and item.rejection_reason is None


def test_second_decision_on_the_same_post_is_refused(seeded: None) -> None:
    item = f.listing(status="pending")
    service.approve(f.staff(), item.pk)
    with pytest.raises(ApiError) as caught:
        service.approve(f.staff(), item.pk)
    assert caught.value.code == "already_decided"


def test_price_change_on_a_live_post_needs_no_approval(seeded: None) -> None:
    item = f.listing(status="live")
    service.update(item.seller, item.pk, {}, 70_000_00)
    item.refresh_from_db()
    assert item.status == "live" and item.price_paise == 70_000_00
    assert not ListingEdit.objects.exists()


def test_live_post_edit_waits_while_post_stays_live(seeded: None) -> None:
    item = f.listing(status="live")
    expires = item.expires_at
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    item.refresh_from_db()
    assert item.age_months == 36  # buyers still see the approved version
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    item.refresh_from_db()
    assert item.status == "live"
    assert ListingEdit.objects.get().status == EditStatus.PENDING

    with pytest.raises(ApiError) as caught:
        service.update(item.seller, item.pk, {"age_months": 41}, None)
    assert caught.value.code == "edit_pending"

    service.approve(f.staff(), item.pk)
    item.refresh_from_db()
    assert item.age_months == 40 and item.status == "live" and item.expires_at == expires


def test_rejected_live_edit_keeps_the_old_version_live(seeded: None) -> None:
    item = f.listing(status="live")
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    reason = RejectionReason.objects.get(code="details_mismatch")
    service.reject(f.staff(), item.pk, reason.pk)
    item.refresh_from_db()
    assert item.status == "live" and item.age_months == 36
    assert ListingEdit.objects.get().status == EditStatus.REJECTED


def test_edit_approved_after_30_days_keeps_post_on_hold(seeded: None) -> None:
    item = f.listing(status="live")
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    service.run_expiry(timezone.now() + timedelta(days=31))
    service.approve(f.staff(), item.pk)
    item.refresh_from_db()
    assert item.status == "on_hold" and item.age_months == 40


def test_awaiting_plan_edit_goes_back_for_approval(seeded: None) -> None:
    item = f.listing(status="awaiting_plan")
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    item.refresh_from_db()
    assert item.status == "pending"
    reason = RejectionReason.objects.get(code="details_mismatch")
    service.reject(f.staff(), item.pk, reason.pk)
    item.refresh_from_db()
    assert item.status == "awaiting_plan" and item.age_months == 36


def test_on_hold_edit_is_approved_then_activated_with_a_post(seeded: None) -> None:
    f.payments(True)
    item = f.listing(status="on_hold")
    f.give_posts(item.seller, 1)
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    with pytest.raises(ApiError) as caught:
        service.activate(item.seller, item.pk)
    assert caught.value.code == "edit_not_submitted"

    service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    service.approve(f.staff(), item.pk)
    item.refresh_from_db()
    assert item.status == "on_hold" and item.age_months == 40

    service.activate(item.seller, item.pk)
    item.refresh_from_db()
    assert item.status == "live"
    assert credits.balance_of(item.seller, "post") == 0
    assert abs((item.expires_at - timezone.now()) - timedelta(days=30)) < timedelta(seconds=10)  # type: ignore[operator]


def test_mark_sold_is_free_and_cancels_open_changes(seeded: None) -> None:
    item = f.listing(status="live")
    service.update(item.seller, item.pk, {"age_months": 40}, None)
    service.mark_sold(item.seller, item.pk)
    service.mark_sold(item.seller, item.pk)  # twice is fine
    item.refresh_from_db()
    assert item.status == "sold"
    assert ListingEdit.objects.get().status == EditStatus.CANCELLED


def test_draft_cannot_be_marked_sold(seeded: None) -> None:
    item = f.listing(status="draft")
    with pytest.raises(ApiError):
        service.mark_sold(item.seller, item.pk)


def test_seller_cannot_act_on_someone_elses_post(seeded: None) -> None:
    item = f.listing(status="live")
    with pytest.raises(ApiError) as caught:
        service.mark_sold(f.user(), item.pk)
    assert caught.value.status_code == 404


def test_text_with_a_phone_number_is_refused(seeded: None) -> None:
    item = f.listing()
    for text in ("Call 98765 43210", "contact +91-9876543210", "௯௮௭௬௫௪௩௨௧௦"):
        with pytest.raises(ApiError) as caught:
            service.update(item.seller, item.pk, {"description": text}, None)
        assert caught.value.code == "phone_number_in_text"
    service.update(item.seller, item.pk, {"description": "Gives 12 litres a day, 3 years old"}, None)


def test_animal_under_six_months_is_refused(seeded: None) -> None:
    item = f.listing()
    with pytest.raises(ApiError) as caught:
        service.update(item.seller, item.pk, {"age_months": 5}, None)
    assert caught.value.code == "animal_too_young"


def test_moving_the_clock_30_days_puts_a_live_post_on_hold(seeded: None) -> None:
    item = f.listing(status="pending")
    service.approve(f.staff(), item.pk)
    later = timezone.now() + timedelta(days=30, seconds=5)

    assert service.run_expiry(timezone.now() + timedelta(days=29)) == {"on_hold": 0, "closed": 0}
    assert service.run_expiry(later) == {"on_hold": 1, "closed": 0}
    assert service.run_expiry(later) == {"on_hold": 0, "closed": 0}  # safe to run twice
    item.refresh_from_db()
    assert item.status == "on_hold"

    assert service.run_expiry(later + timedelta(days=90, seconds=5))["closed"] == 1
    item.refresh_from_db()
    assert item.status == "closed"


def test_admin_can_remove_in_any_open_state(seeded: None) -> None:
    for status in ("draft", "pending", "awaiting_plan", "live", "on_hold"):
        item = f.listing(status=status)
        service.remove(f.staff(), item.pk)
        assert Listing.objects.get(pk=item.pk).status == "removed"


def test_submit_needs_an_alternate_number(seeded: None) -> None:
    item = f.listing()
    item.seller.alternate_phone = ""
    item.seller.save()
    with pytest.raises(ApiError) as caught:
        service.submit(item.seller, item.pk, settings.DECLARATION_VERSION)
    assert caught.value.code == "alternate_phone_required"
