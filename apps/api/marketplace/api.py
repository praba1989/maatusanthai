"""Buy view routes: search, details, favourites, reports, contact unlock and enquiries."""

from typing import Literal

from django.db.models import Q
from django_bolt import Request, Router
from django_bolt.middleware import rate_limit

from accounts.auth import MODERATOR, USER, current_staff, current_user
from accounts.models import User
from core import audit
from core.dates import in_days
from core.errors import ApiError
from core.ratelimits import burst, rps
from core.requests import client_ip
from core.search import as_number
from marketplace import search, service
from marketplace.models import ContactUnlock, Enquiry, Favourite, Report, ReportStatus, VisitStatus
from marketplace.schemas import (
    AdminReportOut,
    CardOut,
    ContactOut,
    DetailOut,
    EnquiryIn,
    EnquiryOut,
    EnquiryPage,
    LocationOut,
    ReportIn,
    ReportPage,
    ResolveReportIn,
    ReturnContactIn,
    SearchPage,
    UnlockIn,
)

router = Router(tags=["marketplace"])
admin_router = Router(prefix="/admin", tags=["admin"])


@router.get("/listings", **USER)
def search_listings(
    request: Request,
    state_id: int | None = None,
    district_id: int | None = None,
    taluk_id: int | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    radius_km: int | None = None,
    animal_type_id: int | None = None,
    breed_id: int | None = None,
    sex: Literal["female", "male"] | None = None,
    min_price_paise: int | None = None,
    max_price_paise: int | None = None,
    cursor: str | None = None,
) -> SearchPage:
    filters = search.Filters(
        state_id=state_id,
        district_id=district_id,
        taluk_id=taluk_id,
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
        animal_type_id=animal_type_id,
        breed_id=breed_id,
        sex=sex,
        min_price_paise=min_price_paise,
        max_price_paise=max_price_paise,
        cursor=cursor,
    )
    user = current_user(request)
    items, next_cursor = search.search(user, filters)
    if animal_type_id is not None and cursor is None:
        from notifications.api import remember_search

        remember_search(user.pk, animal_type_id)
    return SearchPage(items=items, next_cursor=next_cursor)


@router.get("/listings/{listing_id}", **USER)
def listing_detail(request: Request, listing_id: int) -> DetailOut:
    return service.detail(current_user(request), listing_id)


@router.post("/listings/{listing_id}/favourite", status_code=204, **USER)
def add_favourite(request: Request, listing_id: int) -> None:
    service.set_favourite(current_user(request), listing_id, True)


@router.delete("/listings/{listing_id}/favourite", status_code=204, **USER)
def remove_favourite(request: Request, listing_id: int) -> None:
    service.set_favourite(current_user(request), listing_id, False)


@router.get("/me/favourites", **USER)
def my_favourites(request: Request) -> list[CardOut]:
    user = current_user(request)
    ids = list(Favourite.objects.filter(user=user).order_by("-id").values_list("listing_id", flat=True)[:200])
    rows = search.live_listings(user).prefetch_related(search.public_photos_prefetch()).filter(pk__in=ids)
    by_id = {r.pk: r for r in rows}
    unlocked = search.unlocked_sellers(user, (r.seller_id for r in rows))
    return [search.card(by_id[i], user, set(ids), unlocked) for i in ids if i in by_id]


@router.post("/listings/{listing_id}/report", status_code=201, **USER)
def report_listing(request: Request, listing_id: int, data: ReportIn) -> dict[str, int]:
    row = service.report(current_user(request), listing_id, data.reason, data.note.strip())
    return {"id": row.pk}


@router.post("/sellers/{seller_id}/unlock", **USER)
@rate_limit(rps=rps(1), burst=burst(10))
def unlock_seller(request: Request, seller_id: int, data: UnlockIn) -> ContactOut:
    """Returns the seller's phone numbers. The listing must be a live post of this seller."""
    contact = service.unlock(current_user(request), data.listing_id)
    if contact.seller_id != seller_id:
        raise ApiError(404, "not_found", "This animal is no longer available")
    return contact


@router.post("/listings/{listing_id}/enquiries", status_code=201, **USER)
def create_enquiry(request: Request, listing_id: int, data: EnquiryIn) -> EnquiryOut:
    user = current_user(request)
    enquiry = service.create_enquiry(user, listing_id, data.kind)
    row = Enquiry.objects.select_related("listing__seller__village__taluk").get(pk=enquiry.pk)
    return _enquiry_out(row, user, search.unlocked_sellers(user, [row.listing.seller_id]))


@router.post("/enquiries/{enquiry_id}/accept", **USER)
def accept_visit(request: Request, enquiry_id: int) -> EnquiryOut:
    user = current_user(request)
    enquiry = service.decide_visit(user, enquiry_id, accept=True)
    return _enquiry_out(
        Enquiry.objects.select_related("buyer__village__taluk", "listing").get(pk=enquiry.pk), user, set()
    )


@router.post("/enquiries/{enquiry_id}/decline", **USER)
def decline_visit(request: Request, enquiry_id: int) -> EnquiryOut:
    user = current_user(request)
    enquiry = service.decide_visit(user, enquiry_id, accept=False)
    return _enquiry_out(
        Enquiry.objects.select_related("buyer__village__taluk", "listing").get(pk=enquiry.pk), user, set()
    )


@router.get("/enquiries/{enquiry_id}/location", **USER)
def visit_location(request: Request, enquiry_id: int) -> LocationOut:
    return service.visit_location(current_user(request), enquiry_id)


def _enquiry_out(e: Enquiry, user: User, unlocked: set[int]) -> EnquiryOut:
    as_buyer = e.buyer_id == user.pk
    known = not as_buyer or e.listing.seller_id in unlocked or e.visit_status == VisitStatus.ACCEPTED
    other = e.listing.seller if as_buyer else e.buyer
    return EnquiryOut(
        id=e.pk,
        listing_id=e.listing_id,
        kind=e.kind,
        visit_status=e.visit_status,
        created_at=e.created_at.isoformat(),
        role="buyer" if as_buyer else "seller",
        other_name=other.name if known else None,
        other_village=(search.village_name(other.village, user.language) or None) if known else None,
        animal_type_id=e.listing.animal_type_id,
        breed_id=e.listing.breed_id,
        price_paise=e.listing.price_paise,
    )


@router.get("/me/enquiries", **USER)
def my_enquiries(
    request: Request, role: Literal["buyer", "seller"] = "seller", cursor: int | None = None
) -> EnquiryPage:
    user = current_user(request)
    rows = Enquiry.objects.select_related(
        "listing__seller__village__taluk", "buyer__village__taluk"
    ).order_by("-id")
    rows = rows.filter(buyer=user) if role == "buyer" else rows.filter(listing__seller=user)
    if cursor:
        rows = rows.filter(id__lt=cursor)
    page = list(rows[:51])
    unlocked = search.unlocked_sellers(user, (e.listing.seller_id for e in page))
    return EnquiryPage(
        items=[_enquiry_out(e, user, unlocked) for e in page[:50]],
        next_cursor=page[49].pk if len(page) > 50 else None,
    )


# --- Admin: reports and contact returns ---------------------------------------------------------


@admin_router.get("/reports", **MODERATOR)
def list_reports(
    request: Request,
    status: str = "open",
    q: str | None = None,
    start: str | None = None,
    end: str | None = None,
    cursor: int | None = None,
) -> ReportPage:
    current_staff(request)
    rows = Report.objects.select_related("listing").filter(status=status).order_by("-id")
    if q and q.strip():  # a post number, or part of the reason or note
        term = q.strip()
        number = as_number(term)
        words = Q(note__icontains=term) | Q(reason__icontains=term.replace(" ", "_"))
        rows = rows.filter(words if number is None else Q(listing_id=number))
    rows = rows.filter(in_days("created_at", start, end))
    if cursor:
        rows = rows.filter(id__lt=cursor)
    page = list(rows[:51])
    unlocks = {
        (u.buyer_id, u.seller_id): u.pk
        for u in ContactUnlock.objects.filter(
            Q(returned_at__isnull=True),
            buyer_id__in=[r.reporter_id for r in page],
            seller_id__in=[r.listing.seller_id for r in page],
        )
    }
    return ReportPage(
        items=[
            AdminReportOut(
                id=r.pk,
                listing_id=r.listing_id,
                listing_status=r.listing.status,
                reporter_id=r.reporter_id,
                reason=r.reason,
                note=r.note,
                status=r.status,
                created_at=r.created_at.isoformat(),
                unlock_id=unlocks.get((r.reporter_id, r.listing.seller_id)),
            )
            for r in page[:50]
        ],
        next_cursor=page[49].pk if len(page) > 50 else None,
    )


@admin_router.post("/reports/{report_id}/resolve", status_code=204, **MODERATOR)
def resolve_report(request: Request, report_id: int, data: ResolveReportIn) -> None:
    from django.utils import timezone

    staff = current_staff(request)
    updated = Report.objects.filter(pk=report_id, status=ReportStatus.OPEN).update(
        status=data.status, handled_by=staff, handled_at=timezone.now()
    )
    if updated:
        audit.record(
            staff, f"report.{data.status}", target_type="report", target_id=report_id, ip=client_ip(request)
        )


@admin_router.post("/unlocks/{unlock_id}/return", status_code=204, **MODERATOR)
def return_contact(request: Request, unlock_id: int, data: ReturnContactIn) -> None:
    staff = current_staff(request)
    service.return_contact(staff, unlock_id, data.reason)
    audit.record(
        staff,
        "contact.return",
        target_type="contact_unlock",
        target_id=unlock_id,
        data={"reason": data.reason},
        ip=client_ip(request),
    )
