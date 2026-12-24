"""App login and profile routes."""

from django.db import transaction
from django_bolt import Request, Router
from django_bolt.auth import AllowAny
from django_bolt.middleware import rate_limit

from accounts import brokers, otp_service, pin_service, profile, tokens
from accounts.auth import USER, current_user
from accounts.models import User
from accounts.schemas import (
    CreditsOut,
    LoginOut,
    MeOut,
    MePatchIn,
    OtpRequestIn,
    OtpRequestOut,
    OtpVerifyIn,
    PinIn,
    PinLoginIn,
    PlaceRef,
    RefreshIn,
    TokensOut,
)
from billing import credits
from billing.models import AppSettings, CreditKind
from core.ratelimits import burst, rps
from core.requests import client_ip
from core.security import last_four

router = Router(tags=["app"])


def _place(place: object) -> PlaceRef | None:
    if place is None:
        return None
    return PlaceRef(id=place.pk, name_en=place.name_en, name_ta=place.name_ta)  # type: ignore[attr-defined]


def me_out(user: User) -> MeOut:
    return MeOut(
        id=user.pk,
        phone_last4=last_four(user.phone),
        alternate_phone_last4=last_four(user.alternate_phone),
        name=user.name,
        language=user.language,
        account_type=user.account_type,
        state=_place(user.state),
        district=_place(user.district),
        taluk=_place(user.taluk),
        village=_place(user.village),
        profile_complete=user.profile_completed_at is not None,
        has_pin=bool(user.pin_hash),
        broker_rejected=user.broker_rejected_at is not None,
    )


def _tokens_out(pair: tokens.TokenPair) -> TokensOut:
    return TokensOut(
        access_token=pair.access_token, refresh_token=pair.refresh_token, expires_in=pair.expires_in
    )


def _load(user_id: int) -> User:
    return User.objects.select_related("state", "district", "taluk", "village").get(pk=user_id)


@router.post("/auth/otp/request", guards=[AllowAny()])
@rate_limit(rps=rps(1), burst=burst(5))
def request_otp(request: Request, data: OtpRequestIn) -> OtpRequestOut:
    ip = client_ip(request)
    if not data.forgot_pin and pin_service.uses_pin(data.phone, ip):
        return OtpRequestOut(login_with="pin", resend_after_seconds=0)
    seconds = otp_service.request_otp(data.phone, ip, data.language)
    return OtpRequestOut(login_with="code", resend_after_seconds=seconds)


@router.post("/auth/otp/verify", guards=[AllowAny()])
@rate_limit(rps=rps(2), burst=burst(10))
def verify_otp(data: OtpVerifyIn) -> LoginOut:
    user, created = otp_service.verify_otp(data.phone, data.code)
    pin_service.clear_pin(user)
    pair = tokens.issue(user)
    return LoginOut(tokens=_tokens_out(pair), user=me_out(_load(user.pk)), new_account=created)


@router.post("/auth/pin/login", guards=[AllowAny()])
@rate_limit(rps=rps(2), burst=burst(10))
def pin_login(request: Request, data: PinLoginIn) -> LoginOut:
    user = pin_service.login(data.phone, data.pin, client_ip(request))
    pair = tokens.issue(user)
    return LoginOut(tokens=_tokens_out(pair), user=me_out(_load(user.pk)), new_account=False)


@router.post("/auth/refresh", guards=[AllowAny()])
@rate_limit(rps=rps(2), burst=burst(10))
def refresh(data: RefreshIn) -> TokensOut:
    _, pair = tokens.rotate(data.refresh_token, tokens.USER_AUDIENCE)
    return _tokens_out(pair)


@router.post("/auth/logout", guards=[AllowAny()], status_code=204)
def logout(data: RefreshIn) -> None:
    tokens.revoke(data.refresh_token)


@router.get("/me", **USER)
def get_me(request: Request) -> MeOut:
    return me_out(_load(current_user(request).pk))


@router.patch("/me", **USER)
def patch_me(request: Request, data: MePatchIn) -> MeOut:
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=current_user(request).pk)
        if data.name is not None:
            user.name = data.name.strip()
        if data.language is not None:
            user.language = data.language
        if data.account_type is not None:
            brokers.check_type_change(user, data.account_type)
            user.account_type = data.account_type
        if data.location is not None:
            loc = data.location
            profile.set_location(user, loc.state_id, loc.district_id, loc.taluk_id, loc.village_id)
        if data.alternate_phone is not None:
            profile.set_alternate_phone(user, data.alternate_phone)
        user.save()
        profile.complete_if_ready(user)
    return me_out(_load(user.pk))


@router.post("/me/pin", **USER)
def set_pin(request: Request, data: PinIn) -> MeOut:
    user_id = current_user(request).pk
    pin_service.set_pin(user_id, data.pin)
    return me_out(_load(user_id))


@router.delete("/me", status_code=204, **USER)
def delete_me(request: Request) -> None:
    profile.delete_account(current_user(request))


@router.get("/me/credits", **USER)
def get_credits(request: Request) -> CreditsOut:
    user = current_user(request)
    return CreditsOut(
        posts=credits.balance_of(user, CreditKind.POST),
        contacts=credits.balance_of(user, CreditKind.CONTACT),
        payments_on=AppSettings.load().payments_on,
    )
