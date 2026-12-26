import base64
import json
import random
import threading
from collections.abc import Callable, Iterator
from datetime import UTC, datetime

import pytest
from django.conf import LazySettings
from django.db import connection
from django_bolt.testing import TestClient

from accounts.models import User
from billing import credits, orders
from billing.ledger_check import mismatches
from billing.models import Order, Product
from billing.providers import FakePaymentProvider, Purchase, PurchaseState, Voided, set_provider
from core.errors import ApiError
from listings import service as listing_service
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


@pytest.fixture
def play() -> Iterator[FakePaymentProvider]:
    fake = FakePaymentProvider()
    set_provider(fake)
    yield fake
    set_provider(None)


def basic_seller() -> Product:
    return Product.objects.get(code="basic_seller")


def purchase_for(
    order: Order, token: str, state: PurchaseState = PurchaseState.PURCHASED, **overrides: object
) -> Purchase:
    values: dict[str, object] = {
        "token": token,
        "state": state,
        "product_id": order.product.play_product_id,
        "quantity": 1,
        "order_id": f"GPA.{token}",
        "account_ref": order.account_ref,
        "profile_ref": str(order.pk),
        "is_test": True,
    }
    values.update(overrides)
    return Purchase(**values)  # type: ignore[arg-type]


def new_order(user: User | None = None, product: Product | None = None) -> Order:
    f.payments(True)
    return orders.create_order(user or f.user(), (product or basic_seller()).pk)


def test_test_purchase_adds_the_balance_once_even_if_verified_twice(
    client: TestClient, seeded: None, play: FakePaymentProvider, login: Callable[[str], Session]
) -> None:
    f.payments(True)
    session = login("9876533331")
    created = client.post("/orders", headers=session.headers, json={"product_id": basic_seller().pk})
    assert created.status_code == 201
    body = created.json()
    assert body["play_product_id"] == "basic_seller" and body["obfuscated_profile_id"] == str(body["id"])
    order = Order.objects.select_related("product").get(pk=body["id"])
    play.add(purchase_for(order, "token-aaaaaaaaaaaa"))
    for _ in range(2):
        r = client.post(
            f"/orders/{order.pk}/verify",
            headers=session.headers,
            json={"purchase_token": "token-aaaaaaaaaaaa"},
        )
        assert r.status_code == 200 and r.json()["status"] == "paid"
    user = User.objects.get(pk=session.user_id)
    assert credits.balance_of(user, "post") == 1
    # Consumed after the transaction commits, or by the consume job if that failed.
    assert orders.consume_paid() == 1
    assert orders.consume_paid() == 0
    assert play.consumed == ["token-aaaaaaaaaaaa"]
    assert mismatches() == []


@pytest.mark.parametrize("length", [190, 500])
def test_a_purchase_token_as_long_as_the_ones_from_google(
    client: TestClient, seeded: None, login: Callable[[str], Session], play: FakePaymentProvider, length: int
) -> None:
    session = login("9000000003")
    order = new_order(User.objects.get(pk=session.user_id))
    token = "a" * length
    play.add(purchase_for(order, token, order_id="GPA.1234-5678-9012-34567"))
    r = client.post(f"/orders/{order.pk}/verify", json={"purchase_token": token}, headers=session.headers)
    assert r.status_code == 200, r.text
    assert credits.balance_of(order.user, "post") == 1
    refunded = orders.refund(Voided(token, "GPA.1234-5678-9012-34567", datetime.now(UTC), None))
    assert refunded is not None and refunded.status == "refunded"
    assert credits.balance_of(order.user, "post") == 0


@pytest.mark.django_db(transaction=True)
def test_two_verifications_at_the_same_moment_add_once(seeded: None, play: FakePaymentProvider) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-bbbbbbbbbbbb"))
    start = threading.Barrier(3)
    errors: list[Exception] = []

    def tap() -> None:
        start.wait()
        try:
            orders.verify(order.user, order.pk, "token-bbbbbbbbbbbb")
        except Exception as exc:
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=tap) for _ in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    assert credits.balance_of(order.user, "post") == 1


@pytest.mark.parametrize("state", [PurchaseState.PENDING, PurchaseState.CANCELLED, PurchaseState.UNKNOWN])
def test_pending_cancelled_or_failed_purchase_adds_nothing(
    seeded: None, play: FakePaymentProvider, state: PurchaseState
) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-cccccccccccc", state))
    result = orders.verify(order.user, order.pk, "token-cccccccccccc")
    assert result.status in ("pending", "cancelled", "failed")
    assert credits.balance_of(order.user, "post") == 0
    assert play.consumed == []


def test_pending_purchase_completes_later_through_the_webhook(
    client: TestClient, seeded: None, play: FakePaymentProvider
) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-dddddddddddd", PurchaseState.PENDING))
    orders.verify(order.user, order.pk, "token-dddddddddddd")
    play.add(purchase_for(order, "token-dddddddddddd", PurchaseState.PURCHASED))
    for _ in range(2):  # Pub/Sub may deliver twice
        response = client.post(
            "/webhooks/google-play",
            json=_rtdn(
                {
                    "oneTimeProductNotification": {
                        "version": "1.0",
                        "notificationType": 1,
                        "purchaseToken": "token-dddddddddddd",
                        "sku": "basic_seller",
                    }
                }
            ),
            headers={"Authorization": "Bearer test-webhook"},
        )
        assert response.status_code == 204
    assert credits.balance_of(order.user, "post") == 1


def test_webhook_finds_the_order_when_the_app_closed_before_verifying(
    client: TestClient, seeded: None, play: FakePaymentProvider
) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-eeeeeeeeeeee"))
    client.post(
        "/webhooks/google-play",
        json=_rtdn(
            {
                "oneTimeProductNotification": {
                    "notificationType": 1,
                    "purchaseToken": "token-eeeeeeeeeeee",
                    "sku": "basic_seller",
                }
            }
        ),
        headers={"Authorization": "Bearer test-webhook"},
    )
    assert credits.balance_of(order.user, "post") == 1


def test_webhook_without_google_signature_is_refused(
    client: TestClient, seeded: None, play: FakePaymentProvider
) -> None:
    response = client.post("/webhooks/google-play", json=_rtdn({}), headers={"Authorization": "Bearer wrong"})
    assert response.status_code == 401


def test_purchase_from_another_account_or_plan_is_refused(seeded: None, play: FakePaymentProvider) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-ffffffffffff", account_ref="someone-else"))
    with pytest.raises(ApiError) as caught:
        orders.verify(order.user, order.pk, "token-ffffffffffff")
    assert caught.value.code == "purchase_mismatch"
    other = new_order()
    play.add(purchase_for(other, "token-gggggggggggg", product_id="gold_seller"))
    with pytest.raises(ApiError):
        orders.verify(other.user, other.pk, "token-gggggggggggg")
    assert credits.balance_of(order.user, "post") == 0 and credits.balance_of(other.user, "post") == 0


def test_one_purchase_token_cannot_pay_for_two_orders(seeded: None, play: FakePaymentProvider) -> None:
    user = f.user()
    first, second = new_order(user), new_order(user)
    play.add(purchase_for(first, "token-hhhhhhhhhhhh"))
    orders.verify(user, first.pk, "token-hhhhhhhhhhhh")
    with pytest.raises(ApiError) as caught:
        orders.verify(user, second.pk, "token-hhhhhhhhhhhh")
    assert caught.value.code in ("purchase_already_used", "purchase_mismatch")
    assert credits.balance_of(user, "post") == 1


def test_real_purchases_are_refused_during_phase_7(seeded: None, play: FakePaymentProvider) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-iiiiiiiiiiii", is_test=False))
    with pytest.raises(ApiError) as caught:
        orders.verify(order.user, order.pk, "token-iiiiiiiiiiii")
    assert caught.value.code == "real_purchases_off"


def test_no_orders_until_the_server_is_connected_to_google(
    client: TestClient, seeded: None, login: Callable[[str], Session], settings: LazySettings
) -> None:
    session = login("9876555522")
    f.payments(True)
    settings.PAYMENT_PROVIDER = "fake"
    settings.ENVIRONMENT = "production"
    set_provider(None)
    product = basic_seller()
    answer = client.post("/orders", headers=session.headers, json={"product_id": product.pk})
    assert answer.status_code == 503
    assert answer.json()["code"] == "payments_not_ready"
    assert not Order.objects.exists()


def test_no_orders_while_payments_are_off(seeded: None, play: FakePaymentProvider) -> None:
    with pytest.raises(ApiError) as caught:
        orders.create_order(f.user(), basic_seller().pk)
    assert caught.value.code == "payments_off"


def test_refund_takes_back_unused_credits(seeded: None, play: FakePaymentProvider) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-jjjjjjjjjjjj"))
    orders.verify(order.user, order.pk, "token-jjjjjjjjjjjj")
    voided = Voided(token="token-jjjjjjjjjjjj", order_id="x", voided_at=datetime.now(UTC), quantity=None)
    orders.refund(voided)
    orders.refund(voided)  # twice is fine
    order.refresh_from_db()
    assert order.status == "refunded" and order.refund_recovered == 1 and order.refund_unrecovered == 0
    assert credits.balance_of(order.user, "post") == 0
    assert mismatches() == []


def test_refund_after_the_credit_was_used_never_goes_negative(
    seeded: None, play: FakePaymentProvider
) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-kkkkkkkkkkkk"))
    orders.verify(order.user, order.pk, "token-kkkkkkkkkkkk")
    item = f.listing(seller=order.user, status="pending")
    listing_service.approve(f.staff(), item.pk)  # uses the post
    assert credits.balance_of(order.user, "post") == 0
    play.voided.append(
        Voided(token="token-kkkkkkkkkkkk", order_id="x", voided_at=datetime.now(UTC), quantity=None)
    )
    assert orders.check_voided() == 1
    order.refresh_from_db()
    assert order.status == "refunded" and order.refund_recovered == 0 and order.refund_unrecovered == 1
    assert credits.balance_of(order.user, "post") == 0
    assert mismatches() == []


def test_plan_and_setting_changes_show_without_an_app_update(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session = login("9876533332")
    admin = staff_login("super_admin")
    f.payments(False)
    before = client.get("/products?audience=seller", headers=session.headers).json()
    assert before["payments_on"] is False
    assert before["products"] == []  # posting is free now
    plans = client.get("/admin/products", headers=admin.headers).json()
    basic, gold = (
        next(p["product"] for p in plans if p["product"]["code"] == code)
        for code in ("basic_seller", "gold_seller")
    )
    client.patch(f"/admin/products/{basic['id']}", headers=admin.headers, json={"price_paise": 12900})
    client.patch("/admin/settings", headers=admin.headers, json={"payments_on": True})
    client.patch(f"/admin/products/{gold['id']}", headers=admin.headers, json={"active": False})
    after = client.get("/products?audience=seller", headers=session.headers).json()
    assert after["payments_on"] is True
    assert next(p for p in after["products"] if p["code"] == "basic_seller")["price_paise"] == 12900
    assert "gold_seller" not in {p["code"] for p in after["products"]}


def test_posting_is_free_while_contacts_are_paid(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session = login("9876533377")
    admin = staff_login("super_admin")
    client.patch("/admin/settings", headers=admin.headers, json={"payments_on": True})
    plans = client.get("/products", headers=session.headers).json()
    assert (plans["payments_on"], plans["posts_paid"]) == (True, False)
    assert {p["audience"] for p in plans["products"]} == {"buyer"}
    refused = client.post("/orders", headers=session.headers, json={"product_id": basic_seller().pk})
    assert refused.status_code == 404

    seller = User.objects.get(pk=session.user_id)
    before = credits.balance_of(seller, "post")
    item = f.listing(seller=seller, status="pending")
    listing_service.approve(f.staff(), item.pk)
    waiting = f.listing(seller=f.user(), status="awaiting_plan")  # from a time when posts were paid
    listing_service.activate(waiting.seller, waiting.pk)
    for post in (item, waiting):
        post.refresh_from_db()
        assert post.status == "live"
    assert credits.balance_of(seller, "post") == before

    client.patch("/admin/settings", headers=admin.headers, json={"posts_paid": True})
    plans = client.get("/products", headers=session.headers).json()
    assert plans["posts_paid"] is True
    assert {p["audience"] for p in plans["products"]} == {"buyer", "seller"}


def test_free_plan_quantities_change_for_new_users_only(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    from accounts.profile import grant_free_once

    early = login("9876533333")
    grant_free_once(User.objects.get(pk=early.user_id))
    admin = staff_login("super_admin")
    free = Product.objects.get(code="free_seller")
    response = client.patch(f"/admin/products/{free.pk}", headers=admin.headers, json={"quantity": 1})
    assert response.status_code == 200
    assert (
        client.patch(
            f"/admin/products/{free.pk}", headers=admin.headers, json={"price_paise": 100}
        ).status_code
        == 400
    )
    late = login("9876533334")
    grant_free_once(User.objects.get(pk=late.user_id))
    assert credits.balance_of(User.objects.get(pk=early.user_id), "post") == 3
    assert credits.balance_of(User.objects.get(pk=late.user_id), "post") == 1


def test_sold_plan_cannot_be_deleted_and_moderators_cannot_change_plans(
    client: TestClient, seeded: None, play: FakePaymentProvider, staff_login: Callable[[str], Session]
) -> None:
    order = new_order()
    play.add(purchase_for(order, "token-llllllllllll"))
    orders.verify(order.user, order.pk, "token-llllllllllll")
    admin, moderator = staff_login("super_admin"), staff_login("moderator")
    assert (
        client.delete(f"/admin/products/{order.product_id}", headers=admin.headers).json()["code"]
        == "plan_in_use"
    )
    assert (
        client.patch("/admin/settings", headers=moderator.headers, json={"payments_on": True}).status_code
        == 403
    )
    assert client.get("/admin/products", headers=moderator.headers).status_code == 403


def test_ledger_sum_equals_balance_for_every_user_after_random_activity(
    seeded: None, play: FakePaymentProvider
) -> None:
    rng = random.Random(7)  # noqa: S311 (test data, not security)
    users = [f.user() for _ in range(5)]
    f.payments(True)
    for step in range(60):
        user = rng.choice(users)
        action = rng.choice(["buy", "post", "adjust", "refund"])
        try:
            if action == "buy":
                order = orders.create_order(user, basic_seller().pk)
                play.add(purchase_for(order, f"token-random-{step:04d}"))
                orders.verify(user, order.pk, f"token-random-{step:04d}")
            elif action == "post":
                listing_service.approve(f.staff(), f.listing(seller=user, status="pending").pk)
            elif action == "adjust":
                credits.apply(user, credits.Change("contact", rng.choice([1, 2, -1]), "adjustment"))
            else:
                paid = Order.objects.filter(user=user, status="paid").first()
                if paid and paid.provider_ref:
                    orders.refund(
                        Voided(
                            token=paid.provider_ref, order_id="", voided_at=datetime.now(UTC), quantity=None
                        )
                    )
        except ApiError:
            pass  # not enough balance: refused, nothing changed
    assert mismatches() == []


def _rtdn(notification: dict[str, object]) -> dict[str, object]:
    payload = {
        "version": "1.0",
        "packageName": "com.maatusanthai.app",
        "eventTimeMillis": "1766400000000",
        **notification,
    }
    data = base64.b64encode(json.dumps(payload).encode()).decode()
    return {"message": {"data": data, "messageId": "1"}, "subscription": "projects/x/subscriptions/y"}
