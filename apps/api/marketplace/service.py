"""Buyer actions. Phone numbers and exact pins leave the server only through `unlock` and `visit_location`."""

from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.models import Staff, User
from billing import credits
from billing.models import AppSettings, CreditKind, CreditLedger, LedgerReason
from core.errors import ApiError
from listings.models import Listing, ListingMedia, ListingStatus, MediaKind, MediaStatus
from marketplace import search
from marketplace.models import (
    ContactUnlock,
    Enquiry,
    EnquiryKind,
    Favourite,
    Report,
    ReportStatus,
    VisitStatus,
)
from marketplace.schemas import ContactOut, DetailOut, LocationOut, SellerOut, VideoOut
from notifications import events


def _live(viewer: User, listing_id: int) -> Listing:
    listing = search.live_listings(viewer).filter(pk=listing_id).first()
    if listing is None:
        raise ApiError(404, "not_found", "This animal is no longer available")
    return listing


def active_unlock(buyer: User, seller_id: int) -> ContactUnlock | None:
    return ContactUnlock.objects.filter(buyer=buyer, seller_id=seller_id, returned_at__isnull=True).first()


def contacts_left(user: User) -> int | None:
    if not AppSettings.load().payments_on:
        return None
    return credits.balance_of(user, CreditKind.CONTACT)


def detail(user: User, listing_id: int) -> DetailOut:
    rows = search.live_listings(user).prefetch_related(search.public_photos_prefetch())
    listing = rows.filter(pk=listing_id).first()
    if listing is None:
        raise ApiError(404, "not_found", "This animal is no longer available")
    favourite = Favourite.objects.filter(user=user, listing=listing).exists()
    own = listing.seller_id == user.pk
    unlocked = own or active_unlock(user, listing.seller_id) is not None
    card = search.card(
        listing, user, {listing.pk} if favourite else set(), {listing.seller_id} if unlocked else set()
    )
    photos = [p for p in (search.photo_out(m) for m in getattr(listing, "public_photos", [])) if p]
    video_row = ListingMedia.objects.filter(
        listing=listing, edit__isnull=True, kind=MediaKind.VIDEO, status=MediaStatus.READY
    ).first()
    video = None
    if video_row and video_row.processed.get("public") and video_row.processed.get("video"):
        from listings import media_service

        poster = video_row.processed.get("poster")
        video = VideoOut(
            url=media_service.public_url(video_row.processed["video"]),
            poster=media_service.public_url(poster) if poster else None,
            duration_seconds=video_row.duration_seconds,
        )
    payments_on = AppSettings.load().payments_on
    visit = (
        Enquiry.objects.filter(listing=listing, buyer=user, kind=EnquiryKind.VISIT)
        .order_by("-id")
        .values_list("visit_status", flat=True)
        .first()
    )
    return DetailOut(
        card=card,
        description=listing.description,
        photos=photos,
        video=video,
        has_health_paper=ListingMedia.objects.filter(
            listing=listing, edit__isnull=True, kind=MediaKind.DOCUMENT, status=MediaStatus.READY
        ).exists(),
        live_since=listing.first_live_at.isoformat() if listing.first_live_at else None,
        seller=SellerOut(
            id=listing.seller_id,
            name=listing.seller.name if unlocked else None,
            account_type=listing.seller.account_type,
            member_since=listing.seller.created_at.date().isoformat(),
            unlocked=unlocked,
        ),
        contact_cost=0 if unlocked or not payments_on else 1,
        contacts_left=credits.balance_of(user, CreditKind.CONTACT) if payments_on else None,
        my_visit=visit,
    )


def unlock(buyer: User, listing_id: int) -> ContactOut:
    """Unlocks the seller of a live post. Unlocking the same seller again costs nothing.

    The buyer's row is locked first, so two taps at the same moment use at most one contact.
    """
    with transaction.atomic():
        User.objects.select_for_update().filter(pk=buyer.pk).first()
        listing = _live(buyer, listing_id)
        seller = listing.seller
        if seller.pk == buyer.pk:
            raise ApiError(400, "cannot_unlock_self", "This is your own animal")
        if seller.deleted_at is not None or not seller.phone:
            raise ApiError(404, "not_found", "This animal is no longer available")
        charged = False
        if active_unlock(buyer, seller.pk) is None:
            row = ContactUnlock.objects.create(buyer=buyer, seller=seller, listing=listing)
            if AppSettings.load().payments_on:
                credits.apply(
                    buyer,
                    credits.Change(
                        CreditKind.CONTACT,
                        -1,
                        LedgerReason.CONTACT_UNLOCK,
                        ref_type="contact_unlock",
                        ref_id=str(row.pk),
                        idempotency_key=f"contact_unlock:{row.pk}",
                    ),
                )
                charged = True
    return ContactOut(
        seller_id=seller.pk,
        name=seller.name,
        phone=seller.phone,
        alternate_phone=seller.alternate_phone or None,
        contacts_left=contacts_left(buyer),
        charged=charged,
    )


def create_enquiry(buyer: User, listing_id: int, kind: str) -> Enquiry:
    listing = _live(buyer, listing_id)
    if listing.seller_id == buyer.pk:
        raise ApiError(400, "own_listing", "This is your own animal")
    if kind in (EnquiryKind.CALL, EnquiryKind.WHATSAPP):
        if active_unlock(buyer, listing.seller_id) is None:
            raise ApiError(403, "unlock_required", "Unlock the seller's contact first")
        enquiry = Enquiry.objects.create(listing=listing, buyer=buyer, kind=kind)
        transaction.on_commit(lambda: events.enquiry_created(enquiry.pk))
        return enquiry
    if AppSettings.load().payments_on and active_unlock(buyer, listing.seller_id) is None:
        raise ApiError(403, "unlock_required", "Unlock the seller's contact first")
    try:
        with transaction.atomic():
            enquiry = Enquiry.objects.create(
                listing=listing, buyer=buyer, kind=EnquiryKind.VISIT, visit_status=VisitStatus.PENDING
            )
        transaction.on_commit(lambda: events.enquiry_created(enquiry.pk))
        return enquiry
    except IntegrityError:
        existing = Enquiry.objects.get(
            listing=listing, buyer=buyer, kind=EnquiryKind.VISIT, visit_status=VisitStatus.PENDING
        )
        return existing  # asking twice keeps one pending request


def decide_visit(seller: User, enquiry_id: int, accept: bool) -> Enquiry:
    with transaction.atomic():
        enquiry = (
            Enquiry.objects.select_for_update(of=("self",))
            .select_related("listing")
            .filter(pk=enquiry_id, listing__seller=seller, kind=EnquiryKind.VISIT)
            .first()
        )
        if enquiry is None:
            raise ApiError(404, "not_found", "Request not found")
        wanted = VisitStatus.ACCEPTED if accept else VisitStatus.DECLINED
        if enquiry.visit_status == wanted:
            return enquiry  # the same answer twice is fine
        if enquiry.visit_status != VisitStatus.PENDING:
            raise ApiError(409, "already_decided", "You have already answered this request")
        enquiry.visit_status = wanted
        enquiry.decided_at = timezone.now()
        enquiry.save(update_fields=["visit_status", "decided_at"])
    transaction.on_commit(lambda: events.visit_decided(enquiry.pk))
    return enquiry


def visit_location(buyer: User, enquiry_id: int) -> LocationOut:
    enquiry = (
        Enquiry.objects.select_related("listing__village__taluk")
        .filter(pk=enquiry_id, buyer=buyer, kind=EnquiryKind.VISIT)
        .first()
    )
    if enquiry is None:
        raise ApiError(404, "not_found", "Request not found")
    listing = enquiry.listing
    if enquiry.visit_status != VisitStatus.ACCEPTED:
        raise ApiError(403, "visit_not_accepted", "The seller has not accepted your visit yet")
    if not search.live_listings(buyer).filter(pk=listing.pk).exists():
        raise ApiError(404, "not_found", "This animal is no longer available")
    if listing.latitude is None or listing.longitude is None:
        raise ApiError(404, "not_found", "This animal is no longer available")
    return LocationOut(
        latitude=listing.latitude,
        longitude=listing.longitude,
        village=search.village_name(listing.village, buyer.language),
    )


def set_favourite(user: User, listing_id: int, on: bool) -> None:
    if on:
        _live(user, listing_id)
        Favourite.objects.get_or_create(user=user, listing_id=listing_id)
    else:
        Favourite.objects.filter(user=user, listing_id=listing_id).delete()


def report(user: User, listing_id: int, reason: str, note: str) -> Report:
    listing = Listing.objects.filter(
        pk=listing_id,
        status__in=[ListingStatus.LIVE, ListingStatus.ON_HOLD],
        seller__is_demo=user.is_demo,
    ).first()
    if listing is None:
        raise ApiError(404, "not_found", "Post not found")
    if listing.seller_id == user.pk:
        raise ApiError(400, "own_listing", "This is your own animal")
    from listings.rules import contains_phone_number

    if contains_phone_number(note):
        raise ApiError(400, "phone_number_in_text", "Do not write phone numbers here")
    try:
        with transaction.atomic():
            return Report.objects.create(listing=listing, reporter=user, reason=reason, note=note)
    except IntegrityError:
        return Report.objects.get(listing=listing, reporter=user, status=ReportStatus.OPEN)


def return_contact(staff: Staff, unlock_id: int, reason: str) -> ContactUnlock:
    """Refunds one contact. The unlock stops counting, so a later unlock of this seller uses a new contact."""
    with transaction.atomic():
        row = ContactUnlock.objects.select_for_update().filter(pk=unlock_id).first()
        if row is None:
            raise ApiError(404, "not_found", "Unlock not found")
        if row.returned_at is not None:
            return row
        row.returned_at = timezone.now()
        row.returned_by = staff
        row.return_reason = reason
        row.save(update_fields=["returned_at", "returned_by", "return_reason"])
        charged = CreditLedger.objects.filter(idempotency_key=f"contact_unlock:{row.pk}").exists()
        if charged:
            credits.apply(
                row.buyer,
                credits.Change(
                    CreditKind.CONTACT,
                    1,
                    LedgerReason.CONTACT_RETURN,
                    ref_type="contact_unlock",
                    ref_id=str(row.pk),
                    idempotency_key=f"contact_return:{row.pk}",
                ),
            )
    return row
