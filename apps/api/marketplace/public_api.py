"""Live animals for the public website. No login, so these answers can be read and copied by anyone.

They hold less than the app shows: the taluk and district, but no village, no map point, and nothing
about the seller except whether a broker posted the animal. Add a field here only if PLAN.md allows it
for people who are not logged in.
"""

from decimal import Decimal

import msgspec
from django.db.models import Count
from django_bolt import Router
from django_bolt.auth import AllowAny
from django_bolt.middleware import rate_limit

from accounts.models import AccountType
from core.errors import ApiError
from core.ratelimits import burst, rps
from listings.models import Listing, MediaKind, MediaStatus
from marketplace.schemas import Photo
from marketplace.search import live_listings, newest_first, photo_out, public_photos_prefetch

router = Router(prefix="/public", tags=["public"])

SITEMAP_LIMIT = 20_000  # one sitemap file may hold at most 50,000 addresses; each animal has two


class PublicCard(msgspec.Struct):
    id: int
    animal_type_id: int
    breed_id: int | None
    sex: str
    age_months: int | None
    milk_litres_per_day: Decimal | None
    price_paise: int | None
    district_id: int | None
    taluk_en: str
    taluk_ta: str
    district_en: str
    district_ta: str
    photo: Photo | None
    by_broker: bool


class PublicPage(msgspec.Struct):
    items: list[PublicCard]
    next_cursor: str | None


class PublicDetail(msgspec.Struct):
    card: PublicCard
    description: str
    photos: list[Photo]
    has_health_paper: bool
    live_since: str | None


class PublicGroup(msgspec.Struct):
    """How many animals of one type are for sale in one district."""

    animal_type_id: int
    district_id: int
    count: int


class PublicSitemapItem(msgspec.Struct):
    id: int
    live_since: str | None


def _photos(listing: Listing) -> list[Photo]:
    return [p for p in (photo_out(m) for m in getattr(listing, "public_photos", [])) if p]


def _card(listing: Listing, photos: list[Photo]) -> PublicCard:
    taluk, district = listing.taluk, listing.district
    return PublicCard(
        id=listing.pk,
        animal_type_id=listing.animal_type_id,
        breed_id=listing.breed_id,
        sex=listing.sex,
        age_months=listing.age_months,
        milk_litres_per_day=listing.milk_litres_per_day,
        price_paise=listing.price_paise,
        district_id=listing.district_id,
        taluk_en=taluk.name_en if taluk else "",
        taluk_ta=taluk.name_ta if taluk else "",
        district_en=district.name_en if district else "",
        district_ta=district.name_ta if district else "",
        photo=photos[0] if photos else None,
        by_broker=listing.seller.account_type == AccountType.BROKER,
    )


def _day(listing: Listing) -> str | None:
    return listing.first_live_at.date().isoformat() if listing.first_live_at else None


# The website server asks for all visitors from one address and keeps answers for a minute.
@router.get("/animals", guards=[AllowAny()])
@rate_limit(rps=rps(50), burst=burst(200))
def public_animals(
    animal_type_id: int | None = None, district_id: int | None = None, cursor: str | None = None
) -> PublicPage:
    rows = live_listings().prefetch_related(public_photos_prefetch())
    if animal_type_id is not None:
        rows = rows.filter(animal_type_id=animal_type_id)
    if district_id is not None:
        rows = rows.filter(district_id=district_id)
    page, next_cursor = newest_first(rows, cursor)
    return PublicPage(items=[_card(row, _photos(row)) for row in page], next_cursor=next_cursor)


@router.get("/animals/{listing_id}", guards=[AllowAny()])
@rate_limit(rps=rps(50), burst=burst(200))
def public_animal(listing_id: int) -> PublicDetail:
    listing = live_listings().prefetch_related(public_photos_prefetch()).filter(pk=listing_id).first()
    if listing is None:
        raise ApiError(404, "not_found", "This animal is no longer available")
    photos = _photos(listing)
    return PublicDetail(
        card=_card(listing, photos),
        description=listing.description,
        photos=photos,
        has_health_paper=listing.media.filter(
            kind=MediaKind.DOCUMENT, status=MediaStatus.READY, edit__isnull=True
        ).exists(),
        live_since=_day(listing),
    )


@router.get("/groups", guards=[AllowAny()])
@rate_limit(rps=rps(20), burst=burst(100))
def public_groups() -> list[PublicGroup]:
    rows = (
        live_listings()
        .filter(district__isnull=False)
        .order_by()
        .values_list("animal_type_id", "district_id")
        .annotate(total=Count("id"))
        .order_by("animal_type_id", "district_id")
    )
    return [PublicGroup(animal_type_id=t, district_id=d, count=n) for t, d, n in rows if d is not None]


@router.get("/sitemap", guards=[AllowAny()])
@rate_limit(rps=rps(5), burst=burst(20))
def public_sitemap() -> list[PublicSitemapItem]:
    rows = live_listings().order_by("-expires_at", "-id")[:SITEMAP_LIMIT]
    return [PublicSitemapItem(id=row.pk, live_since=_day(row)) for row in rows]
