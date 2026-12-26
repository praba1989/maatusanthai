"""Seller routes for posts and uploads."""

from decimal import Decimal

import msgspec
from django_bolt import Request, Router

from accounts.auth import MODERATOR, USER, current_staff, current_user
from core import audit
from core.errors import ApiError
from core.requests import client_ip
from listings import media_service, rules, service
from listings.media_rules import UPLOAD_URL_SECONDS
from listings.models import Listing, ListingStatus
from listings.schemas import (
    CompleteIn,
    DecisionOut,
    ListingFields,
    MediaOut,
    OwnListingOut,
    RejectIn,
    RemoveIn,
    SubmitIn,
    UploadUrlIn,
    UploadUrlOut,
)
from listings.views import own_listing_out

router = Router(tags=["listings"])
admin_router = Router(prefix="/admin", tags=["admin"])


def _split(data: ListingFields) -> tuple[rules.Changes, int | None, service.BrokerPart]:
    raw = msgspec.structs.asdict(data)
    price = raw.pop("price_paise", None)
    broker = service.BrokerPart(
        seller_id=raw.pop("broker_seller_id"),
        owner_price_paise=raw.pop("owner_price_paise"),
        margin_paise=raw.pop("margin_paise"),
        is_private=raw.pop("is_private"),
    )
    changes = {k: v for k, v in raw.items() if k in data.__struct_fields__ and _was_sent(data, k)}
    if "milk_litres_per_day" in changes:
        # 0 clears the value.
        changes["milk_litres_per_day"] = Decimal(str(round(float(changes["milk_litres_per_day"]), 1))) or None
    if changes.get("breed_id") == 0:  # 0 means "not sure"
        changes["breed_id"] = None
    return changes, price, broker


def _was_sent(data: ListingFields, field: str) -> bool:
    # A field left out is None, so an explicit null is also "not sent".
    return getattr(data, field) is not None


def _own(request: Request, listing_id: int) -> Listing:
    listing = Listing.objects.filter(pk=listing_id, seller=current_user(request)).first()
    if listing is None:
        raise ApiError(404, "not_found", "Post not found")
    return listing


@router.post("/listings", status_code=201, **USER)
def create_listing(request: Request, data: ListingFields) -> OwnListingOut:
    changes, price, broker = _split(data)
    return own_listing_out(service.create(current_user(request), changes, price, broker))


@router.patch("/listings/{listing_id}", **USER)
def update_listing(request: Request, listing_id: int, data: ListingFields) -> OwnListingOut:
    changes, price, broker = _split(data)
    return own_listing_out(service.update(current_user(request), listing_id, changes, price, broker))


@router.delete("/listings/{listing_id}", status_code=204, **USER)
def delete_draft(request: Request, listing_id: int) -> None:
    service.delete_draft(current_user(request), listing_id)


@router.get("/me/listings", **USER)
def my_listings(
    request: Request, status: str | None = None, limit: int = 100, offset: int = 0
) -> list[OwnListingOut]:
    """Last changed first. A full page means there may be more."""
    limit, offset = max(1, min(limit, 100)), max(0, offset)
    rows = (
        Listing.objects.filter(seller=current_user(request))
        .exclude(status=ListingStatus.REMOVED)
        .select_related("seller", "broker_seller", "village", "taluk", "district")
    )
    if status:
        rows = rows.filter(status=status)
    return [
        own_listing_out(listing) for listing in rows.order_by("-updated_at", "-id")[offset : offset + limit]
    ]


@router.get("/me/listings/{listing_id}", **USER)
def my_listing(request: Request, listing_id: int) -> OwnListingOut:
    return own_listing_out(_own(request, listing_id))


@router.post("/listings/{listing_id}/submit", **USER)
def submit_listing(request: Request, listing_id: int, data: SubmitIn) -> OwnListingOut:
    if not data.declaration_accepted:
        raise ApiError(400, "declaration_required", "Accept the declaration to continue")
    return own_listing_out(service.submit(current_user(request), listing_id, data.declaration_version))


@router.delete("/listings/{listing_id}/edit", status_code=204, **USER)
def cancel_edit(request: Request, listing_id: int) -> None:
    service.cancel_edit(current_user(request), listing_id)


@router.post("/listings/{listing_id}/activate", **USER)
def activate_listing(request: Request, listing_id: int) -> OwnListingOut:
    return own_listing_out(service.activate(current_user(request), listing_id))


@router.post("/listings/{listing_id}/still-for-sale", **USER)
def still_for_sale(request: Request, listing_id: int) -> OwnListingOut:
    return own_listing_out(service.confirm_for_sale(current_user(request), listing_id))


@router.post("/listings/{listing_id}/sold", **USER)
def sold_listing(request: Request, listing_id: int) -> OwnListingOut:
    return own_listing_out(service.mark_sold(current_user(request), listing_id))


@router.delete("/listings/{listing_id}/media/{media_id}", status_code=204, **USER)
def delete_media(request: Request, listing_id: int, media_id: int) -> None:
    service.remove_media(current_user(request), listing_id, media_id)


@router.post("/media/upload-url", **USER)
def upload_url(request: Request, data: UploadUrlIn) -> UploadUrlOut:
    media, url = media_service.create_upload(
        current_user(request), data.listing_id, data.kind, data.content_type, data.size_bytes
    )
    return UploadUrlOut(
        media_id=media.pk,
        upload_url=url,
        method="PUT",
        headers={"Content-Type": data.content_type},
        expires_in=UPLOAD_URL_SECONDS,
    )


@router.post("/media/complete", **USER)
def complete_upload(request: Request, data: CompleteIn) -> MediaOut:
    media = media_service.complete_upload(current_user(request), data.media_id)
    return MediaOut(
        id=media.pk, kind=media.kind, status=media.status, url=None, pending_change=media.edit_id is not None
    )


@admin_router.post("/listings/{listing_id}/approve", **MODERATOR)
def approve(request: Request, listing_id: int) -> DecisionOut:
    staff = current_staff(request)
    listing = service.approve(staff, listing_id)
    audit.record(
        staff,
        "listing.approve",
        target_type="listing",
        target_id=listing.pk,
        data={"status": listing.status},
        ip=client_ip(request),
    )
    return DecisionOut(id=listing.pk, status=listing.status)


@admin_router.post("/listings/{listing_id}/reject", **MODERATOR)
def reject(request: Request, listing_id: int, data: RejectIn) -> DecisionOut:
    staff = current_staff(request)
    listing = service.reject(staff, listing_id, data.reason_id, data.note)
    audit.record(
        staff,
        "listing.reject",
        target_type="listing",
        target_id=listing.pk,
        data={"reason_id": data.reason_id, "status": listing.status},
        ip=client_ip(request),
    )
    return DecisionOut(id=listing.pk, status=listing.status)


@admin_router.post("/listings/{listing_id}/remove", **MODERATOR)
def remove(request: Request, listing_id: int, data: RemoveIn) -> DecisionOut:
    staff = current_staff(request)
    listing = service.remove(staff, listing_id, data.note)
    audit.record(staff, "listing.remove", target_type="listing", target_id=listing.pk, ip=client_ip(request))
    return DecisionOut(id=listing.pk, status=listing.status)
