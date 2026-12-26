from collections.abc import Callable

import httpx
import pytest
from django.db.models import Sum
from django_bolt.testing import TestClient

from accounts.models import AuditLog, User
from billing.models import AppSettings, CreditLedger
from listings.models import Listing
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


def open_contact(client: TestClient, buyer: Session, post: Listing) -> httpx.Response:
    return client.post(
        f"/sellers/{post.seller_id}/unlock", headers=buyer.headers, json={"listing_id": post.pk}
    )


def test_super_admin_sees_and_changes_credits_and_closes_an_opened_contact(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session, admin = login("9876544411"), staff_login("super_admin")
    buyer = User.objects.get(pk=session.user_id)
    post = f.listing(status="live")
    url = f"/admin/users/{buyer.pk}/credits"

    # Opened while contacts are free, then payments go on: the seller stays open and costs nothing.
    assert open_contact(client, session, post).status_code == 200
    AppSettings.objects.update_or_create(id=1, defaults={"payments_on": True})
    page = client.post(url, headers=admin.headers, json={"kind": "contact", "balance": 1}).json()
    assert (page["contacts_left"], page["payments_on"], page["plans"]) == (1, True, [])
    assert page["changes"][0]["reason"] == "adjustment"
    [opened] = page["opened"]
    assert (opened["seller_id"], opened["paid"]) == (post.seller_id, False)

    # Closing it takes the number away; opening it again now costs the one contact.
    closed = client.post(
        f"/admin/unlocks/{opened['unlock_id']}/return", headers=admin.headers, json={"reason": "admin"}
    )
    assert closed.status_code == 204
    again = open_contact(client, session, post).json()
    assert (again["charged"], again["contacts_left"]) == (True, 0)
    now = client.get(url, headers=admin.headers).json()
    assert (now["contacts_left"], now["opened"][0]["paid"]) == (0, True)

    row = next(
        u for u in client.get("/admin/users", headers=admin.headers).json()["items"] if u["id"] == buyer.pk
    )
    assert row["contacts_left"] == 0
    total = CreditLedger.objects.filter(user=buyer, kind="contact").aggregate(n=Sum("delta"))["n"]
    assert total == 0


def test_no_free_contacts_means_no_number(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session, admin = login("9876544412"), staff_login("super_admin")
    AppSettings.objects.update_or_create(id=1, defaults={"payments_on": True})
    client.post(
        f"/admin/users/{session.user_id}/credits",
        headers=admin.headers,
        json={"kind": "contact", "balance": 0},
    )
    refused = open_contact(client, session, f.listing(status="live"))
    assert refused.status_code == 409
    assert "phone" not in refused.text


def test_the_same_number_twice_changes_once_and_is_in_the_audit_log(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session, admin = login("9876544413"), staff_login("super_admin")
    url = f"/admin/users/{session.user_id}/credits"
    for _ in range(2):
        client.post(url, headers=admin.headers, json={"kind": "post", "balance": 7})
    log = AuditLog.objects.get(action="user.set_credit")
    assert log.data["to"] == 7
    assert CreditLedger.objects.filter(user_id=session.user_id, reason="adjustment").count() == 1
    for wrong in (
        {"kind": "post", "balance": -1},
        {"kind": "post", "balance": 1001},
        {"kind": "x", "balance": 1},
    ):
        assert client.post(url, headers=admin.headers, json=wrong).status_code in {400, 422}
    assert client.get("/admin/users/999999/credits", headers=admin.headers).status_code == 404


def test_moderators_cannot_see_or_change_credits(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session, moderator = login("9876544414"), staff_login("moderator")
    url = f"/admin/users/{session.user_id}/credits"
    assert client.get(url, headers=moderator.headers).status_code == 403
    body = {"kind": "contact", "balance": 9}
    assert client.post(url, headers=moderator.headers, json=body).status_code == 403
