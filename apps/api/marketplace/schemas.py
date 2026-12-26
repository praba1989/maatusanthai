from decimal import Decimal
from typing import Annotated, Literal

import msgspec


class Point(msgspec.Struct):
    latitude: float
    longitude: float


class Photo(msgspec.Struct):
    small: str
    medium: str
    large: str


class CardOut(msgspec.Struct):
    id: int
    animal_type_id: int
    breed_id: int | None
    sex: str
    age_months: int | None
    milk_litres_per_day: Decimal | None
    price_paise: int | None
    village: str | None  # None until the buyer unlocks this seller
    taluk: str
    district: str
    approx_point: Point | None  # never the exact pin
    distance_km: int | None
    photo: Photo | None
    is_own: bool
    is_favourite: bool
    by_broker: bool  # posted by a broker, who is the contact for this animal


class SearchPage(msgspec.Struct):
    items: list[CardOut]
    next_cursor: str | None


class SellerOut(msgspec.Struct):
    id: int
    name: str | None  # None until the buyer unlocks this seller
    account_type: str
    member_since: str
    unlocked: bool


class VideoOut(msgspec.Struct):
    url: str
    poster: str | None
    duration_seconds: int | None


class DetailOut(msgspec.Struct):
    card: CardOut
    description: str
    photos: list[Photo]
    video: VideoOut | None
    has_health_paper: bool
    live_since: str | None
    seller: SellerOut
    contact_cost: int  # contacts used by unlocking: 0 when already unlocked or payments are off
    contacts_left: int | None  # None while payments are off (unlimited)
    my_visit: str | None  # pending, accepted or declined: the buyer's own latest visit request


class ContactOut(msgspec.Struct):
    """The only response that ever contains a seller's phone numbers."""

    seller_id: int
    name: str
    phone: str
    alternate_phone: str | None
    contacts_left: int | None
    charged: bool


class UnlockIn(msgspec.Struct, forbid_unknown_fields=True):
    listing_id: int


class EnquiryIn(msgspec.Struct, forbid_unknown_fields=True):
    kind: Literal["call", "whatsapp", "visit"]


class EnquiryOut(msgspec.Struct):
    id: int
    listing_id: int
    kind: str
    visit_status: str
    created_at: str
    role: Literal["buyer", "seller"]
    # The buyer for a seller. The seller for a buyer, once unlocked or once the visit is accepted.
    other_name: str | None
    other_village: str | None
    animal_type_id: int
    breed_id: int | None
    price_paise: int | None


class EnquiryPage(msgspec.Struct):
    items: list[EnquiryOut]
    next_cursor: int | None


class LocationOut(msgspec.Struct):
    """The exact pin, only for a buyer whose visit request the seller accepted."""

    latitude: Decimal
    longitude: Decimal
    village: str


class ReportIn(msgspec.Struct, forbid_unknown_fields=True):
    reason: Literal["fake", "sold", "wrong_number", "slaughter", "abuse", "other"]
    note: Annotated[str, msgspec.Meta(max_length=500)] = ""


class AdminReportOut(msgspec.Struct):
    id: int
    listing_id: int
    listing_status: str
    reporter_id: int
    reason: str
    note: str
    status: str
    created_at: str
    unlock_id: int | None  # the reporter's unlock of this seller, for returning a contact


class ReportPage(msgspec.Struct):
    items: list[AdminReportOut]
    next_cursor: int | None


class ResolveReportIn(msgspec.Struct, forbid_unknown_fields=True):
    status: Literal["actioned", "dismissed"]


class ReturnContactIn(msgspec.Struct, forbid_unknown_fields=True):
    reason: Literal["wrong_number", "already_sold", "admin"]
