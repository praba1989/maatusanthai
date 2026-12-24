"""Builds the seller's view of their own post."""

import math

from django.utils import timezone

from listings import media_service
from listings.models import EditStatus, Listing, ListingEdit, ListingMedia, ListingStatus, MediaStatus
from listings.schemas import BrokerSellerRef, EditOut, MediaOut, OwnListingOut


def _media_url(media: ListingMedia) -> str | None:
    if media.status != MediaStatus.READY:
        return None
    if media.kind == "document":
        return media_service.signed_view_url(media.original_key)
    key = (
        media.processed.get("sizes", {}).get("800")
        or media.processed.get("poster")
        or media.processed.get("video")
    )
    if not key:
        return None
    if media.processed.get("public"):
        return media_service.public_url(key)
    return media_service.signed_view_url(key)


def days_left(listing: Listing) -> int | None:
    if listing.status != "live" or listing.expires_at is None:
        return None
    seconds = (listing.expires_at - timezone.now()).total_seconds()
    return max(0, math.ceil(seconds / 86400))


def _sale_question(listing: Listing) -> str | None:
    if listing.status != ListingStatus.LIVE or listing.asked_at is None:
        return None
    return "hidden" if listing.hidden_at else "asked"


def _place(listing: Listing) -> str:
    if listing.village is None:
        return ""
    english = listing.seller.language == "en"
    places = (listing.village, listing.taluk, listing.district)
    return ", ".join(p.name_en if english else p.name_ta for p in places if p is not None)


def own_listing_out(listing: Listing) -> OwnListingOut:
    edit = (
        ListingEdit.objects.select_related("rejection_reason")
        .filter(listing=listing)
        .exclude(status__in=[EditStatus.APPROVED, EditStatus.CANCELLED])
        .order_by("-id")
        .first()
    )
    media = media_service.visible_media(listing) + media_service.edit_media(listing)
    return OwnListingOut(
        id=listing.pk,
        status=listing.status,
        animal_type_id=listing.animal_type_id,
        breed_id=listing.breed_id,
        sex=listing.sex,
        age_months=listing.age_months,
        milk_litres_per_day=listing.milk_litres_per_day,
        price_paise=listing.price_paise,
        description=listing.description,
        state_id=listing.state_id,
        district_id=listing.district_id,
        taluk_id=listing.taluk_id,
        village_id=listing.village_id,
        place=_place(listing),
        latitude=listing.latitude,
        longitude=listing.longitude,
        expires_at=listing.expires_at.isoformat() if listing.expires_at else None,
        days_left=days_left(listing),
        rejection_reason=listing.rejection_reason.code if listing.rejection_reason else None,
        rejection_note=listing.rejection_note,
        media=[
            MediaOut(
                id=m.pk, kind=m.kind, status=m.status, url=_media_url(m), pending_change=m.edit_id is not None
            )
            for m in media
        ],
        edit=EditOut(
            status=edit.status,
            data=edit.data,
            rejection_reason=edit.rejection_reason.code if edit.rejection_reason else None,
            rejection_note=edit.rejection_note,
        )
        if edit
        else None,
        broker_seller=BrokerSellerRef(id=listing.broker_seller.pk, name=listing.broker_seller.name)
        if listing.broker_seller
        else None,
        owner_price_paise=listing.owner_price_paise,
        margin_paise=listing.margin_paise,
        is_private=listing.is_private,
        sale_question=_sale_question(listing),
    )
