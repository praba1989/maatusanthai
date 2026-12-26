"""Admin panel routes: dashboard, approval queue, posts, users, master data and locations."""

from datetime import datetime
from typing import Literal

from django.db import IntegrityError, transaction
from django.db.models import Case, Count, Min, Q, Sum, Value, When
from django.utils import timezone
from django_bolt import Request, Router

from accounts.auth import MODERATOR, SUPER_ADMIN, current_staff
from accounts.models import Staff, StaffRole, User
from adminpanel.schemas import (
    AdminListingOut,
    AdminMedia,
    AdminPlace,
    AnimalOwner,
    AnimalTypeIn,
    BalanceChange,
    BreedIn,
    BreedPatch,
    DashboardOut,
    HistoryRow,
    ListingPage,
    ListingRow,
    MasterItem,
    MetricsOut,
    OpenedContact,
    PlaceHit,
    PlacePatch,
    QueueItem,
    ReasonIn,
    ReasonPatch,
    SellerHistory,
    SetCreditIn,
    StaffMessageIn,
    UserContact,
    UserCredits,
    UserPage,
    UserPlan,
    UserRow,
)
from billing import credits
from billing.models import AppSettings, CreditBalance, CreditKind, CreditLedger, Order, OrderStatus
from catalog.models import AnimalType, Breed, RejectionReason
from core import audit
from core.dates import in_days
from core.errors import ApiError, JsonValue
from core.requests import client_ip
from core.search import as_number
from core.security import last_four
from listings import media_service
from listings.models import EditStatus, Listing, ListingEdit, ListingMedia, ListingStatusHistory, MediaStatus
from listings.rules import check_description
from listings.state_machine import FINAL
from locations.models import District, Place, State, Taluk, Village
from locations.names import place_line
from locations.search_key import search_key
from marketplace.models import ContactUnlock, Enquiry, Report
from notifications import service as notifications

router = Router(prefix="/admin", tags=["admin"])

WAITING_TOO_LONG_HOURS = 24  # PLAN.md section 8: target approval within 24 hours


def _hours_since(moment: datetime | None) -> float:
    if moment is None:
        return 0.0
    return round((timezone.now() - moment).total_seconds() / 3600, 1)


@router.get("/dashboard", **MODERATOR)
def dashboard(request: Request) -> DashboardOut:
    current_staff(request)
    pending_new = Listing.objects.filter(status="pending").exclude(edits__status=EditStatus.PENDING)
    edits = ListingEdit.objects.filter(status=EditStatus.PENDING)
    oldest = min(
        [
            m
            for m in (
                pending_new.aggregate(m=Min("submitted_at"))["m"],
                edits.aggregate(m=Min("submitted_at"))["m"],
            )
            if m
        ],
        default=None,
    )
    return DashboardOut(
        pending_posts=pending_new.count(),
        pending_edits=edits.count(),
        oldest_waiting_hours=_hours_since(oldest) if oldest else None,
        live_posts=Listing.objects.filter(status="live").count(),
        on_hold_posts=Listing.objects.filter(status="on_hold").count(),
        users=User.objects.filter(deleted_at__isnull=True).count(),
        open_reports=Report.objects.filter(status="open").count(),
        payments_on=AppSettings.load().payments_on,
    )


@router.get("/metrics", **MODERATOR)
def metrics(request: Request, start: str | None = None, end: str | None = None) -> MetricsOut:
    """Counts between two India dates; both days are included. The demo account is left out."""
    staff = current_staff(request)
    changes = ListingStatusHistory.objects.filter(
        in_days("created_at", start, end), listing__seller__is_demo=False
    )
    created = in_days("created_at", start, end)
    income = None
    if staff.role == StaffRole.SUPER_ADMIN:
        paid = Order.objects.filter(in_days("paid_at", start, end), status=OrderStatus.PAID, is_test=False)
        income = paid.aggregate(total=Sum("amount_paise"))["total"] or 0
    # A rejected post can be sent again, so posts are counted, not the times they were sent.
    first_sent = (
        ListingStatusHistory.objects.filter(
            from_status="draft", to_status="pending", listing__seller__is_demo=False
        )
        .values("listing_id")
        .annotate(created_at=Min("created_at"))
    )
    return MetricsOut(
        new_users=User.objects.filter(created, is_demo=False).count(),
        posts_sent=first_sent.filter(created).count(),
        posts_approved=Listing.objects.filter(
            in_days("first_live_at", start, end), first_live_at__isnull=False, seller__is_demo=False
        ).count(),
        posts_rejected=changes.filter(to_status="draft", note__startswith="rejected:").count(),
        posts_sold=changes.filter(to_status="sold", listing__is_private=False).count(),
        contacts=ContactUnlock.objects.filter(created, buyer__is_demo=False).count(),
        enquiries=Enquiry.objects.filter(created, buyer__is_demo=False).count(),
        reports=Report.objects.filter(created, reporter__is_demo=False).count(),
        income_paise=income,
    )


def _thumbnail(listing: Listing, edit: ListingEdit | None) -> str | None:
    media = (
        ListingMedia.objects.filter(listing=listing, kind="photo", status=MediaStatus.READY)
        .filter(Q(edit__isnull=True) | Q(edit=edit))
        .order_by("sort_order", "id")
        .first()
    )
    key = media.processed.get("sizes", {}).get("320") if media else None
    return media_service.signed_view_url(key) if key else None


@router.get("/queue", **MODERATOR)
def queue(request: Request, limit: int = 50) -> list[QueueItem]:
    """New posts and changes waiting for approval, oldest first."""
    current_staff(request)
    items: list[tuple[object, QueueItem]] = []
    edits = {e.listing_id: e for e in ListingEdit.objects.filter(status=EditStatus.PENDING)}
    rows = Listing.objects.select_related("animal_type", "district").filter(
        Q(status="pending") | Q(pk__in=list(edits))
    )
    for listing in rows[:500]:
        edit = edits.get(listing.pk)
        since = edit.submitted_at if edit else listing.submitted_at
        hours = _hours_since(since)
        items.append(
            (
                since,
                QueueItem(
                    listing_id=listing.pk,
                    kind="edit" if edit else "new_post",
                    animal_type=listing.animal_type.name_en,
                    district=listing.district.name_en if listing.district else "",
                    price_paise=listing.price_paise,
                    thumbnail_url=_thumbnail(listing, edit),
                    waiting_hours=hours,
                    waiting_too_long=hours >= WAITING_TOO_LONG_HOURS,
                ),
            )
        )
    items.sort(key=lambda pair: pair[0] or timezone.now())  # type: ignore[arg-type,return-value]
    return [item for _, item in items[: max(1, min(limit, 200))]]


def _admin_media(media: ListingMedia, removals: set[int]) -> AdminMedia:
    url = large = None
    if media.status == MediaStatus.READY:
        if media.kind == "photo":
            sizes = media.processed.get("sizes", {})
            # A post must open for the moderator even if a photo lacks some sizes.
            view = sizes.get("800") or sizes.get("320")
            biggest = sizes.get("1600") or view
            url = media_service.signed_view_url(view) if view else None
            large = media_service.signed_view_url(biggest) if biggest else None
        elif media.kind == "video":
            url = (
                media_service.signed_view_url(media.processed["poster"])
                if media.processed.get("poster")
                else None
            )
            large = (
                media_service.signed_view_url(media.processed["video"])
                if media.processed.get("video")
                else None
            )
        else:  # health papers stay private; short-lived links only
            url = large = media_service.signed_view_url(media.original_key)
    return AdminMedia(
        id=media.pk,
        kind=media.kind,
        status=media.status,
        url=url,
        large_url=large,
        in_pending_edit=media.edit_id is not None,
        marked_for_removal=media.pk in removals,
    )


def _seller(user: User) -> SellerHistory:
    counts = Listing.objects.filter(seller=user).aggregate(
        total=Count("id"),
        live=Count("id", filter=Q(status="live")),
    )
    rejected = ListingStatusHistory.objects.filter(listing__seller=user, note__startswith="rejected").count()
    # Posts our team removed, not unfinished posts the seller deleted.
    removed = ListingStatusHistory.objects.filter(
        listing__seller=user, to_status="removed", actor_type="staff"
    ).count()
    return SellerHistory(
        user_id=user.pk,
        name=user.name,
        phone_last4=last_four(user.phone),
        language=user.language,
        account_type=user.account_type,
        member_since=user.created_at.date().isoformat(),
        posts_total=counts["total"],
        posts_live=counts["live"],
        posts_rejected=rejected,
        posts_removed=removed,
        reports_against=Report.objects.filter(listing__seller=user).count(),
        broker_rejected=user.broker_rejected_at is not None,
    )


def _owner(listing: Listing, staff: Staff) -> AnimalOwner | None:
    person = listing.broker_seller
    if person is None:
        return None
    same: list[int] = []
    if person.phone:
        same = list(
            Listing.objects.filter(
                Q(broker_seller__phone=person.phone) | Q(seller__phone=person.phone),
                animal_type=listing.animal_type,
            )
            .exclude(pk=listing.pk)
            .exclude(status__in=[*FINAL, "draft"])
            # The same broker may well sell several animals of one owner.
            .exclude(seller=listing.seller)
            .order_by("-id")
            .values_list("pk", flat=True)[:10]
        )
    return AnimalOwner(
        name=person.name,
        phone=person.phone if staff.role == StaffRole.SUPER_ADMIN else None,
        phone_last4=last_four(person.phone),
        village=place_line((person.village, person.village.taluk), "en"),
        agreed_at=person.consent_at.isoformat(),
        maybe_same_animal=same,
    )


@router.get("/listings/{listing_id}", **MODERATOR)
def listing_detail(request: Request, listing_id: int) -> AdminListingOut:
    staff = current_staff(request)
    listing = (
        Listing.objects.select_related("animal_type", "breed", "village", "taluk", "district", "seller")
        .select_related("broker_seller__village__taluk")
        .filter(pk=listing_id)
        .first()
    )
    if listing is None:
        raise ApiError(404, "not_found", "Post not found")
    edit = ListingEdit.objects.filter(listing=listing, status=EditStatus.PENDING).first()
    removals = set(edit.data.get("remove_media_ids", [])) if edit else set()
    media = ListingMedia.objects.filter(listing=listing).filter(
        Q(edit__isnull=True) | Q(edit=edit) if edit else Q(edit__isnull=True)
    )
    return AdminListingOut(
        id=listing.pk,
        status=listing.status,
        animal_type=listing.animal_type.name_en,
        breed=listing.breed.name_en if listing.breed else None,
        sex=listing.sex,
        age_months=listing.age_months,
        milk_litres_per_day=listing.milk_litres_per_day,
        price_paise=listing.price_paise,
        description=listing.description,
        village=listing.village.name_en if listing.village else None,
        taluk=listing.taluk.name_en if listing.taluk else None,
        district=listing.district.name_en if listing.district else None,
        latitude=listing.latitude,
        longitude=listing.longitude,
        declaration_version=listing.declaration_version,
        submitted_at=listing.submitted_at.isoformat() if listing.submitted_at else None,
        expires_at=listing.expires_at.isoformat() if listing.expires_at else None,
        media=[
            _admin_media(m, removals)
            for m in media.exclude(status=MediaStatus.FAILED).order_by("sort_order", "id")
        ],
        pending_edit=dict(edit.data) if edit else None,
        seller=_seller(listing.seller),
        owner=_owner(listing, staff),
        history=[
            HistoryRow(
                from_status=h.from_status,
                to_status=h.to_status,
                actor_type=h.actor_type,
                note=h.note,
                at=h.created_at.isoformat(),
            )
            for h in listing.history.all()
        ],
    )


@router.get("/listings", **MODERATOR)
def listings(
    request: Request,
    status: str | None = None,
    district_id: int | None = None,
    seller_id: int | None = None,
    q: str | None = None,
    start: str | None = None,
    end: str | None = None,
    cursor: int | None = None,
    limit: int = 50,
) -> ListingPage:
    current_staff(request)
    """Without a status: every post except unfinished drafts and brokers' private records.

    A draft is one of three things, so it has three filters: unfinished, rejected or private.
    `q` is a post number, or part of the seller's name, animal, breed or district.
    """
    rows = Listing.objects.select_related("animal_type", "district", "seller", "rejection_reason").order_by(
        "-id"
    )
    unfinished = Q(status="draft", is_private=False, rejection_reason__isnull=True)
    if status == "unfinished":
        rows = rows.filter(unfinished)
    elif status == "rejected":
        rows = rows.filter(status="draft", is_private=False, rejection_reason__isnull=False)
    elif status == "private":
        rows = rows.filter(is_private=True)
    elif status:
        rows = rows.filter(status=status)
    else:
        rows = rows.exclude(unfinished).exclude(is_private=True)
    rows = rows.filter(in_days("created_at", start, end))
    if q and q.strip():
        term = q.strip()
        number = as_number(term)
        match = Q(seller__name__icontains=term)
        for field in ("animal_type", "breed", "district"):
            match |= Q(**{f"{field}__name_en__icontains": term}) | Q(**{f"{field}__name_ta__icontains": term})
        rows = rows.filter(match if number is None else Q(pk=number))
    if district_id:
        rows = rows.filter(district_id=district_id)
    if seller_id:
        rows = rows.filter(seller_id=seller_id)
    if cursor:
        rows = rows.filter(id__lt=cursor)
    limit = max(1, min(limit, 100))
    page = list(rows[: limit + 1])
    return ListingPage(
        items=[
            ListingRow(
                id=r.pk,
                status=r.status,
                animal_type=r.animal_type.name_en,
                district=r.district.name_en if r.district else None,
                price_paise=r.price_paise,
                seller_id=r.seller_id,
                seller_name=r.seller.name,
                seller_language=r.seller.language,
                is_private=r.is_private,
                rejection_en=r.rejection_reason.text_en if r.rejection_reason else None,
                rejection_ta=r.rejection_reason.text_ta if r.rejection_reason else None,
                created_at=r.created_at.isoformat(),
                updated_at=r.updated_at.isoformat(),
            )
            for r in page[:limit]
        ],
        next_cursor=page[limit - 1].pk if len(page) > limit else None,
    )


@router.get("/users", **MODERATOR)
def users(
    request: Request,
    q: str | None = None,
    account_type: Literal["farmer", "trader", "broker"] | None = None,
    start: str | None = None,
    end: str | None = None,
    cursor: int | None = None,
    limit: int = 50,
) -> UserPage:
    """Users by name or the last digits of their number. Full numbers are only in `user_contact`."""
    current_staff(request)
    rows = User.objects.select_related("district").annotate(posts=Count("listings")).order_by("-id")
    if q:
        term = q.strip()
        rows = (
            rows.filter(phone__endswith=term)
            if term.isdigit() and len(term) <= 4
            else rows.filter(name__icontains=term)
        )
    if account_type:
        rows = rows.filter(account_type=account_type)
    rows = rows.filter(in_days("created_at", start, end))
    if cursor:
        rows = rows.filter(id__lt=cursor)
    limit = max(1, min(limit, 100))
    page = list(rows[: limit + 1])
    left = {
        (b.user_id, b.kind): b.balance for b in CreditBalance.objects.filter(user__in=[u.pk for u in page])
    }
    return UserPage(
        items=[
            UserRow(
                id=u.pk,
                name=u.name,
                phone_last4=last_four(u.phone),
                language=u.language,
                account_type=u.account_type,
                district=u.district.name_en if u.district else None,
                posts=u.posts,
                posts_left=left.get((u.pk, CreditKind.POST), 0),
                contacts_left=left.get((u.pk, CreditKind.CONTACT), 0),
                deleted=u.deleted_at is not None,
                broker_rejected=u.broker_rejected_at is not None,
                created_at=u.created_at.isoformat(),
            )
            for u in page[:limit]
        ],
        next_cursor=page[limit - 1].pk if len(page) > limit else None,
    )


@router.get("/users/{user_id}/contact", **SUPER_ADMIN)
def user_contact(request: Request, user_id: int) -> UserContact:
    """Full contact details of one user. Every look is in the audit log, without the number."""
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    user = (
        User.objects.select_related("village", "taluk", "district")
        .filter(pk=user_id, deleted_at__isnull=True)
        .first()
    )
    if user is None:
        raise ApiError(404, "not_found", "Not found")
    audit.record(staff, "user.view_contact", target_type="user", target_id=user.pk, ip=client_ip(request))
    return UserContact(
        name=user.name,
        phone=user.phone or "",
        alternate_phone=user.alternate_phone,
        village=user.village.name_en if user.village else None,
        taluk=user.taluk.name_en if user.taluk else None,
        district=user.district.name_en if user.district else None,
    )


def _active_user(user_id: int) -> User:
    user = User.objects.filter(pk=user_id, deleted_at__isnull=True).first()
    if user is None:
        raise ApiError(404, "not_found", "Not found")
    return user


def _user_credits(user: User) -> UserCredits:
    unlocks = list(
        ContactUnlock.objects.select_related("seller")
        .filter(buyer=user, returned_at__isnull=True)
        .order_by("-id")[:50]
    )
    keys = [f"contact_unlock:{u.pk}" for u in unlocks]
    paid = set(
        CreditLedger.objects.filter(idempotency_key__in=keys).values_list("idempotency_key", flat=True)
    )
    bought = Order.objects.select_related("product").filter(
        user=user, status__in=[OrderStatus.PENDING, OrderStatus.PAID, OrderStatus.REFUNDED]
    )
    return UserCredits(
        name=user.name,
        payments_on=AppSettings.load().payments_on,
        posts_left=credits.balance_of(user, CreditKind.POST),
        contacts_left=credits.balance_of(user, CreditKind.CONTACT),
        plans=[
            UserPlan(
                order_id=o.pk,
                name_en=o.product.name_en,
                name_ta=o.product.name_ta,
                audience=o.product.audience,
                quantity=o.quantity,
                amount_paise=o.amount_paise,
                status=o.status,
                is_test=o.is_test,
                created_at=o.created_at.isoformat(),
            )
            for o in bought.order_by("-id")[:20]
        ],
        changes=[
            BalanceChange(
                id=c.pk,
                kind=c.kind,
                delta=c.delta,
                balance_after=c.balance_after,
                reason=c.reason,
                created_at=c.created_at.isoformat(),
            )
            for c in CreditLedger.objects.filter(user=user).order_by("-id")[:20]
        ],
        opened=[
            OpenedContact(
                unlock_id=u.pk,
                seller_id=u.seller_id,
                seller_name=u.seller.name,
                paid=f"contact_unlock:{u.pk}" in paid,
                created_at=u.created_at.isoformat(),
            )
            for u in unlocks
        ],
    )


@router.get("/users/{user_id}/credits", **SUPER_ADMIN)
def user_credits(request: Request, user_id: int) -> UserCredits:
    current_staff(request, StaffRole.SUPER_ADMIN)
    return _user_credits(_active_user(user_id))


@router.post("/users/{user_id}/credits", **SUPER_ADMIN)
def set_user_credit(request: Request, user_id: int, data: SetCreditIn) -> UserCredits:
    """Sets how many posts or contacts a user has left."""
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    user = _active_user(user_id)
    with transaction.atomic():
        old, new = credits.set_balance(user, data.kind, data.balance)
        if old != new:
            audit.record(
                staff,
                "user.set_credit",
                target_type="user",
                target_id=user.pk,
                data={"kind": data.kind, "from": old, "to": new},
                ip=client_ip(request),
            )
    return _user_credits(user)


@router.post("/users/{user_id}/message", status_code=204, **MODERATOR)
def message_user(request: Request, user_id: int, data: StaffMessageIn) -> None:
    """Sends one message in the staff member's own words, to the in-app list and as a push."""
    staff = current_staff(request)
    text = data.text.strip()
    if not text:
        raise ApiError(400, "empty_text", "Write a message")
    check_description(text)  # messages never contain a phone number
    user = User.objects.filter(pk=user_id, deleted_at__isnull=True).first()
    if user is None:
        raise ApiError(404, "not_found", "Not found")
    listing = None
    if data.listing_id is not None:
        listing = (
            Listing.objects.select_related("animal_type").filter(pk=data.listing_id, seller=user).first()
        )
        if listing is None:
            raise ApiError(404, "not_found", "Not found")
    with transaction.atomic():
        saved = notifications.staff_message(user, text, listing, data.request_id)
        if saved is not None:
            audit.record(
                staff,
                "user.message",
                target_type="user",
                target_id=user.pk,
                data={"notification_id": saved.pk, "listing_id": data.listing_id},
                ip=client_ip(request),
            )


# --- Master data (super admin) ------------------------------------------------------------------


@router.get("/master-data/animal-types", **MODERATOR)
def animal_types(request: Request) -> list[MasterItem]:
    current_staff(request)
    return [
        MasterItem(
            id=t.pk,
            code=t.code,
            name_en=t.name_en,
            name_ta=t.name_ta,
            active=t.active,
            sort_order=t.sort_order,
        )
        for t in AnimalType.objects.all()
    ]


@router.patch("/master-data/animal-types/{type_id}", **SUPER_ADMIN)
def update_animal_type(request: Request, type_id: int, data: AnimalTypeIn) -> MasterItem:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    item = AnimalType.objects.filter(pk=type_id).first()
    if item is None:
        raise ApiError(404, "not_found", "Not found")
    changed = _apply(item, data, ("name_en", "name_ta", "active", "sort_order"))
    audit.record(
        staff,
        "master.animal_type.update",
        target_type="animal_type",
        target_id=item.pk,
        data=changed,
        ip=client_ip(request),
    )
    return MasterItem(
        id=item.pk,
        code=item.code,
        name_en=item.name_en,
        name_ta=item.name_ta,
        active=item.active,
        sort_order=item.sort_order,
    )


@router.get("/master-data/breeds", **MODERATOR)
def breeds(request: Request, animal_type_id: int | None = None) -> list[MasterItem]:
    current_staff(request)
    rows = (
        Breed.objects.all() if animal_type_id is None else Breed.objects.filter(animal_type_id=animal_type_id)
    )
    return [
        MasterItem(
            id=b.pk,
            code=b.code,
            name_en=b.name_en,
            name_ta=b.name_ta,
            active=b.active,
            sort_order=b.sort_order,
            parent_id=b.animal_type_id,
        )
        for b in rows
    ]


@router.post("/master-data/breeds", status_code=201, **SUPER_ADMIN)
def create_breed(request: Request, data: BreedIn) -> MasterItem:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    if not AnimalType.objects.filter(pk=data.animal_type_id).exists():
        raise ApiError(400, "invalid_animal_type", "Unknown animal type")
    try:
        with transaction.atomic():
            item = Breed.objects.create(
                animal_type_id=data.animal_type_id, code=data.code, name_en=data.name_en, name_ta=data.name_ta
            )
    except IntegrityError as exc:
        raise ApiError(409, "code_taken", "This code is already used for this animal type") from exc
    audit.record(staff, "master.breed.create", target_type="breed", target_id=item.pk, ip=client_ip(request))
    return MasterItem(
        id=item.pk,
        code=item.code,
        name_en=item.name_en,
        name_ta=item.name_ta,
        active=item.active,
        sort_order=item.sort_order,
        parent_id=item.animal_type_id,
    )


@router.patch("/master-data/breeds/{breed_id}", **SUPER_ADMIN)
def update_breed(request: Request, breed_id: int, data: BreedPatch) -> MasterItem:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    item = Breed.objects.filter(pk=breed_id).first()
    if item is None:
        raise ApiError(404, "not_found", "Not found")
    changed = _apply(item, data, ("name_en", "name_ta", "active", "sort_order"))
    audit.record(
        staff,
        "master.breed.update",
        target_type="breed",
        target_id=item.pk,
        data=changed,
        ip=client_ip(request),
    )
    return MasterItem(
        id=item.pk,
        code=item.code,
        name_en=item.name_en,
        name_ta=item.name_ta,
        active=item.active,
        sort_order=item.sort_order,
        parent_id=item.animal_type_id,
    )


@router.get("/master-data/rejection-reasons", **MODERATOR)
def reasons(request: Request) -> list[MasterItem]:
    current_staff(request)
    return [
        MasterItem(
            id=r.pk,
            code=r.code,
            name_en=r.text_en,
            name_ta=r.text_ta,
            active=r.active,
            sort_order=r.sort_order,
        )
        for r in RejectionReason.objects.all()
    ]


@router.post("/master-data/rejection-reasons", status_code=201, **SUPER_ADMIN)
def create_reason(request: Request, data: ReasonIn) -> MasterItem:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    try:
        with transaction.atomic():
            item = RejectionReason.objects.create(
                code=data.code,
                text_en=data.text_en,
                text_ta=data.text_ta,
                sort_order=RejectionReason.objects.count(),
            )
    except IntegrityError as exc:
        raise ApiError(409, "code_taken", "This code is already used") from exc
    audit.record(
        staff,
        "master.reason.create",
        target_type="rejection_reason",
        target_id=item.pk,
        ip=client_ip(request),
    )
    return MasterItem(
        id=item.pk,
        code=item.code,
        name_en=item.text_en,
        name_ta=item.text_ta,
        active=item.active,
        sort_order=item.sort_order,
    )


@router.patch("/master-data/rejection-reasons/{reason_id}", **SUPER_ADMIN)
def update_reason(request: Request, reason_id: int, data: ReasonPatch) -> MasterItem:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    item = RejectionReason.objects.filter(pk=reason_id).first()
    if item is None:
        raise ApiError(404, "not_found", "Not found")
    changed = _apply(item, data, ("text_en", "text_ta", "active", "sort_order"))
    audit.record(
        staff,
        "master.reason.update",
        target_type="rejection_reason",
        target_id=item.pk,
        data=changed,
        ip=client_ip(request),
    )
    return MasterItem(
        id=item.pk,
        code=item.code,
        name_en=item.text_en,
        name_ta=item.text_ta,
        active=item.active,
        sort_order=item.sort_order,
    )


def _apply(item: object, data: object, fields: tuple[str, ...]) -> dict[str, JsonValue]:
    changed: dict[str, JsonValue] = {}
    for name in fields:
        value = getattr(data, name, None)
        if value is not None:
            setattr(item, name, value)
            changed[name] = value
    item.save()  # type: ignore[attr-defined]
    return changed


# --- Locations (super admin) --------------------------------------------------------------------

_PLACES: dict[str, type[State] | type[District] | type[Taluk] | type[Village]] = {
    "state": State,
    "district": District,
    "taluk": Taluk,
    "village": Village,
}
_ABOVE: dict[Literal["state", "district", "taluk", "village"], str] = {
    "state": "",
    "district": "state",
    "taluk": "district__state",
    "village": "taluk__district__state",
}
_PARENT = {"district": "state_id", "taluk": "district_id", "village": "taluk_id"}


@router.get("/locations", **MODERATOR)
def admin_locations(
    request: Request, level: Literal["state", "district", "taluk", "village"], parent_id: int | None = None
) -> list[AdminPlace]:
    """Includes places that are turned off."""
    current_staff(request)
    model = _PLACES[level]
    rows = model.objects.all()
    if level != "state":
        if parent_id is None:
            raise ApiError(400, "parent_required", "parent_id is required for this level")
        rows = rows.filter(**{_PARENT[level]: parent_id})
    return [_place_out(p) for p in rows[:2000]]


def _place_out(p: Place) -> AdminPlace:
    return AdminPlace(
        id=p.pk,
        lgd_code=p.lgd_code,
        name_en=p.name_en,
        name_ta=p.name_ta,
        active=p.active,
        is_sample=p.is_sample,
    )


def _parents(p: Place) -> list[Place]:
    """The places above this one, the state first."""
    above: Place | None = None
    if isinstance(p, Village):
        above = p.taluk
    elif isinstance(p, Taluk):
        above = p.district
    elif isinstance(p, District):
        above = p.state
    return [] if above is None else [*_parents(above), above]


@router.get("/locations/search", **MODERATOR)
def search_locations(request: Request, q: str) -> list[PlaceHit]:
    """Places of every level by name or government code, also when spelled a little differently.

    Districts and taluks come before villages. Includes places that are turned off.
    """
    current_staff(request)
    term = q.strip()
    if len(term) < 2:
        raise ApiError(400, "query_too_short", "Type at least 2 letters")
    key = search_key(term)
    starts = Q(name_en__istartswith=term) | Q(name_ta__startswith=term) | Q(lgd_code=term)
    match = starts | Q(name_en__icontains=term) | Q(name_ta__contains=term)
    if len(key) >= 3:
        match |= Q(search_key__startswith=key)
    hits: list[PlaceHit] = []
    for level, above in _ABOVE.items():
        rows = _PLACES[level].objects.filter(match)
        if above:
            rows = rows.select_related(above)
        best = rows.annotate(best=Case(When(starts, then=Value(0)), default=Value(1)))
        for place in best.order_by("best", "name_en", "pk")[:100]:
            hits.append(
                PlaceHit(
                    level=level, place=_place_out(place), parents=[_place_out(x) for x in _parents(place)]
                )
            )
    return hits


@router.patch("/locations/{level}/{place_id}", **SUPER_ADMIN)
def update_location(
    request: Request, level: Literal["state", "district", "taluk", "village"], place_id: int, data: PlacePatch
) -> AdminPlace:
    """Rename a place or turn it off. Places are never deleted."""
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    place = _PLACES[level].objects.filter(pk=place_id).first()
    if place is None:
        raise ApiError(404, "not_found", "Not found")
    changed = _apply(place, data, ("name_en", "name_ta", "active"))
    audit.record(
        staff,
        f"location.{level}.update",
        target_type=level,
        target_id=place.pk,
        data=changed,
        ip=client_ip(request),
    )
    return _place_out(place)
