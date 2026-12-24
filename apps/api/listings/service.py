"""Post actions. Business rules live here; routes only call these functions."""

import functools
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from accounts import brokers
from accounts.models import Staff, User
from billing import credits
from billing.models import AppSettings, CreditKind, LedgerReason
from catalog.models import RejectionReason
from core.errors import ApiError, JsonValue
from listings import rules
from listings.models import (
    BUYERS_SEE,
    ActorType,
    EditStatus,
    Listing,
    ListingEdit,
    ListingMedia,
    ListingStatus,
    MediaKind,
    MediaStatus,
)
from listings.state_machine import FINAL, Actor, transition

S = ListingStatus


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "Post not found")


def lock_own(user: User, listing_id: int) -> Listing:
    listing = Listing.objects.select_for_update().filter(pk=listing_id, seller=user).first()
    if listing is None:
        raise _not_found()
    return listing


def lock(listing_id: int) -> Listing:
    listing = Listing.objects.select_for_update().filter(pk=listing_id).first()
    if listing is None:
        raise _not_found()
    return listing


def _user_actor(user: User) -> Actor:
    return Actor(ActorType.USER, user.pk)


def _staff_actor(staff: Staff) -> Actor:
    return Actor(ActorType.STAFF, staff.pk)


def _validate_changes(listing: Listing, changes: rules.Changes) -> None:
    merged = {field: changes.get(field, getattr(listing, field)) for field in rules.DETAIL_FIELDS}
    if "description" in changes:
        rules.check_description(str(changes["description"] or ""))
    if "animal_type_id" in changes or "breed_id" in changes:
        if merged["animal_type_id"] is None:
            raise ApiError(400, "invalid_animal_type", "Choose an animal type")
        breed = merged["breed_id"]
        rules.check_animal(
            rules.as_id(merged["animal_type_id"], "animal_type_id"),
            None if breed is None else rules.as_id(breed, "breed_id"),
        )
    if changes.get("age_months") is not None:
        rules.check_age(rules.as_id(changes["age_months"], "age_months"))
    location_keys = {"state_id", "district_id", "taluk_id", "village_id"}
    if location_keys & changes.keys():
        if not location_keys <= changes.keys():
            raise ApiError(400, "invalid_location", "Send state, district, taluk and village together")
        rules.check_location(
            *(rules.as_id(changes[key], key) for key in ("state_id", "district_id", "taluk_id", "village_id"))
        )
    if {"latitude", "longitude"} & changes.keys():
        if changes.get("latitude") is None or changes.get("longitude") is None:
            raise ApiError(400, "invalid_point", "Send both latitude and longitude")
        rules.check_point(Decimal(str(changes["latitude"])), Decimal(str(changes["longitude"])))


@dataclass(frozen=True)
class BrokerPart:
    """What only a broker can set on a post. None: not sent."""

    seller_id: int | None = None
    owner_price_paise: int | None = None
    margin_paise: int | None = None
    is_private: bool | None = None


NO_BROKER_PART = BrokerPart()


def _apply_broker_part(listing: Listing, user: User, price_paise: int | None, part: BrokerPart) -> None:
    if part.seller_id is not None:
        _link_seller(listing, user, part.seller_id)
    if part.is_private is not None and part.is_private != listing.is_private:
        if part.is_private:
            brokers.check_broker(user)
            if listing.status not in (S.DRAFT, S.LIVE):
                raise ApiError(409, "not_private_now", "This post cannot be made private now")
        listing.is_private = part.is_private
        _still_for_sale(listing, timezone.now())  # they just decided about this post
    if part.owner_price_paise is None and part.margin_paise is None:
        if price_paise is not None:
            # A plain price replaces the sums, so they can never disagree with the price buyers see.
            listing.owner_price_paise = listing.margin_paise = None
        return
    brokers.check_broker(user)
    if price_paise is not None:
        raise ApiError(400, "price_conflict", "Send the price, or the owner's price and the margin")
    owner = listing.owner_price_paise if part.owner_price_paise is None else part.owner_price_paise
    margin = (listing.margin_paise or 0) if part.margin_paise is None else part.margin_paise
    if owner is None:
        raise ApiError(400, "owner_price_required", "Enter the owner's price")
    if owner + margin > rules.MAX_PRICE_PAISE:
        raise ApiError(400, "invalid_price", "The price is too high")
    listing.owner_price_paise, listing.margin_paise = owner, margin
    listing.price_paise = owner + margin


def _link_seller(listing: Listing, user: User, broker_seller_id: int) -> None:
    """Brokers choose whose animal it is, before the post is approved. 0 means their own animal."""
    if broker_seller_id == (listing.broker_seller_id or 0):
        return
    if listing.status != S.DRAFT:
        raise ApiError(409, "seller_not_changeable", "The seller of this post cannot be changed now")
    if broker_seller_id == 0:
        listing.broker_seller = None
        return
    brokers.check_broker(user)
    listing.broker_seller = brokers.lock_seller(user, broker_seller_id)


def create(
    user: User, changes: rules.Changes, price_paise: int | None, broker: BrokerPart = NO_BROKER_PART
) -> Listing:
    brokers.check_not_rejected(user)
    if "animal_type_id" not in changes:
        raise ApiError(400, "invalid_animal_type", "Choose an animal type")
    listing = Listing(seller=user, animal_type_id=rules.as_id(changes["animal_type_id"], "animal_type_id"))
    _validate_changes(listing, changes)
    for field, value in changes.items():
        setattr(listing, field, value)
    listing.price_paise = price_paise
    with transaction.atomic():
        _apply_broker_part(listing, user, price_paise, broker)
        listing.save()
    return listing


def _open_edit(listing: Listing) -> ListingEdit | None:
    return (
        ListingEdit.objects.select_for_update()
        .filter(listing=listing, status__in=[EditStatus.DRAFT, EditStatus.PENDING])
        .first()
    )


def update(
    user: User,
    listing_id: int,
    changes: rules.Changes,
    price_paise: int | None,
    broker: BrokerPart = NO_BROKER_PART,
) -> Listing:
    """Draft posts change directly. Approved posts collect detail changes in an edit draft.

    A price change never needs approval.
    """
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if listing.status in FINAL or listing.status == S.PENDING:
            raise ApiError(
                409, "listing_not_editable", "This post cannot be changed now", {"status": listing.status}
            )
        if price_paise is not None:
            if price_paise <= 0:
                raise ApiError(400, "invalid_price", "Enter a price")
            listing.price_paise = price_paise
        _apply_broker_part(listing, user, price_paise, broker)
        if changes:
            _validate_changes(listing, changes)
            if listing.status == S.DRAFT:
                for field, value in changes.items():
                    setattr(listing, field, value)
            else:
                edit = _open_edit(listing)
                if edit is not None and edit.status == EditStatus.PENDING:
                    raise ApiError(409, "edit_pending", "Your earlier changes are waiting for approval")
                if edit is None:
                    edit = ListingEdit.objects.create(listing=listing)
                edit.data = {**edit.data, **{k: _jsonable(v) for k, v in changes.items()}}
                edit.save(update_fields=["data"])
        listing.save()
        return listing


def _jsonable(value: object) -> object:
    return str(value) if isinstance(value, Decimal) else value


def edit_draft_for_media(listing: Listing) -> ListingEdit | None:
    """New files of an approved post belong to its edit draft, so buyers do not see them before approval."""
    if listing.status == S.DRAFT:
        return None
    if listing.status in FINAL or listing.status == S.PENDING:
        raise ApiError(
            409, "listing_not_editable", "This post cannot be changed now", {"status": listing.status}
        )
    edit = _open_edit(listing)
    if edit is not None and edit.status == EditStatus.PENDING:
        raise ApiError(409, "edit_pending", "Your earlier changes are waiting for approval")
    return edit or ListingEdit.objects.create(listing=listing)


def remove_media(user: User, listing_id: int, media_id: int) -> None:
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        media = ListingMedia.objects.filter(pk=media_id, listing=listing).first()
        if media is None:
            raise ApiError(404, "not_found", "File not found")
        if listing.status == S.DRAFT or (media.edit is not None and media.edit.status == EditStatus.DRAFT):
            from listings import media_service

            media_service.delete_media_rows([media])
            return
        edit = edit_draft_for_media(listing)
        if edit is None:
            raise ApiError(409, "listing_not_editable", "This post cannot be changed now")
        ids = set(edit.data.get("remove_media_ids", []))
        ids.add(media.pk)
        edit.data = {**edit.data, "remove_media_ids": sorted(ids)}
        edit.save(update_fields=["data"])


def _visible_photos(listing: Listing) -> int:
    return ListingMedia.objects.filter(
        listing=listing, edit__isnull=True, kind=MediaKind.PHOTO, status=MediaStatus.READY
    ).count()


def submit(user: User, listing_id: int, declaration_version: str) -> Listing:
    """Sends a draft for approval, or sends the changes of an approved post."""
    brokers.check_not_rejected(user)
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if declaration_version != settings.DECLARATION_VERSION:
            raise ApiError(400, "declaration_outdated", "Read and accept the latest declaration")
        if listing.status == S.DRAFT:
            if not user.alternate_phone:
                # PLAN.md, Accounts: an alternate number is needed before submitting a post.
                raise ApiError(
                    400, "alternate_phone_required", "Add another mobile number in your details first"
                )
            _check_complete(listing)
            listing.declaration_version = declaration_version
            listing.declared_at = timezone.now()
            listing.submitted_at = timezone.now()
            listing.rejection_reason = None
            listing.rejection_note = ""
            listing.is_private = False  # sending a post for approval means buyers should see it
            transition(listing, S.PENDING, _user_actor(user))
            return listing
        edit = _open_edit(listing)
        if edit is None or edit.status != EditStatus.DRAFT:
            raise ApiError(409, "nothing_to_submit", "There are no changes to send")
        has_files = edit.media.exists()
        if not edit.data and not has_files:
            raise ApiError(409, "nothing_to_submit", "There are no changes to send")
        if edit.media.filter(status__in=[MediaStatus.UPLOADING, MediaStatus.PROCESSING]).exists():
            raise ApiError(409, "media_not_ready", "Wait until the files have finished uploading")
        edit.status = EditStatus.PENDING
        edit.from_status = listing.status
        edit.submitted_at = timezone.now()
        edit.save(update_fields=["status", "from_status", "submitted_at"])
        listing.declaration_version = declaration_version
        listing.declared_at = timezone.now()
        if listing.status in (S.AWAITING_PLAN, S.ON_HOLD):
            # Hidden posts wait for approval as a whole; a live post stays live.
            transition(listing, S.PENDING, _user_actor(user), note="edit submitted")
        else:
            listing.save()
        return listing


def _check_complete(listing: Listing) -> None:
    missing = [
        name
        for name, value in (
            ("animal_type", listing.animal_type_id),
            ("age_months", listing.age_months),
            ("price", listing.price_paise),
            ("village", listing.village_id),
            ("map_pin", listing.latitude),
        )
        if value is None
    ]
    if _visible_photos(listing) == 0:
        missing.append("photo")
    if ListingMedia.objects.filter(
        listing=listing, status__in=[MediaStatus.UPLOADING, MediaStatus.PROCESSING]
    ).exists():
        raise ApiError(409, "media_not_ready", "Wait until the files have finished uploading")
    if missing:
        raise ApiError(
            400, "listing_incomplete", "Fill in all the details", {"missing": list[JsonValue](missing)}
        )


def _use_post(listing: Listing, reason: str, key: str) -> bool:
    """Takes one post from the seller. Returns False when payments are off (posting is free)."""
    if not AppSettings.load().payments_on:
        return False
    credits.apply(
        listing.seller,
        credits.Change(CreditKind.POST, -1, reason, "listing", str(listing.pk), idempotency_key=key),
    )
    return True


def _has_post(listing: Listing) -> bool:
    return not AppSettings.load().payments_on or credits.balance_of(listing.seller, CreditKind.POST) > 0


def _still_for_sale(listing: Listing, now: datetime) -> None:
    """The seller said so, or the post just went live: ask again in a week. The caller saves."""
    listing.available_at = now
    listing.asked_at = listing.hidden_at = None


def _go_live_first_time(listing: Listing, actor: Actor, now: datetime) -> None:
    _use_post(listing, LedgerReason.POST_LIVE, f"post_live:{listing.pk}")
    listing.first_live_at = now
    _still_for_sale(listing, now)
    listing.expires_at = now + timedelta(days=rules.POST_DAYS)
    transition(listing, S.LIVE, actor)
    from listings import media_service
    from notifications import events

    transaction.on_commit(lambda: media_service.publish_later(listing.pk))
    # New-animal alerts go out only the first time a post goes live.
    transaction.on_commit(lambda: events.listing_first_live(listing.pk))


def _apply_edit(listing: Listing, edit: ListingEdit) -> None:
    for field, value in edit.data.items():
        if field in rules.DETAIL_FIELDS:
            setattr(
                listing,
                field,
                Decimal(value)
                if field in ("latitude", "longitude", "milk_litres_per_day") and value is not None
                else value,
            )
    from listings import media_service

    remove_ids = edit.data.get("remove_media_ids", [])
    media_service.delete_media_rows(
        list(ListingMedia.objects.filter(listing=listing, pk__in=remove_ids, edit__isnull=True))
    )
    ListingMedia.objects.filter(edit=edit).update(edit=None)


def _tell_seller(listing: Listing, kind: str, key: str, reason_id: int | None = None) -> None:
    from notifications import events

    transaction.on_commit(functools.partial(events.listing_decided, listing.pk, kind, key, reason_id))


def _submission_key(listing: Listing) -> str:
    """One decision per submission: a corrected post that is sent again gets a new message."""
    sent = listing.submitted_at.isoformat() if listing.submitted_at else "none"
    return f"{listing.pk}:{sent}"


def approve(staff: Staff, listing_id: int) -> Listing:
    """Approves a pending post, or the pending changes of a post. Safe when two moderators click at once."""
    now = timezone.now()
    actor = _staff_actor(staff)
    with transaction.atomic():
        listing = lock(listing_id)
        if listing.seller.broker_rejected_at is not None:
            raise ApiError(409, "broker_rejected", "This broker is rejected, so their posts cannot go live")
        edit = (
            ListingEdit.objects.select_for_update().filter(listing=listing, status=EditStatus.PENDING).first()
        )
        if edit is not None:
            _apply_edit(listing, edit)
            edit.status = EditStatus.APPROVED
            edit.decided_by = staff
            edit.decided_at = now
            edit.save(update_fields=["status", "decided_by", "decided_at"])
        if edit is not None and listing.status in (S.LIVE, S.ON_HOLD):
            # Approving changes of a live post uses no post and keeps expires_at. If the 30 days ended
            # while the changes waited, the post stays on hold with the new details.
            listing.save()
            from listings import media_service

            transaction.on_commit(lambda: media_service.publish_later(listing.pk))
            kind = "changes_approved" if listing.status == S.LIVE else "changes_on_hold"
            _tell_seller(listing, kind, f"edit:{edit.pk}")
            return listing
        if listing.status != S.PENDING:
            raise ApiError(409, "already_decided", "Another moderator has already decided this post")
        key = f"edit:{edit.pk}" if edit is not None else _submission_key(listing)
        if listing.first_live_at is not None:
            # A post that was live before: approved changes wait on hold until the seller activates it.
            transition(listing, S.ON_HOLD, actor, note="changes approved")
            _tell_seller(listing, "changes_on_hold", key)
        elif _has_post(listing):
            _go_live_first_time(listing, actor, now)
            _tell_seller(listing, "post_approved", key)
        else:
            transition(listing, S.AWAITING_PLAN, actor)
            _tell_seller(listing, "post_needs_plan", key)
        return listing


def reject(staff: Staff, listing_id: int, reason_id: int, note: str = "") -> Listing:
    reason = RejectionReason.objects.filter(pk=reason_id, active=True).first()
    if reason is None:
        raise ApiError(400, "invalid_reason", "Choose a rejection reason")
    rules.check_description(note)
    now = timezone.now()
    actor = _staff_actor(staff)
    with transaction.atomic():
        listing = lock(listing_id)
        edit = (
            ListingEdit.objects.select_for_update().filter(listing=listing, status=EditStatus.PENDING).first()
        )
        if edit is not None:
            edit.status = EditStatus.REJECTED
            edit.rejection_reason = reason
            edit.rejection_note = note
            edit.decided_by = staff
            edit.decided_at = now
            edit.save()
            if listing.status == S.PENDING and edit.from_status:
                # The old approved version stays; the post returns to where it was.
                transition(listing, edit.from_status, actor, note=f"edit rejected: {reason.code}")
            _tell_seller(listing, "changes_rejected", f"edit:{edit.pk}", reason.pk)
            return listing
        if listing.status != S.PENDING:
            raise ApiError(409, "already_decided", "Another moderator has already decided this post")
        listing.rejection_reason = reason
        listing.rejection_note = note
        transition(listing, S.DRAFT, actor, note=f"rejected: {reason.code}")
        _tell_seller(listing, "post_rejected", _submission_key(listing), reason.pk)
        return listing


def activate(user: User, listing_id: int) -> Listing:
    """Puts an on-hold or awaiting-plan post live. Uses one post and starts 30 new days."""
    brokers.check_not_rejected(user)
    now = timezone.now()
    actor = _user_actor(user)
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if ListingEdit.objects.filter(listing=listing, status=EditStatus.DRAFT).exists():
            raise ApiError(409, "edit_not_submitted", "Send your changes for approval first")
        if listing.status == S.AWAITING_PLAN:
            if not _has_post(listing):
                raise ApiError(409, "no_posts_left", "You have no posts left. Buy a plan to continue")
            _go_live_first_time(listing, actor, now)
            return listing
        if listing.status != S.ON_HOLD:
            raise ApiError(
                409, "invalid_status_change", "This post cannot be activated now", {"status": listing.status}
            )
        if not _has_post(listing):
            raise ApiError(409, "no_posts_left", "You have no posts left. Buy a plan to continue")
        hold_key = listing.on_hold_at.isoformat() if listing.on_hold_at else "none"
        _use_post(listing, LedgerReason.POST_ACTIVATE, f"post_activate:{listing.pk}:{hold_key}")
        listing.expires_at = now + timedelta(days=rules.POST_DAYS)
        listing.is_private = False
        _still_for_sale(listing, now)
        transition(listing, S.LIVE, actor, note="activated")
        from listings import media_service

        transaction.on_commit(lambda: media_service.publish_later(listing.pk))
        return listing


def _cancel_open_edits(listing: Listing) -> None:
    ListingEdit.objects.filter(listing=listing, status__in=[EditStatus.DRAFT, EditStatus.PENDING]).update(
        status=EditStatus.CANCELLED
    )


def confirm_for_sale(user: User, listing_id: int) -> Listing:
    """The seller answers "still for sale". A hidden post is shown again. Uses no post."""
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if listing.status != S.LIVE:
            raise ApiError(409, "invalid_status_change", "This post is not live", {"status": listing.status})
        if listing.asked_at is not None:  # pressing the button twice is fine
            _still_for_sale(listing, timezone.now())
            listing.save(update_fields=["available_at", "asked_at", "hidden_at", "updated_at"])
        return listing


def mark_sold(user: User, listing_id: int) -> Listing:
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if listing.status == S.SOLD:
            return listing  # pressing the button twice is fine
        if listing.status == S.DRAFT and not listing.is_private:
            raise ApiError(
                409, "invalid_status_change", "An unfinished post cannot be sold", {"status": listing.status}
            )
        _cancel_open_edits(listing)
        transition(listing, S.SOLD, _user_actor(user))
        return listing


def remove(staff: Staff, listing_id: int, note: str = "") -> Listing:
    with transaction.atomic():
        listing = lock(listing_id)
        _cancel_open_edits(listing)
        transition(listing, S.REMOVED, _staff_actor(staff), note=note)
        from listings import media_service

        transaction.on_commit(lambda: media_service.unpublish_later(listing.pk))
        _tell_seller(listing, "post_removed", str(listing.pk))
        return listing


def delete_draft(user: User, listing_id: int) -> None:
    """The seller deletes an unfinished or rejected post. Its files are deleted; it was never public."""
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        if listing.status == S.REMOVED:
            return  # pressing the button twice is fine
        if listing.status != S.DRAFT:
            raise ApiError(
                409,
                "listing_not_deletable",
                "Only an unfinished post can be deleted",
                {"status": listing.status},
            )
        transition(listing, S.REMOVED, _user_actor(user), note="deleted by seller")
        from listings import media_service

        media_service.delete_media_rows(list(ListingMedia.objects.filter(listing=listing)))


def cancel_edit(user: User, listing_id: int) -> None:
    with transaction.atomic():
        listing = lock_own(user, listing_id)
        edit = _open_edit(listing)
        if edit is None or edit.status != EditStatus.DRAFT:
            raise ApiError(409, "nothing_to_cancel", "There is no unsent change to cancel")
        edit.status = EditStatus.CANCELLED
        edit.save(update_fields=["status"])


def _after_hold(listing_id: int) -> None:
    from listings import media_service
    from notifications import events

    media_service.unpublish_later(listing_id)
    events.listing_on_hold(listing_id)


def run_expiry(now: datetime | None = None) -> dict[str, int]:
    """Live → on hold after 30 days; on hold → closed after 90 days. Safe to run twice."""
    now = now or timezone.now()
    moved = {"on_hold": 0, "closed": 0}
    due_live = Listing.objects.filter(status=S.LIVE, expires_at__lte=now).values_list("pk", flat=True)
    for listing_id in list(due_live):
        with transaction.atomic():
            listing = (
                Listing.objects.select_for_update(skip_locked=True)
                .filter(pk=listing_id, status=S.LIVE)
                .first()
            )
            if listing and listing.expires_at and listing.expires_at <= now:
                transition(listing, S.ON_HOLD, Actor.system(), note="30 days over")
                listing.on_hold_at = now
                listing.save(update_fields=["on_hold_at"])
                moved["on_hold"] += 1
                held_id = listing.pk
                transaction.on_commit(functools.partial(_after_hold, held_id))
    cutoff = now - timedelta(days=rules.CLOSE_AFTER_HOLD_DAYS)
    due_hold = Listing.objects.filter(status=S.ON_HOLD, on_hold_at__lte=cutoff).values_list("pk", flat=True)
    for listing_id in list(due_hold):
        with transaction.atomic():
            listing = (
                Listing.objects.select_for_update(skip_locked=True)
                .filter(pk=listing_id, status=S.ON_HOLD)
                .first()
            )
            if listing and listing.on_hold_at and listing.on_hold_at <= cutoff:
                _cancel_open_edits(listing)
                transition(listing, S.CLOSED, Actor.system(), note="90 days on hold")
                moved["closed"] += 1
    return moved


def _tell_later(event: str, listing_id: int) -> None:
    from notifications import events

    transaction.on_commit(functools.partial(events.sale_question, listing_id, event))


def ask_still_for_sale(now: datetime | None = None) -> dict[str, int]:
    """Asks a week after the last answer; hides posts with no answer in 2 days. Safe to run twice."""
    from notifications.service import in_alert_window

    now = now or timezone.now()
    done = {"asked": 0, "hidden": 0}
    shown = Listing.objects.filter(BUYERS_SEE, expires_at__gt=now)
    # Hidden first, so a question always gets its full 2 days, also after the worker was down.
    late = shown.filter(asked_at__lte=now - timedelta(days=rules.HIDE_AFTER_DAYS))
    for listing_id in list(late.values_list("pk", flat=True)):
        with transaction.atomic():
            # The filter runs again under the lock: the seller may have answered meanwhile.
            row = late.select_for_update(of=("self",), skip_locked=True).filter(pk=listing_id).first()
            if row is not None:
                row.hidden_at = now
                row.save(update_fields=["hidden_at", "updated_at"])
                done["hidden"] += 1
                _tell_later("sale_hidden", listing_id)
    if not in_alert_window(now):
        return done  # ask only when the push can go out, so the night does not eat into the 2 days
    due = shown.filter(asked_at__isnull=True, available_at__lte=now - timedelta(days=rules.ASK_AFTER_DAYS))
    for listing_id in list(due.values_list("pk", flat=True)):
        with transaction.atomic():
            row = due.select_for_update(of=("self",), skip_locked=True).filter(pk=listing_id).first()
            if row is not None:
                row.asked_at = now
                row.save(update_fields=["asked_at", "updated_at"])
                done["asked"] += 1
                _tell_later("sale_question", listing_id)
    return done
