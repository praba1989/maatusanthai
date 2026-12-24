"""Made-up posts for the demo account. Only demo accounts see them (DEMO_SEES in listings/models.py)."""

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from accounts.models import AccountType, Language, User
from catalog.models import AnimalType
from core.storage import s3_client
from listings import rules, tasks
from listings.models import Listing, ListingMedia, MediaKind, MediaStatus
from listings.state_machine import Actor, transition
from locations.models import Village
from marketplace.models import Enquiry, EnquiryKind, VisitStatus

PHOTOS = Path(__file__).parent / "demo_photos"
# Indian mobile numbers start with 6 to 9, so these belong to nobody and cannot log in.
SELLERS = (("+910001000001", "Demo seller Kumar"), ("+910001000002", "Demo seller Selvi"))
NOTE = "Sample post for the app review. This is not a real animal for sale."


@dataclass(frozen=True)
class Sample:
    photo: str
    animal: str
    sex: str
    age_months: int
    price_rupees: int
    milk: str | None = None


SAMPLES = (
    Sample("cow-1", "cow", "female", 48, 52_000, "12"),
    Sample("buffalo-1", "buffalo", "female", 60, 68_000, "9"),
    Sample("goat-1", "goat", "male", 14, 9_500),
    Sample("sheep-1", "sheep", "female", 18, 8_200),
    Sample("bull-1", "bull", "male", 40, 61_000),
    Sample("cow-3", "cow", "female", 36, 45_000, "8"),
)
OWN = Sample("goat-4", "goat", "female", 20, 11_000)


def village() -> Village | None:
    rows = (
        Village.objects.filter(active=True, taluk__active=True, taluk__district__active=True)
        .select_related("taluk__district")
        .order_by("id")
    )
    return rows.filter(taluk__district__name_en="Erode").first() or rows.first()


def fill(user: User, place: Village) -> None:
    """Adds what is missing, so running it again makes no second copy. The caller holds a transaction."""
    sellers = [_seller(phone, name, place) for phone, name in SELLERS]
    if not Listing.objects.filter(seller__in=sellers).exists():
        for n, sample in enumerate(SAMPLES):
            _post(sellers[n % len(sellers)], sample, place, n)
    if not Listing.objects.filter(seller=user, status="live").exists():
        # One post of the account itself, with a visit request to accept or decline.
        own = _post(user, OWN, place, len(SAMPLES), rules.POST_DAYS)
        Enquiry.objects.create(
            listing=own, buyer=sellers[0], kind=EnquiryKind.VISIT, visit_status=VisitStatus.PENDING
        )


def _seller(phone: str, name: str, place: Village) -> User:
    seller, _ = User.objects.get_or_create(
        phone=phone,
        defaults={
            "name": name,
            "is_demo": True,
            "language": Language.ENGLISH,
            "account_type": AccountType.FARMER,
            "village": place,
            "taluk": place.taluk,
            "district": place.taluk.district,
            "state_id": place.taluk.district.state_id,
            "profile_completed_at": timezone.now(),
        },
    )
    return seller


def _post(seller: User, sample: Sample, place: Village, n: int, days: int = 3650) -> Listing:
    # The sellers' samples stay for years; nobody is asked to renew them.
    now = timezone.now()
    listing = Listing.objects.create(
        seller=seller,
        animal_type=AnimalType.objects.get(code=sample.animal),
        sex=sample.sex,
        age_months=sample.age_months,
        milk_litres_per_day=Decimal(sample.milk) if sample.milk else None,
        price_paise=sample.price_rupees * 100,
        description=NOTE,
        state_id=place.taluk.district.state_id,
        district=place.taluk.district,
        taluk=place.taluk,
        village=place,
        # Points around Erode town, a few kilometres apart.
        latitude=Decimal("11.300000") + Decimal("0.03") * (n % 3),
        longitude=Decimal("77.690000") + Decimal("0.03") * (n // 3),
        submitted_at=now,
        first_live_at=now,
        available_at=now,
        expires_at=now + timedelta(days=days),
    )
    photo = ListingMedia.objects.create(
        listing=listing,
        kind=MediaKind.PHOTO,
        status=MediaStatus.PROCESSING,
        original_key=f"originals/{listing.pk}/demo-{sample.photo}.webp",
        content_type="image/webp",
    )
    data = (PHOTOS / f"{sample.photo}.webp").read_bytes()
    s3_client().put_object(
        Bucket=settings.S3_BUCKET_PRIVATE, Key=photo.original_key, Body=data, ContentType="image/webp"
    )
    tasks.process_media(photo.pk)
    transition(listing, "pending", Actor.system(), note="demo post")
    transition(listing, "live", Actor.system(), note="demo post")
    tasks.publish_listing_media(listing.pk)
    return listing
