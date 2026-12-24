from decimal import Decimal
from typing import Annotated, Literal

import msgspec

Price = Annotated[int, msgspec.Meta(gt=0, le=10_000_000_00)]  # up to ₹1 crore, in paise
Text = Annotated[str, msgspec.Meta(max_length=1000)]


class ListingFields(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    animal_type_id: int | None = None
    breed_id: int | None = None
    sex: Literal["female", "male", ""] | None = None
    age_months: Annotated[int, msgspec.Meta(ge=0, le=400)] | None = None
    milk_litres_per_day: Annotated[float, msgspec.Meta(ge=0, le=60)] | None = None
    description: Text | None = None
    state_id: int | None = None
    district_id: int | None = None
    taluk_id: int | None = None
    village_id: int | None = None
    latitude: Decimal | None = None
    longitude: Decimal | None = None
    price_paise: Price | None = None
    # For brokers only.
    broker_seller_id: int | None = None  # the person this animal belongs to; 0 means my own
    owner_price_paise: Price | None = None  # with margin_paise, instead of price_paise
    margin_paise: Annotated[int, msgspec.Meta(ge=0, le=10_000_000_00)] | None = None
    is_private: bool | None = None  # true: only the broker sees this post


class SubmitIn(msgspec.Struct, forbid_unknown_fields=True):
    declaration_accepted: bool
    declaration_version: str


class UploadUrlIn(msgspec.Struct, forbid_unknown_fields=True):
    listing_id: int
    kind: Literal["photo", "video", "document"]
    content_type: Annotated[str, msgspec.Meta(max_length=80)]
    size_bytes: Annotated[int, msgspec.Meta(gt=0)]


class UploadUrlOut(msgspec.Struct):
    media_id: int
    upload_url: str
    method: str
    headers: dict[str, str]
    expires_in: int


class CompleteIn(msgspec.Struct, forbid_unknown_fields=True):
    media_id: int


class MediaOut(msgspec.Struct):
    id: int
    kind: str
    status: str
    url: str | None  # short-lived link for the owner; public link once live
    pending_change: bool


class EditOut(msgspec.Struct):
    status: str
    data: dict[str, object]
    rejection_reason: str | None
    rejection_note: str


class BrokerSellerRef(msgspec.Struct):
    id: int
    name: str


class OwnListingOut(msgspec.Struct):
    id: int
    status: str
    animal_type_id: int
    breed_id: int | None
    sex: str
    age_months: int | None
    milk_litres_per_day: Decimal | None
    price_paise: int | None
    description: str
    state_id: int | None
    district_id: int | None
    taluk_id: int | None
    village_id: int | None
    place: str  # village, taluk, district in the owner's language; empty when no village is chosen
    latitude: Decimal | None
    longitude: Decimal | None
    expires_at: str | None
    days_left: int | None
    rejection_reason: str | None
    rejection_note: str
    media: list[MediaOut]
    edit: EditOut | None
    broker_seller: BrokerSellerRef | None  # the person a broker posted this for
    owner_price_paise: int | None  # a broker's own sums; buyers only ever get price_paise
    margin_paise: int | None
    is_private: bool
    # "asked": tell us if it is still for sale. "hidden": no answer, so buyers do not see it now.
    sale_question: str | None


class RejectIn(msgspec.Struct, forbid_unknown_fields=True):
    reason_id: int
    note: Annotated[str, msgspec.Meta(max_length=300)] = ""


class RemoveIn(msgspec.Struct, forbid_unknown_fields=True):
    note: Annotated[str, msgspec.Meta(max_length=300)] = ""


class DecisionOut(msgspec.Struct):
    id: int
    status: str
