"""Listing search for buyers. Returns live posts only, with an approximate point and never the exact pin.

Distances are measured to that approximate point too: distances to the exact pin, asked from many
places, would give the pin away. The village is named only to buyers who unlocked the seller.
"""

import base64
import binascii
import json
import math
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal, Protocol

from django.db.models import BooleanField, Prefetch, Q, QuerySet
from django.db.models.expressions import RawSQL
from django.utils.dateparse import parse_datetime

from accounts.models import AccountType, User
from core.errors import ApiError
from listings import media_service
from listings.models import BUYERS_SEE, DEMO_SEES, Listing, ListingMedia, MediaKind, MediaStatus
from locations.models import Village
from locations.names import place_line
from marketplace.models import ContactUnlock, Favourite
from marketplace.schemas import CardOut, Photo, Point

RADII_KM = (10, 25, 50, 100)
APPROX_GRID_DEGREES = Decimal("0.02")  # about 2 km: buyers see the area, not the farm
APPROX_MARGIN_M = 2000  # more than the pin can ever be from its approximate point (about 1.6 km)
PAGE_SIZE = 20
MAX_DISTANCE_OFFSET = 2000


@dataclass(frozen=True)
class Filters:
    state_id: int | None = None
    district_id: int | None = None
    taluk_id: int | None = None
    latitude: float | None = None
    longitude: float | None = None
    radius_km: int | None = None
    animal_type_id: int | None = None
    breed_id: int | None = None
    sex: str | None = None
    min_price_paise: int | None = None
    max_price_paise: int | None = None
    cursor: str | None = None

    @property
    def by_distance(self) -> bool:
        return self.latitude is not None or self.longitude is not None or self.radius_km is not None

    @property
    def by_place(self) -> bool:
        return any(v is not None for v in (self.state_id, self.district_id, self.taluk_id))


def approx_point(latitude: Decimal | None, longitude: Decimal | None) -> Point | None:
    """The centre of the grid cell the pin falls in. The same for every post in that cell."""
    if latitude is None or longitude is None:
        return None
    step = APPROX_GRID_DEGREES

    def snap(value: Decimal) -> float:
        return float((math.floor(value / step) + Decimal("0.5")) * step)

    return Point(latitude=snap(latitude), longitude=snap(longitude))


# The same point as `approx_point`, for distances inside the database.
_APPROX_SQL = (
    "ST_SetSRID(ST_MakePoint("
    + ", ".join(
        f"((floor(listings.{column} / {APPROX_GRID_DEGREES}) + 0.5) * {APPROX_GRID_DEGREES})::float8"
        for column in ("longitude", "latitude")
    )
    + "), 4326)::geography"
)


def photo_out(media: ListingMedia) -> Photo | None:
    sizes = media.processed.get("sizes", {})
    if not media.processed.get("public") or not sizes:
        return None
    small, medium = sizes.get("320"), sizes.get("800")
    large = sizes.get("1600") or medium
    if not (small and medium and large):
        return None
    return Photo(
        small=media_service.public_url(small),
        medium=media_service.public_url(medium),
        large=media_service.public_url(large),
    )


def public_photos_prefetch() -> (
    "Prefetch[Literal['media'], QuerySet[ListingMedia], Literal['public_photos']]"
):
    return Prefetch(
        "media",
        queryset=ListingMedia.objects.filter(
            edit__isnull=True, status=MediaStatus.READY, kind=MediaKind.PHOTO
        ).order_by("sort_order", "id"),
        to_attr="public_photos",
    )


class _Named(Protocol):
    name_en: str
    name_ta: str


def place_name(place: _Named | None, language: str) -> str:
    """Place names follow the user's language."""
    if place is None:
        return ""
    return place.name_en if language == "en" else place.name_ta


def village_name(village: Village | None, language: str) -> str:
    """The village with its taluk, because many villages share one name."""
    if village is None:
        return ""
    return place_line((village, village.taluk), language)


def unlocked_sellers(user: User, seller_ids: Iterable[int]) -> set[int]:
    """The sellers among these whose contact this buyer has."""
    return set(
        ContactUnlock.objects.filter(
            buyer=user, seller_id__in=set(seller_ids), returned_at__isnull=True
        ).values_list("seller_id", flat=True)
    )


def card(listing: Listing, user: User, favourites: set[int], unlocked: set[int]) -> CardOut:
    photos = [p for p in (photo_out(m) for m in getattr(listing, "public_photos", [])) if p]
    distance = getattr(listing, "distance_m", None)
    return CardOut(
        id=listing.pk,
        animal_type_id=listing.animal_type_id,
        breed_id=listing.breed_id,
        sex=listing.sex,
        age_months=listing.age_months,
        milk_litres_per_day=listing.milk_litres_per_day,
        price_paise=listing.price_paise,
        village=place_name(listing.village, user.language)
        if listing.seller_id == user.pk or listing.seller_id in unlocked
        else None,
        taluk=place_name(listing.taluk, user.language),
        district=place_name(listing.district, user.language),
        approx_point=approx_point(listing.latitude, listing.longitude),
        distance_km=max(1, round(distance / 1000)) if distance is not None else None,
        photo=photos[0] if photos else None,
        is_own=listing.seller_id == user.pk,
        is_favourite=listing.pk in favourites,
        by_broker=listing.seller.account_type == AccountType.BROKER,
    )


def _decode(cursor: str) -> dict[str, object]:
    try:
        value = json.loads(base64.urlsafe_b64decode(cursor.encode()).decode())
    except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
        raise ApiError(400, "invalid_cursor", "The page link is not valid") from exc
    if not isinstance(value, dict):
        raise ApiError(400, "invalid_cursor", "The page link is not valid")
    return value


def _encode(value: dict[str, object]) -> str:
    return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).decode()


def live_listings(viewer: User | None = None) -> QuerySet[Listing]:
    """The posts this person may see. Without a login (the website) that is every real post."""
    shown = DEMO_SEES if viewer is not None and viewer.is_demo else BUYERS_SEE
    return Listing.objects.filter(shown).select_related("village", "taluk", "district", "seller")


def newest_first(rows: QuerySet[Listing], cursor: str | None) -> tuple[list[Listing], str | None]:
    """One page of posts and the link to the next page. The latest expiry is the most recent post."""
    rows = rows.order_by("-expires_at", "-id")
    if cursor:
        value = _decode(cursor)
        after_expiry, after_id = value.get("e"), value.get("i")
        if not isinstance(after_expiry, str) or not isinstance(after_id, int):
            raise ApiError(400, "invalid_cursor", "The page link is not valid")
        try:
            moment = parse_datetime(after_expiry)
        except ValueError:
            moment = None
        if moment is None or moment.tzinfo is None:
            raise ApiError(400, "invalid_cursor", "The page link is not valid")
        rows = rows.filter(Q(expires_at__lt=moment) | Q(expires_at=moment, id__lt=after_id))
    page = list[Listing](rows[: PAGE_SIZE + 1])
    last = page[PAGE_SIZE - 1] if len(page) > PAGE_SIZE else None
    link = _encode({"e": last.expires_at.isoformat(), "i": last.pk}) if last and last.expires_at else None
    return page[:PAGE_SIZE], link


def search(user: User, f: Filters) -> tuple[list[CardOut], str | None]:
    if f.by_distance and f.by_place:
        raise ApiError(400, "filter_conflict", "Filter by place or by distance, not both")
    rows = live_listings(user).prefetch_related(public_photos_prefetch())
    for field in ("state_id", "district_id", "taluk_id", "animal_type_id", "breed_id"):
        value = getattr(f, field)
        if value is not None:
            rows = rows.filter(**{field: value})
    if f.sex:
        rows = rows.filter(sex=f.sex)
    if f.min_price_paise is not None:
        rows = rows.filter(price_paise__gte=f.min_price_paise)
    if f.max_price_paise is not None:
        rows = rows.filter(price_paise__lte=f.max_price_paise)

    page: list[Listing]
    if f.by_distance:
        cursor = _decode(f.cursor) if f.cursor else {}
        if f.latitude is None or f.longitude is None or f.radius_km not in RADII_KM:
            raise ApiError(
                400, "invalid_distance", "Give latitude, longitude and a radius of 10, 25, 50 or 100 km"
            )
        if not (-90 <= f.latitude <= 90 and -180 <= f.longitude <= 180):
            raise ApiError(400, "invalid_distance", "The location is not valid")
        point = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography"
        params = [f.longitude, f.latitude]
        radius = f.radius_km * 1000
        rows = (
            rows.annotate(distance_m=RawSQL(f"ST_Distance({_APPROX_SQL}, {point})", params))  # noqa: S611
            .filter(
                # The first test uses the index and is always wider, so only the second one decides.
                RawSQL(  # noqa: S611 (values are bound parameters)
                    f"ST_DWithin(listings.location, {point}, %s) AND ST_DWithin({_APPROX_SQL}, {point}, %s)",
                    [*params, radius + APPROX_MARGIN_M, *params, radius],
                    output_field=BooleanField(),
                )
            )
            .order_by("distance_m", "-id")
        )
        offset = cursor.get("offset", 0)
        if not isinstance(offset, int) or not 0 <= offset <= MAX_DISTANCE_OFFSET:
            raise ApiError(400, "invalid_cursor", "The page link is not valid")
        page = list[Listing](rows[offset : offset + PAGE_SIZE + 1])
        next_cursor = _encode({"offset": offset + PAGE_SIZE}) if len(page) > PAGE_SIZE else None
    else:
        page, next_cursor = newest_first(rows, f.cursor)

    page = page[:PAGE_SIZE]
    favourites = set(
        Favourite.objects.filter(user=user, listing_id__in=[p.pk for p in page]).values_list(
            "listing_id", flat=True
        )
    )
    unlocked = unlocked_sellers(user, (p.seller_id for p in page))
    return [card(listing, user, favourites, unlocked) for listing in page], next_cursor
