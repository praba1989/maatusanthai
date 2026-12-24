from typing import Annotated, Literal

import msgspec

Phone = Annotated[str, msgspec.Meta(min_length=10, max_length=16)]
OtpCode = Annotated[str, msgspec.Meta(min_length=4, max_length=8, pattern=r"^\d+$")]
Pin = Annotated[str, msgspec.Meta(pattern=r"^[0-9]{4}\Z")]
Token = Annotated[str, msgspec.Meta(min_length=20, max_length=200)]


class OtpRequestIn(msgspec.Struct, forbid_unknown_fields=True):
    phone: Phone
    language: Literal["ta", "en"] = "ta"
    forgot_pin: bool = False  # true: send a code even when the number has a PIN


class OtpRequestOut(msgspec.Struct):
    login_with: Literal["code", "pin"]  # "pin": the number has a PIN and no code was sent
    resend_after_seconds: int


class OtpVerifyIn(msgspec.Struct, forbid_unknown_fields=True):
    phone: Phone
    code: OtpCode


class PinLoginIn(msgspec.Struct, forbid_unknown_fields=True):
    phone: Phone
    pin: Pin


class PinIn(msgspec.Struct, forbid_unknown_fields=True):
    pin: Pin


class RefreshIn(msgspec.Struct, forbid_unknown_fields=True):
    refresh_token: Token


class TokensOut(msgspec.Struct):
    access_token: str
    refresh_token: str
    expires_in: int
    token_type: str = "Bearer"  # noqa: S105 (not a secret)


class PlaceRef(msgspec.Struct):
    id: int
    name_en: str
    name_ta: str


class MeOut(msgspec.Struct):
    id: int
    phone_last4: str  # the full number is never sent back
    alternate_phone_last4: str
    name: str
    language: str
    account_type: str
    state: PlaceRef | None
    district: PlaceRef | None
    taluk: PlaceRef | None
    village: PlaceRef | None
    profile_complete: bool
    has_pin: bool
    broker_rejected: bool  # an admin stopped this broker: no new posts


class LoginOut(msgspec.Struct):
    tokens: TokensOut
    user: MeOut
    new_account: bool


class LocationIn(msgspec.Struct, forbid_unknown_fields=True):
    state_id: int
    district_id: int
    taluk_id: int
    village_id: int


class MePatchIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=80)] | None = None
    language: Literal["ta", "en"] | None = None
    account_type: Literal["farmer", "trader", "broker"] | None = None
    location: LocationIn | None = None
    alternate_phone: Annotated[str, msgspec.Meta(max_length=16)] | None = None


class BrokerSellerIn(msgspec.Struct, forbid_unknown_fields=True):
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=80)]
    phone: Phone
    village_id: int
    consent: bool  # the seller agreed to the sale and to sharing these details


class BrokerSellerPatchIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=80)] | None = None
    phone: Phone | None = None
    village_id: int | None = None


class BrokerSellerOut(msgspec.Struct):
    """Only for the broker who entered these details."""

    id: int
    name: str
    phone: str
    state_id: int
    district_id: int
    taluk_id: int
    village_id: int
    place: str
    open_posts: int


class BrokerDecisionOut(msgspec.Struct):
    user_id: int
    broker_rejected: bool


class CreditsOut(msgspec.Struct):
    posts: int
    contacts: int
    payments_on: bool


class StaffLoginIn(msgspec.Struct, forbid_unknown_fields=True):
    email: Annotated[str, msgspec.Meta(max_length=254)]
    password: Annotated[str, msgspec.Meta(min_length=1, max_length=200)]


class StaffOut(msgspec.Struct):
    id: int
    email: str
    name: str
    role: str
    active: bool


class StaffLoginOut(msgspec.Struct):
    tokens: TokensOut
    staff: StaffOut


class StaffCreateIn(msgspec.Struct, forbid_unknown_fields=True):
    email: Annotated[str, msgspec.Meta(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=80)]
    role: Literal["moderator", "super_admin"]
    password: Annotated[str, msgspec.Meta(min_length=12, max_length=200)]


class StaffPatchIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=80)] | None = None
    role: Literal["moderator", "super_admin"] | None = None
    active: bool | None = None
    password: Annotated[str, msgspec.Meta(min_length=12, max_length=200)] | None = None


class AuditLogOut(msgspec.Struct):
    id: int
    staff_id: int | None
    action: str
    target_type: str
    target_id: str
    data: dict[str, object]
    created_at: str


class Page(msgspec.Struct):
    items: list[AuditLogOut]
    next_cursor: int | None
