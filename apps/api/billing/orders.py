"""Orders and purchase verification.

Credits are added only after the server asks Google Play about the purchase. A message from the
app alone never adds credits. Each purchase token adds credits at most once.
"""

import hashlib
import hmac
import logging
from datetime import datetime, timedelta

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import IntegrityError, transaction
from django.db.models import Q, QuerySet
from django.utils import timezone

from accounts.models import User
from billing import credits
from billing.models import AppSettings, Audience, LedgerReason, Order, OrderStatus, Product
from billing.providers import Purchase, PurchaseState, Voided, get_provider
from core.errors import ApiError

log = logging.getLogger(__name__)


def account_ref(user: User) -> str:
    """A keyed hash of the user id, sent to Google Play as obfuscatedAccountId (at most 64 characters)."""
    return hmac.new(
        settings.PHONE_HASH_KEY.encode(), f"account:{user.pk}".encode(), hashlib.sha256
    ).hexdigest()[:64]


def available_products(audience: str | None = None) -> QuerySet[Product]:
    now = timezone.now()
    rows = Product.objects.filter(active=True).filter(
        Q(starts_at__isnull=True) | Q(starts_at__lte=now), Q(ends_at__isnull=True) | Q(ends_at__gt=now)
    )
    if not AppSettings.load().charges_posts:
        rows = rows.exclude(audience=Audience.SELLER)  # posting is free, so there is nothing to sell
    return rows.filter(audience=audience) if audience else rows


def create_order(user: User, product_id: int) -> Order:
    if not AppSettings.load().payments_on:
        raise ApiError(409, "payments_off", "Plans are free for now; nothing to buy")
    product = available_products().filter(pk=product_id, is_free=False).first()
    if product is None or not product.play_product_id:
        raise ApiError(404, "not_found", "This plan is not available")
    try:
        provider = get_provider()
    except ImproperlyConfigured as exc:
        # Payments were switched on before the server was connected to Google Play.
        log.error("Google Play is not set up: %s", exc)
        raise ApiError(503, "payments_not_ready", "Buying is not ready yet") from exc
    return Order.objects.create(
        user=user,
        product=product,
        provider=provider.name,
        amount_paise=product.price_paise,
        quantity=product.quantity,
        account_ref=account_ref(user),
    )


def _grant(order: Order, purchase: Purchase) -> None:
    quantity = order.product.quantity * purchase.quantity
    credits.apply(
        order.user,
        credits.Change(
            order.product.credit_kind,
            quantity,
            LedgerReason.PURCHASE,
            ref_type="order",
            ref_id=str(order.pk),
            # By order, not by token: a Google token is longer than this column. One token belongs to one
            # order (orders_provider_ref_uniq), so it still adds credits at most once.
            idempotency_key=f"order_paid:{order.pk}",
        ),
    )
    order.quantity = quantity
    order.status = OrderStatus.PAID
    order.paid_at = timezone.now()
    order.provider_order_id = purchase.order_id
    order.is_test = purchase.is_test


def _apply_purchase(order: Order, purchase: Purchase) -> Order:
    """Moves an order to match Google's answer. Must run in a transaction with the order locked."""
    if purchase.product_id != order.product.play_product_id:
        raise ApiError(400, "purchase_mismatch", "This purchase is for a different plan")
    if not purchase.account_ref or not hmac.compare_digest(purchase.account_ref, order.account_ref):
        raise ApiError(400, "purchase_mismatch", "This purchase belongs to a different account")
    if purchase.profile_ref and purchase.profile_ref != str(order.pk):
        raise ApiError(400, "purchase_mismatch", "This purchase belongs to a different order")
    if not purchase.is_test and not settings.ALLOW_REAL_PURCHASES:
        raise ApiError(400, "real_purchases_off", "Only test purchases are accepted for now")
    if order.status in (OrderStatus.PAID, OrderStatus.REFUNDED):
        return order  # verified before: nothing more to add
    if purchase.state is PurchaseState.PURCHASED:
        _grant(order, purchase)
        token = purchase.token
        product_id = order.product.play_product_id
        transaction.on_commit(lambda: _consume_quietly(order.pk, product_id, token))
    elif purchase.state is PurchaseState.PENDING:
        order.status = OrderStatus.PENDING  # for example cash at a shop: wait for Google
    elif purchase.state is PurchaseState.CANCELLED:
        order.status = OrderStatus.CANCELLED
    else:
        order.status = OrderStatus.FAILED
    order.save()
    return order


def verify(user: User, order_id: int, token: str) -> Order:
    """Called by the app after the Play purchase screen closes. Safe to call many times."""
    provider = get_provider()
    purchase = provider.get_purchase(token)  # outside the transaction: a network call
    with transaction.atomic():
        order = (
            Order.objects.select_for_update(of=("self",))
            .select_related("product", "user")
            .filter(pk=order_id, user=user)
            .first()
        )
        if order is None:
            raise ApiError(404, "not_found", "Order not found")
        if order.provider_ref and order.provider_ref != token:
            raise ApiError(409, "order_has_other_purchase", "This order already has a different purchase")
        if order.provider_ref is None:
            order.provider_ref = token
            try:
                with transaction.atomic():
                    order.save(update_fields=["provider_ref", "updated_at"])
            except IntegrityError as exc:
                raise ApiError(409, "purchase_already_used", "This purchase was already used") from exc
        return _apply_purchase(order, purchase)


def _consume_quietly(order_id: int, product_id: str, token: str) -> None:
    """Consumes right away when possible; the consume job retries anything left."""
    try:
        get_provider().consume(product_id, token)
    except ApiError:
        log.warning("Consuming order %s failed; the job will retry", order_id)
        return
    Order.objects.filter(pk=order_id, consumed_at__isnull=True).update(consumed_at=timezone.now())


def consume_paid() -> int:
    count = 0
    for order in Order.objects.select_related("product").filter(
        status=OrderStatus.PAID, consumed_at__isnull=True, provider_ref__isnull=False
    ):
        if order.provider_ref:
            _consume_quietly(order.pk, order.product.play_product_id, order.provider_ref)
        count += 1
    return count


def recheck(token: str) -> Order | None:
    """For a Play notification: finds the order of a purchase token and checks it again with Google."""
    provider = get_provider()
    purchase = provider.get_purchase(token)
    with transaction.atomic():
        order = (
            Order.objects.select_for_update(of=("self",))
            .select_related("product", "user")
            .filter(provider=provider.name, provider_ref=token)
            .first()
        )
        if order is None and purchase.profile_ref.isdigit():
            # The app closed before it could verify. The profile id we sent is the order id.
            order = (
                Order.objects.select_for_update(of=("self",))
                .select_related("product", "user")
                .filter(pk=int(purchase.profile_ref), provider_ref__isnull=True, status=OrderStatus.CREATED)
                .first()
            )
            if order is not None:
                order.provider_ref = token
        if order is None:
            return None
        try:
            return _apply_purchase(order, purchase)
        except ApiError:
            log.warning("A Play notification did not match order %s", order.pk)
            return None


def refund(voided: Voided) -> Order | None:
    """Records a refund or chargeback. Takes back unused credits; a balance never goes below zero."""
    with transaction.atomic():
        order = (
            Order.objects.select_for_update(of=("self",))
            .select_related("product", "user")
            .filter(provider=get_provider().name, provider_ref=voided.token)
            .first()
        )
        if order is None or order.status == OrderStatus.REFUNDED:
            return order
        if order.status != OrderStatus.PAID:
            order.status = OrderStatus.CANCELLED
            order.save(update_fields=["status", "updated_at"])
            return order
        kind = order.product.credit_kind
        per_unit = order.product.quantity
        to_take = (
            order.quantity if voided.quantity is None else min(order.quantity, voided.quantity * per_unit)
        )
        balance = credits.balance_of(order.user, kind)
        recovered = min(to_take, balance)
        if recovered > 0:
            credits.apply(
                order.user,
                credits.Change(
                    kind,
                    -recovered,
                    LedgerReason.REFUND,
                    ref_type="order",
                    ref_id=str(order.pk),
                    idempotency_key=f"order_refund:{order.pk}",
                ),
            )
        order.status = OrderStatus.REFUNDED
        order.refunded_at = voided.voided_at
        order.refund_recovered = recovered
        order.refund_unrecovered = to_take - recovered
        order.save()
        return order


def check_voided(now: datetime | None = None) -> int:
    """A backup for missed notifications: asks Google for refunds of the last three days."""
    now = now or timezone.now()
    count = 0
    for voided in get_provider().voided_since(now - timedelta(days=3)):
        order = refund(voided)
        count += 1 if order else 0
    return count
