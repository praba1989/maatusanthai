"""Notification jobs. Each is safe to run twice: notifications have a unique dedupe key."""

from datetime import timedelta

from celery import shared_task
from django.db.models import Q
from django.utils import timezone

from accounts.models import User
from catalog.models import RejectionReason
from listings.models import BUYERS_SEE, Listing, ListingStatus
from marketplace.models import Enquiry, EnquiryKind, VisitStatus
from notifications import messages, service
from notifications.models import Notification, NotificationSettings

BATCH = 500


def _animal_name(listing: Listing, language: str) -> str:
    return listing.animal_type.name_ta if language == "ta" else listing.animal_type.name_en


def _area(listing: Listing, language: str) -> str:
    """The taluk. The village is only for buyers who unlocked the seller."""
    if not listing.taluk:
        return ""
    return listing.taluk.name_ta if language == "ta" else listing.taluk.name_en


@shared_task(name="notifications.match_new_listing")
def match_new_listing(listing_id: int) -> int:
    """Alerts buyers in the same district who chose or recently searched this animal type."""
    listing = (
        Listing.objects.select_related("animal_type", "taluk")
        .filter(BUYERS_SEE, pk=listing_id, first_live_at__isnull=False)
        .first()
    )
    if listing is None or listing.district_id is None:
        return 0
    code = listing.animal_type.code
    opted_out = NotificationSettings.objects.filter(new_animals=False).values("user_id")
    interested = NotificationSettings.objects.filter(
        Q(animal_type_codes__contains=[code]) | Q(recent_animal_type_codes__contains=[code])
    ).values("user_id")
    buyers = (
        User.objects.filter(
            district_id=listing.district_id, deleted_at__isnull=True, is_demo=False, pk__in=interested
        )
        .exclude(pk=listing.seller_id)
        .exclude(pk__in=opted_out)
        .order_by("pk")
    )
    push_after = service.next_alert_time(timezone.now())
    created = 0
    last_id = 0
    while True:
        batch = list(buyers.filter(pk__gt=last_id)[:BATCH])
        if not batch:
            break
        rows = []
        for buyer in batch:
            title, body = messages.render(
                service.NEW_LISTING,
                buyer.language,
                animal=_animal_name(listing, buyer.language),
                area=_area(listing, buyer.language),
                price=messages.rupees(listing.price_paise),
            )
            rows.append(
                Notification(
                    user=buyer,
                    kind=service.NEW_LISTING,
                    title=title,
                    body=body,
                    data={"screen": "listing", "listing_id": str(listing.pk), "view": "buy"},
                    dedupe_key=f"new_listing:{listing.pk}:{buyer.pk}",
                    push_after=push_after,
                )
            )
        created += len(Notification.objects.bulk_create(rows, ignore_conflicts=True))
        last_id = batch[-1].pk
    deliver_due.delay()
    return created


@shared_task(name="notifications.deliver_due")
def deliver_due() -> int:
    return service.deliver_due()


@shared_task(name="notifications.enquiry_created")
def enquiry_created(enquiry_id: int) -> None:
    enquiry = (
        Enquiry.objects.select_related("listing__animal_type", "listing__seller", "buyer")
        .filter(pk=enquiry_id)
        .first()
    )
    if enquiry is None:
        return
    seller = enquiry.listing.seller
    settings_row = NotificationSettings.objects.filter(user=seller).first()
    if settings_row is not None and not settings_row.enquiries:
        return
    kind = "visit_request" if enquiry.kind == EnquiryKind.VISIT else "enquiry"
    day = timezone.localdate()
    note = service.notify(
        seller,
        kind,
        {"animal": _animal_name(enquiry.listing, seller.language), "name": enquiry.buyer.name},
        {"screen": "enquiries", "listing_id": str(enquiry.listing_id), "view": "sell"},
        # One message per buyer, post and kind a day, however often they tap Call.
        dedupe_key=f"enquiry:{enquiry.listing_id}:{enquiry.buyer_id}:{enquiry.kind}:{day.isoformat()}"
        if kind == "enquiry"
        else f"visit_request:{enquiry.pk}",
        push_after=timezone.now(),
    )
    service.send_now(note)


@shared_task(name="notifications.visit_decided")
def visit_decided(enquiry_id: int) -> None:
    enquiry = Enquiry.objects.select_related("buyer").filter(pk=enquiry_id).first()
    if enquiry is None or enquiry.visit_status not in (VisitStatus.ACCEPTED, VisitStatus.DECLINED):
        return
    kind = "visit_accepted" if enquiry.visit_status == VisitStatus.ACCEPTED else "visit_declined"
    note = service.notify(
        enquiry.buyer,
        kind,
        {},
        {
            "screen": "enquiry",
            "enquiry_id": str(enquiry.pk),
            "listing_id": str(enquiry.listing_id),
            "view": "buy",
        },
        dedupe_key=f"{kind}:{enquiry.pk}",
        push_after=timezone.now(),
    )
    service.send_now(note)


def _seller_message(listing: Listing, kind: str, key: str, reason: str = "") -> None:
    seller = listing.seller
    note = service.notify(
        seller,
        kind,
        {"animal": _animal_name(listing, seller.language), "reason": reason},
        {"screen": "my_listing", "listing_id": str(listing.pk), "view": "sell"},
        dedupe_key=key,
        push_after=service.next_alert_time(timezone.now()),
    )
    if note is not None and note.push_after and note.push_after <= timezone.now():
        service.send_now(note)


@shared_task(name="notifications.listing_decided")
def listing_decided(listing_id: int, kind: str, key: str, reason_id: int | None = None) -> None:
    listing = Listing.objects.select_related("seller", "animal_type").filter(pk=listing_id).first()
    if listing is None or listing.seller.deleted_at is not None:
        return
    row = RejectionReason.objects.filter(pk=reason_id).first() if reason_id else None
    # Only the fixed reason text: a moderator's own note is shown in the app, not in a push.
    text = "" if row is None else row.text_ta if listing.seller.language == "ta" else row.text_en
    _seller_message(listing, kind, f"{kind}:{key}", text.rstrip(". "))


@shared_task(name="notifications.broker_decided")
def broker_decided(user_id: int, kind: str, key: str) -> None:
    user = User.objects.filter(pk=user_id, deleted_at__isnull=True).first()
    if user is None:
        return
    push_after = service.next_alert_time(timezone.now())
    note = service.notify(user, kind, {}, {}, dedupe_key=key, push_after=push_after)
    if note is not None and push_after <= timezone.now():
        service.send_now(note)


@shared_task(name="notifications.listing_on_hold")
def listing_on_hold(listing_id: int) -> None:
    listing = Listing.objects.select_related("seller", "animal_type").filter(pk=listing_id).first()
    if listing is None or listing.status != ListingStatus.ON_HOLD or listing.on_hold_at is None:
        return
    _seller_message(listing, "on_hold", f"on_hold:{listing.pk}:{listing.on_hold_at.isoformat()}")


@shared_task(name="notifications.hold_reminders")
def hold_reminders() -> int:
    """Reminds sellers 3 days before a post goes on hold. Runs every hour."""
    now = timezone.now()
    due = Listing.objects.select_related("seller", "animal_type").filter(
        status=ListingStatus.LIVE, expires_at__gt=now, expires_at__lte=now + timedelta(days=3)
    )
    count = 0
    for listing in due:
        if listing.expires_at is None:
            continue
        _seller_message(listing, "hold_soon", f"hold_soon:{listing.pk}:{listing.expires_at.isoformat()}")
        count += 1
    return count


@shared_task(name="notifications.sale_question")
def sale_question(listing_id: int, kind: str) -> None:
    """Asks if the animal is still for sale, or says that the post is hidden. Not after an answer."""
    listing = Listing.objects.select_related("seller", "animal_type").filter(pk=listing_id).first()
    if listing is None or listing.status != ListingStatus.LIVE or listing.asked_at is None:
        return
    if listing.seller.deleted_at is None:
        _seller_message(listing, kind, f"{kind}:{listing.pk}:{listing.asked_at.isoformat()}")
