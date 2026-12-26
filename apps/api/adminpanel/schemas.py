from decimal import Decimal
from typing import Annotated, Literal

import msgspec

Name = Annotated[str, msgspec.Meta(min_length=1, max_length=120)]


class DashboardOut(msgspec.Struct):
    pending_posts: int
    pending_edits: int
    oldest_waiting_hours: float | None
    live_posts: int
    on_hold_posts: int
    users: int
    open_reports: int
    payments_on: bool


class MetricsOut(msgspec.Struct):
    """What happened between two dates."""

    new_users: int
    posts_sent: int  # sent for approval for the first time
    posts_approved: int  # shown to buyers for the first time
    posts_rejected: int
    posts_sold: int
    contacts: int  # buyers who opened a seller's contact
    enquiries: int
    reports: int
    income_paise: int | None  # paid plans without tests and refunds; super admins only


class QueueItem(msgspec.Struct):
    listing_id: int
    kind: Literal["new_post", "edit"]
    animal_type: str
    district: str
    price_paise: int | None
    thumbnail_url: str | None
    waiting_hours: float
    waiting_too_long: bool


class AdminMedia(msgspec.Struct):
    id: int
    kind: str
    status: str
    url: str | None  # short-lived signed link
    large_url: str | None
    in_pending_edit: bool
    marked_for_removal: bool


class SellerHistory(msgspec.Struct):
    user_id: int
    name: str
    phone_last4: str
    language: str
    account_type: str
    member_since: str
    posts_total: int
    posts_live: int
    posts_rejected: int
    posts_removed: int
    reports_against: int
    broker_rejected: bool


class AnimalOwner(msgspec.Struct):
    """The person a broker posted for. A super admin may call them to check the post."""

    name: str
    phone: str | None  # only for a super admin
    phone_last4: str
    village: str
    agreed_at: str  # when the broker confirmed that this person agreed
    # Open posts of the same kind of animal, by the owner or by another broker for the same number.
    maybe_same_animal: list[int]


class HistoryRow(msgspec.Struct):
    from_status: str
    to_status: str
    actor_type: str
    note: str
    at: str


class AdminListingOut(msgspec.Struct):
    id: int
    status: str
    animal_type: str
    breed: str | None
    sex: str
    age_months: int | None
    milk_litres_per_day: Decimal | None
    price_paise: int | None
    description: str
    village: str | None
    taluk: str | None
    district: str | None
    latitude: Decimal | None
    longitude: Decimal | None
    declaration_version: str
    submitted_at: str | None
    expires_at: str | None
    media: list[AdminMedia]
    pending_edit: dict[str, object] | None
    seller: SellerHistory
    owner: AnimalOwner | None  # only for a broker's post for someone else
    history: list[HistoryRow]


class ListingRow(msgspec.Struct):
    id: int
    status: str
    animal_type: str
    district: str | None
    price_paise: int | None
    seller_id: int
    seller_name: str
    seller_language: str
    is_private: bool  # a broker's own record; buyers do not see it
    rejection_en: str | None  # why a draft was sent back to the seller
    rejection_ta: str | None
    created_at: str
    updated_at: str


class ListingPage(msgspec.Struct):
    items: list[ListingRow]
    next_cursor: int | None


class UserRow(msgspec.Struct):
    id: int
    name: str
    phone_last4: str
    language: str
    account_type: str
    district: str | None
    posts: int
    posts_left: int
    contacts_left: int
    deleted: bool
    broker_rejected: bool
    created_at: str


class StaffMessageIn(msgspec.Struct, forbid_unknown_fields=True):
    text: Annotated[str, msgspec.Meta(min_length=1, max_length=300)]
    request_id: Annotated[str, msgspec.Meta(min_length=8, max_length=64)]  # the same id is sent only once
    listing_id: int | None = None  # the post the message is about


class UserContact(msgspec.Struct):
    """Full contact details of one user, for super admins only."""

    name: str
    phone: str
    alternate_phone: str
    village: str | None
    taluk: str | None
    district: str | None


class UserPlan(msgspec.Struct):
    """One purchase."""

    order_id: int
    name_en: str
    name_ta: str
    audience: str
    quantity: int
    amount_paise: int
    status: str
    is_test: bool
    created_at: str


class BalanceChange(msgspec.Struct):
    id: int
    kind: str
    delta: int
    balance_after: int
    reason: str
    created_at: str


class OpenedContact(msgspec.Struct):
    unlock_id: int
    seller_id: int
    seller_name: str
    paid: bool  # false: opened while contacts were free
    created_at: str


class UserCredits(msgspec.Struct):
    """What one user bought, has left and used. For super admins only."""

    name: str
    payments_on: bool
    posts_left: int
    contacts_left: int
    plans: list[UserPlan]
    changes: list[BalanceChange]
    opened: list[OpenedContact]


class SetCreditIn(msgspec.Struct, forbid_unknown_fields=True):
    kind: Literal["post", "contact"]
    balance: Annotated[int, msgspec.Meta(ge=0, le=1000)]  # the new number, not the difference


class UserPage(msgspec.Struct):
    items: list[UserRow]
    next_cursor: int | None


class AnimalTypeIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name_en: Name | None = None
    name_ta: Name | None = None
    active: bool | None = None
    sort_order: int | None = None


class BreedIn(msgspec.Struct, forbid_unknown_fields=True):
    animal_type_id: int
    code: Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9_]{2,48}$")]
    name_en: Name
    name_ta: Name


class BreedPatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name_en: Name | None = None
    name_ta: Name | None = None
    active: bool | None = None
    sort_order: int | None = None


class ReasonIn(msgspec.Struct, forbid_unknown_fields=True):
    code: Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9_]{2,48}$")]
    text_en: Annotated[str, msgspec.Meta(min_length=1, max_length=200)]
    text_ta: Annotated[str, msgspec.Meta(min_length=1, max_length=200)]


class ReasonPatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    text_en: Annotated[str, msgspec.Meta(min_length=1, max_length=200)] | None = None
    text_ta: Annotated[str, msgspec.Meta(min_length=1, max_length=200)] | None = None
    active: bool | None = None
    sort_order: int | None = None


class MasterItem(msgspec.Struct):
    id: int
    code: str
    name_en: str
    name_ta: str
    active: bool
    sort_order: int
    parent_id: int | None = None


class PlacePatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name_en: Name | None = None
    name_ta: Name | None = None
    active: bool | None = None


class AdminPlace(msgspec.Struct):
    id: int
    lgd_code: str
    name_en: str
    name_ta: str
    active: bool
    is_sample: bool


class PlaceHit(msgspec.Struct):
    level: Literal["state", "district", "taluk", "village"]
    place: AdminPlace
    parents: list[AdminPlace]  # the places above it, the state first
