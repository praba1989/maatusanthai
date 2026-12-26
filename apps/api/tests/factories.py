"""Helpers that build rows directly, for tests of rules that start from a given state."""

from datetime import timedelta
from decimal import Decimal
from itertools import count

from django.utils import timezone

from accounts.models import Staff, User
from billing import credits
from billing.models import AppSettings, LedgerReason
from catalog.models import AnimalType
from listings.models import Listing, ListingMedia, MediaStatus
from locations.models import Village

_numbers = count(1)


def user(complete: bool = True) -> User:
    n = next(_numbers)
    seller = User.objects.create(
        phone=f"+9198{n:08d}", alternate_phone=f"+9197{n:08d}", name=f"Seller {n}", account_type="farmer"
    )
    if complete:
        village = Village.objects.select_related("taluk__district__state").first()
        assert village is not None
        seller.village, seller.taluk = village, village.taluk
        seller.district, seller.state = village.taluk.district, village.taluk.district.state
        seller.profile_completed_at = timezone.now()
        seller.save()
    return seller


def staff(role: str = "moderator") -> Staff:
    n = next(_numbers)
    return Staff.objects.create(email=f"staff{n}@example.test", name="Mod", role=role, password_hash="x")


def listing(seller: User | None = None, status: str = "draft", **fields: object) -> Listing:
    seller = seller or user()
    village = Village.objects.select_related("taluk__district__state").first()
    assert village is not None
    cow = AnimalType.objects.get(code="cow")
    now = timezone.now()
    defaults: dict[str, object] = {
        "animal_type": cow,
        "age_months": 36,
        "price_paise": 65_000_00,
        "village": village,
        "taluk": village.taluk,
        "district": village.taluk.district,
        "state": village.taluk.district.state,
        "latitude": Decimal("11.000000"),
        "longitude": Decimal("77.500000"),
    }
    if status in ("live", "on_hold", "sold", "closed"):
        defaults["first_live_at"] = now - timedelta(days=1)
        defaults["expires_at"] = now + timedelta(days=29)
    if status in ("on_hold", "closed"):
        defaults["on_hold_at"] = now
    defaults.update(fields)
    item = Listing.objects.create(seller=seller, status=status, **defaults)
    ready_photo(item)
    return item


def ready_photo(item: Listing) -> ListingMedia:
    n = next(_numbers)
    return ListingMedia.objects.create(
        listing=item,
        kind="photo",
        status=MediaStatus.READY,
        original_key=f"originals/{item.pk}/test{n}.jpg",
        content_type="image/jpeg",
        processed={"sizes": {"800": f"processed/{item.pk}/{n}/800.jpg"}, "public": False},
    )


def payments(on: bool, posts_paid: bool = True) -> None:
    AppSettings.objects.update_or_create(id=1, defaults={"payments_on": on, "posts_paid": posts_paid})


def give_posts(seller: User, amount: int) -> None:
    credits.apply(seller, credits.Change("post", amount, LedgerReason.ADJUSTMENT))
