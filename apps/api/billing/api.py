"""Plans, orders, the Google Play webhook, and the admin screens for plans and settings."""

import base64
import binascii
import json
from datetime import UTC, datetime
from typing import Annotated, Literal

import msgspec
from django.db import IntegrityError, transaction
from django_bolt import Request, Router

from accounts.auth import SUPER_ADMIN, USER, current_staff, current_user
from accounts.models import StaffRole
from billing import credits, orders
from billing.models import AppSettings, CreditKind, Order, Product
from billing.providers import Voided, get_provider
from core import audit
from core.dates import in_days
from core.errors import ApiError, JsonValue
from core.requests import client_ip

router = Router(tags=["billing"])
admin_router = Router(prefix="/admin", tags=["admin"])

Name = Annotated[str, msgspec.Meta(min_length=1, max_length=60)]


class ProductOut(msgspec.Struct):
    id: int
    code: str
    audience: str
    name_en: str
    name_ta: str
    price_paise: int
    quantity: int
    is_free: bool
    popular: bool
    play_product_id: str


class PlansOut(msgspec.Struct):
    payments_on: bool
    posts_paid: bool  # false: posting is free, and there are no seller plans
    posts_left: int
    contacts_left: int
    products: list[ProductOut]


class OrderIn(msgspec.Struct, forbid_unknown_fields=True):
    product_id: int


class OrderOut(msgspec.Struct):
    id: int
    product_id: int
    status: str
    quantity: int
    amount_paise: int
    created_at: str
    # For the app's Play purchase call: setObfuscatedAccountId and setObfuscatedProfileId.
    obfuscated_account_id: str
    obfuscated_profile_id: str
    play_product_id: str


class VerifyIn(msgspec.Struct, forbid_unknown_fields=True):
    purchase_token: Annotated[str, msgspec.Meta(min_length=10, max_length=500)]


def _product_out(p: Product) -> ProductOut:
    return ProductOut(
        id=p.pk,
        code=p.code,
        audience=p.audience,
        name_en=p.name_en,
        name_ta=p.name_ta,
        price_paise=p.price_paise,
        quantity=p.quantity,
        is_free=p.is_free,
        popular=p.popular,
        play_product_id=p.play_product_id,
    )


def _order_out(o: Order) -> OrderOut:
    return OrderOut(
        id=o.pk,
        product_id=o.product_id,
        status=o.status,
        quantity=o.quantity,
        amount_paise=o.amount_paise,
        created_at=o.created_at.isoformat(),
        obfuscated_account_id=o.account_ref,
        obfuscated_profile_id=str(o.pk),
        play_product_id=o.product.play_product_id,
    )


@router.get("/products", **USER)
def products(request: Request, audience: Literal["seller", "buyer"] | None = None) -> PlansOut:
    """Plans and the payments setting. The app reads these each time, so changes need no app update."""
    user = current_user(request)
    settings = AppSettings.load()
    return PlansOut(
        payments_on=settings.payments_on,
        posts_paid=settings.charges_posts,
        posts_left=credits.balance_of(user, CreditKind.POST),
        contacts_left=credits.balance_of(user, CreditKind.CONTACT),
        products=[_product_out(p) for p in orders.available_products(audience)],
    )


@router.post("/orders", status_code=201, **USER)
def create_order(request: Request, data: OrderIn) -> OrderOut:
    order = orders.create_order(current_user(request), data.product_id)
    return _order_out(Order.objects.select_related("product").get(pk=order.pk))


@router.post("/orders/{order_id}/verify", **USER)
def verify_order(request: Request, order_id: int, data: VerifyIn) -> OrderOut:
    order = orders.verify(current_user(request), order_id, data.purchase_token)
    return _order_out(order)


@router.get("/me/orders", **USER)
def my_orders(request: Request) -> list[OrderOut]:
    rows = Order.objects.select_related("product").filter(user=current_user(request)).order_by("-id")[:100]
    return [_order_out(o) for o in rows]


@router.post("/webhooks/google-play", status_code=204)
def google_play_webhook(request: Request) -> None:
    """Real-time developer notifications through Pub/Sub push. Safe to receive twice."""
    provider = get_provider()
    if not provider.check_webhook(request.headers.get("authorization")):
        raise ApiError(401, "unauthorized", "Not a Google Pub/Sub message")
    try:
        envelope = json.loads(request.body)
        payload = json.loads(base64.b64decode(envelope["message"]["data"]))
    except (ValueError, KeyError, TypeError, binascii.Error):
        return  # not something we can use; acknowledge so Pub/Sub stops sending it
    if not isinstance(payload, dict):
        return
    from django.conf import settings

    if payload.get("packageName") != settings.GOOGLE_PLAY_PACKAGE_NAME:
        return
    one_time = payload.get("oneTimeProductNotification")
    if isinstance(one_time, dict) and isinstance(one_time.get("purchaseToken"), str):
        try:
            orders.recheck(one_time["purchaseToken"])
        except ApiError as exc:
            if exc.status_code >= 500:
                raise  # Pub/Sub will send it again later
    voided = payload.get("voidedPurchaseNotification")
    if isinstance(voided, dict) and isinstance(voided.get("purchaseToken"), str):
        millis = payload.get("eventTimeMillis")
        when = (
            datetime.fromtimestamp(int(str(millis)) / 1000, tz=UTC)
            if str(millis).isdigit()
            else datetime.now(UTC)
        )
        orders.refund(
            Voided(
                token=voided["purchaseToken"],
                order_id=str(voided.get("orderId", "")),
                voided_at=when,
                quantity=None,
            )
        )


# --- Admin: plans, settings and orders (super admin) --------------------------------------------


class ProductIn(msgspec.Struct, forbid_unknown_fields=True):
    code: Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9_]{2,40}$")]
    audience: Literal["seller", "buyer"]
    name_en: Name
    name_ta: Name
    price_paise: Annotated[int, msgspec.Meta(gt=0, le=10_000_000)]
    quantity: Annotated[int, msgspec.Meta(gt=0, le=1000)]
    play_product_id: Annotated[str, msgspec.Meta(pattern=r"^[a-z0-9][a-z0-9_.]{0,99}$")]
    popular: bool = False
    sort_order: int = 0


class ProductPatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    name_en: Name | None = None
    name_ta: Name | None = None
    price_paise: Annotated[int, msgspec.Meta(ge=0, le=10_000_000)] | None = None
    quantity: Annotated[int, msgspec.Meta(ge=0, le=1000)] | None = None
    popular: bool | None = None
    active: bool | None = None
    sort_order: int | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None


class AdminProductOut(msgspec.Struct):
    product: ProductOut
    active: bool
    starts_at: str | None
    ends_at: str | None
    sold: int


class SettingsOut(msgspec.Struct):
    payments_on: bool
    posts_paid: bool
    videos_on: bool


class SettingsIn(msgspec.Struct, forbid_unknown_fields=True):
    """Only the settings that are sent change."""

    payments_on: bool | None = None
    posts_paid: bool | None = None
    videos_on: bool | None = None


class AdminOrderOut(msgspec.Struct):
    id: int
    user_id: int
    product_code: str
    status: str
    amount_paise: int
    quantity: int
    is_test: bool
    created_at: str
    refund_recovered: int
    refund_unrecovered: int


def _admin_product(p: Product) -> AdminProductOut:
    return AdminProductOut(
        product=_product_out(p),
        active=p.active,
        starts_at=p.starts_at.isoformat() if p.starts_at else None,
        ends_at=p.ends_at.isoformat() if p.ends_at else None,
        sold=p.orders.filter(status__in=["paid", "refunded"]).count(),
    )


@admin_router.get("/products", **SUPER_ADMIN)
def admin_products(request: Request) -> list[AdminProductOut]:
    current_staff(request, StaffRole.SUPER_ADMIN)
    return [_admin_product(p) for p in Product.objects.all()]


@admin_router.post("/products", status_code=201, **SUPER_ADMIN)
def create_product(request: Request, data: ProductIn) -> AdminProductOut:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    try:
        with transaction.atomic():
            product = Product.objects.create(**msgspec.structs.asdict(data))
    except IntegrityError as exc:
        raise ApiError(409, "code_taken", "This plan code is already used") from exc
    audit.record(staff, "product.create", target_type="product", target_id=product.pk, ip=client_ip(request))
    return _admin_product(product)


@admin_router.patch("/products/{product_id}", **SUPER_ADMIN)
def update_product(request: Request, product_id: int, data: ProductPatch) -> AdminProductOut:
    """Changes apply to new orders only. Users keep what they were already given."""
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    product = Product.objects.filter(pk=product_id).first()
    if product is None:
        raise ApiError(404, "not_found", "Plan not found")
    changed: dict[str, JsonValue] = {}
    for name in ProductPatch.__struct_fields__:
        value = getattr(data, name)
        if value is not None:
            setattr(product, name, value)
            changed[name] = value.isoformat() if isinstance(value, datetime) else value
    if product.is_free and product.price_paise != 0:
        raise ApiError(400, "free_plan_price", "The Free plan always costs ₹0")
    if not product.is_free and (product.price_paise == 0 or product.quantity == 0):
        raise ApiError(400, "invalid_plan", "A paid plan needs a price and a quantity")
    if product.starts_at and product.ends_at and product.ends_at <= product.starts_at:
        raise ApiError(400, "invalid_dates", "The end date must be after the start date")
    product.save()
    audit.record(
        staff,
        "product.update",
        target_type="product",
        target_id=product.pk,
        data=changed,
        ip=client_ip(request),
    )
    return _admin_product(product)


@admin_router.delete("/products/{product_id}", status_code=204, **SUPER_ADMIN)
def delete_product(request: Request, product_id: int) -> None:
    """Only a plan that was never ordered can be deleted. Turn sold plans off instead."""
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    product = Product.objects.filter(pk=product_id).first()
    if product is None:
        raise ApiError(404, "not_found", "Plan not found")
    if product.is_free or product.orders.exists():
        raise ApiError(409, "plan_in_use", "This plan has orders. Turn it off instead.")
    product.delete()
    audit.record(staff, "product.delete", target_type="product", target_id=product_id, ip=client_ip(request))


@admin_router.get("/settings", **SUPER_ADMIN)
def get_settings(request: Request) -> SettingsOut:
    current_staff(request, StaffRole.SUPER_ADMIN)
    row = AppSettings.load()
    return SettingsOut(payments_on=row.payments_on, posts_paid=row.posts_paid, videos_on=row.videos_on)


@admin_router.patch("/settings", **SUPER_ADMIN)
def update_settings(request: Request, data: SettingsIn) -> SettingsOut:
    staff = current_staff(request, StaffRole.SUPER_ADMIN)
    row = AppSettings.load()
    changes: dict[str, JsonValue] = {}
    if data.payments_on is not None:
        changes["payments_on"] = row.payments_on = data.payments_on
    if data.posts_paid is not None:
        changes["posts_paid"] = row.posts_paid = data.posts_paid
    if data.videos_on is not None:
        changes["videos_on"] = row.videos_on = data.videos_on
    if not changes:
        raise ApiError(400, "nothing_to_change", "Send at least one setting")
    row.save(update_fields=[*changes, "updated_at"])
    audit.record(
        staff,
        "settings.update",
        target_type="app_settings",
        target_id=1,
        data=changes,
        ip=client_ip(request),
    )
    return SettingsOut(payments_on=row.payments_on, posts_paid=row.posts_paid, videos_on=row.videos_on)


@admin_router.get("/orders", **SUPER_ADMIN)
def admin_orders(
    request: Request,
    status: str | None = None,
    start: str | None = None,
    end: str | None = None,
    cursor: int | None = None,
) -> list[AdminOrderOut]:
    current_staff(request, StaffRole.SUPER_ADMIN)
    rows = Order.objects.select_related("product").order_by("-id")
    rows = rows.filter(in_days("created_at", start, end))
    if status:
        rows = rows.filter(status=status)
    if cursor:
        rows = rows.filter(id__lt=cursor)
    return [
        AdminOrderOut(
            id=o.pk,
            user_id=o.user_id,
            product_code=o.product.code,
            status=o.status,
            amount_paise=o.amount_paise,
            quantity=o.quantity,
            is_test=o.is_test,
            created_at=o.created_at.isoformat(),
            refund_recovered=o.refund_recovered,
            refund_unrecovered=o.refund_unrecovered,
        )
        for o in rows[:100]
    ]
