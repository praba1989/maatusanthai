"""Brokers: the private seller list, who sees what, and an admin's rejection (PLAN.md, Brokers)."""

import logging
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from django.conf import settings
from django_bolt.testing import TestClient

from accounts.models import AuditLog, BrokerSeller, User
from listings.models import Listing
from locations.models import Village
from notifications.models import Notification
from tests import factories as f
from tests.conftest import Session, allow_new_otp

pytestmark = pytest.mark.django_db

BROKER = "9876500100"
BUYER = "9876500200"
OWNER_PHONE = "+919812300045"
OWNER_NAME = "Kandasamy Gounder"

Login = Callable[[str], Session]


def village_id() -> int:
    village = Village.objects.first()
    assert village is not None
    return village.pk


def make_broker(login: Login, phone: str = BROKER) -> tuple[Session, User]:
    session = login(phone)
    User.objects.filter(pk=session.user_id).update(
        account_type="broker", name="Broker Ravi", alternate_phone="+919876599999"
    )
    return session, User.objects.get(pk=session.user_id)


def add(client: TestClient, broker: Session, **changes: object) -> dict[str, Any]:
    data = {"name": OWNER_NAME, "phone": "98123 00045", "village_id": village_id(), "consent": True}
    response = client.post("/me/sellers", headers=broker.headers, json={**data, **changes})
    return {"status": response.status_code, **response.json()}


def live_for_owner(client: TestClient, login: Login) -> tuple[Session, User, BrokerSeller, Listing]:
    session, broker = make_broker(login)
    person = BrokerSeller.objects.get(pk=add(client, session)["id"])
    return session, broker, person, f.listing(seller=broker, status="live", broker_seller=person)


def test_a_broker_keeps_a_private_list(client: TestClient, seeded: None, login: Login) -> None:
    session, _ = make_broker(login)
    added = add(client, session)
    assert (added["status"], added["phone"], added["open_posts"]) == (201, OWNER_PHONE, 0)
    path = f"/me/sellers/{added['id']}"
    renamed = client.patch(path, headers=session.headers, json={"name": "Kandan"})
    assert renamed.json()["name"] == "Kandan"

    other, _ = make_broker(login, "9876500101")
    assert client.get("/me/sellers", headers=other.headers).json() == []
    assert client.patch(path, headers=other.headers, json={"name": "X"}).status_code == 404
    assert client.delete(path, headers=other.headers).status_code == 404
    assert client.get("/me/sellers").status_code == 401

    assert client.delete(path, headers=session.headers).status_code == 204
    assert client.get("/me/sellers", headers=session.headers).json() == []
    row = BrokerSeller.objects.get(pk=added["id"])
    assert (row.name, row.phone) == ("", "")
    assert add(client, session)["status"] == 201  # the same person can be added again


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"consent": False}, "seller_consent_required"),
        ({"phone": "1234567890"}, "invalid_phone"),
        ({"phone": BROKER}, "seller_phone_is_yours"),
        ({"village_id": 999_999_999}, "invalid_location"),
        ({"name": "   "}, "invalid_name"),
    ],
)
def test_wrong_details_are_refused(
    client: TestClient, seeded: None, login: Login, changes: dict[str, object], code: str
) -> None:
    session, _ = make_broker(login)
    assert add(client, session, **changes)["code"] == code


def test_the_same_number_twice_and_non_brokers_are_refused(
    client: TestClient, seeded: None, login: Login
) -> None:
    session, broker = make_broker(login)
    add(client, session)
    assert add(client, session)["code"] == "seller_exists"
    User.objects.filter(pk=broker.pk).update(account_type="farmer")
    assert add(client, session, phone="9812300046")["code"] == "broker_only"


def test_a_post_is_linked_to_the_person_until_it_is_sent(
    client: TestClient, seeded: None, login: Login
) -> None:
    session, broker = make_broker(login)
    person_id = add(client, session)["id"]
    item = f.listing(seller=broker)
    path = f"/listings/{item.pk}"
    linked = client.patch(path, headers=session.headers, json={"broker_seller_id": person_id})
    assert linked.json()["broker_seller"] == {"id": person_id, "name": OWNER_NAME}
    own = client.patch(path, headers=session.headers, json={"broker_seller_id": 0})
    assert own.json()["broker_seller"] is None

    created = client.post(
        "/listings",
        headers=session.headers,
        json={"animal_type_id": item.animal_type_id, "broker_seller_id": person_id},
    )
    assert created.json()["broker_seller"]["id"] == person_id

    client.patch(path, headers=session.headers, json={"broker_seller_id": person_id})
    sent = client.post(
        f"{path}/submit",
        headers=session.headers,
        json={"declaration_accepted": True, "declaration_version": settings.DECLARATION_VERSION},
    )
    assert sent.json()["status"] == "pending", sent.text  # an admin still has to approve it
    Listing.objects.filter(pk=item.pk).update(status="live")
    late = client.patch(path, headers=session.headers, json={"broker_seller_id": 0})
    assert late.json()["code"] == "seller_not_changeable"


def test_another_brokers_person_or_a_farmer_cannot_be_linked(
    client: TestClient, seeded: None, login: Login
) -> None:
    session, _ = make_broker(login)
    person_id = add(client, session)["id"]
    other, other_broker = make_broker(login, "9876500101")
    item = f.listing(seller=other_broker)
    data = {"broker_seller_id": person_id}
    assert (
        client.patch(f"/listings/{item.pk}", headers=other.headers, json=data).json()["code"]
        == "seller_not_found"
    )
    User.objects.filter(pk=other_broker.pk).update(account_type="farmer")
    assert (
        client.patch(f"/listings/{item.pk}", headers=other.headers, json=data).json()["code"] == "broker_only"
    )


def test_buyers_get_the_brokers_number_and_never_the_owners(
    client: TestClient, seeded: None, login: Login, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    session, broker, _, item = live_for_owner(client, login)
    buyer = login(BUYER)

    def get(path: str) -> httpx.Response:
        return client.get(path, headers=buyer.headers)

    answers = [get("/listings"), get(f"/listings/{item.pk}")]
    contact = client.post(f"/sellers/{broker.pk}/unlock", headers=buyer.headers, json={"listing_id": item.pk})
    assert contact.json()["phone"] == f"+91{BROKER}"
    assert contact.json()["name"] == "Broker Ravi"
    visit = client.post(f"/listings/{item.pk}/enquiries", headers=buyer.headers, json={"kind": "visit"})
    client.post(f"/enquiries/{visit.json()['id']}/accept", headers=session.headers)
    answers += [
        contact,
        visit,
        get(f"/listings/{item.pk}"),
        get("/me/enquiries?role=buyer"),
        get(f"/enquiries/{visit.json()['id']}/location"),
        client.get("/public/animals"),
        client.get(f"/public/animals/{item.pk}"),
    ]
    for answer in answers:
        assert answer.status_code in (200, 201), answer.text
        assert OWNER_NAME not in answer.text
        assert OWNER_PHONE[-10:] not in answer.text
    assert answers[0].json()["items"][0]["by_broker"] is True
    assert answers[1].json()["seller"]["account_type"] == "broker"
    assert client.get("/public/animals").json()["items"][0]["by_broker"] is True
    assert OWNER_PHONE[-10:] not in caplog.text and OWNER_NAME not in caplog.text
    for note in Notification.objects.all():
        assert OWNER_NAME not in note.title + note.body


def test_admins_see_the_owner_and_posts_that_may_be_the_same_animal(
    client: TestClient, seeded: None, login: Login, staff_login: Login
) -> None:
    _, broker, person, item = live_for_owner(client, login)
    f.listing(seller=broker, status="live", broker_seller=person)  # one owner, one broker: normal
    owner = f.user()
    User.objects.filter(pk=owner.pk).update(phone=OWNER_PHONE)
    twice = f.listing(seller=owner, status="live")
    staff = staff_login("moderator")
    body = client.get(f"/admin/listings/{item.pk}", headers=staff.headers).json()
    assert (body["owner"]["name"], body["owner"]["phone_last4"]) == (OWNER_NAME, OWNER_PHONE[-4:])
    assert body["owner"]["phone"] is None and OWNER_PHONE not in str(body)
    boss = staff_login("super_admin")
    full = client.get(f"/admin/listings/{item.pk}", headers=boss.headers).json()
    assert full["owner"]["phone"] == OWNER_PHONE
    assert body["owner"]["maybe_same_animal"] == [twice.pk]
    assert client.get(f"/admin/listings/{twice.pk}", headers=staff.headers).json()["owner"] is None
    found = client.get("/admin/users?account_type=broker", headers=staff.headers).json()["items"]
    assert [u["id"] for u in found] == [broker.pk]


def test_rejecting_a_broker_hides_the_posts_and_can_be_undone(
    client: TestClient, seeded: None, login: Login, staff_login: Login
) -> None:
    session, broker, _, item = live_for_owner(client, login)
    draft = f.listing(seller=broker)
    held = f.listing(seller=broker, status="on_hold")
    waiting = f.listing(seller=broker, status="pending")
    buyer = login(BUYER)
    staff = staff_login("moderator")

    def seen() -> list[int]:
        app = client.get("/listings", headers=buyer.headers).json()["items"]
        web = client.get("/public/animals").json()["items"]
        assert [i["id"] for i in app] == [i["id"] for i in web]
        return [i["id"] for i in app]

    assert seen() == [item.pk]
    path = f"/admin/users/{broker.pk}"
    for _ in range(2):  # twice is fine
        assert client.post(f"{path}/broker-reject", headers=staff.headers).json()["broker_rejected"] is True
    assert seen() == []
    unlock = client.post(f"/sellers/{broker.pk}/unlock", headers=buyer.headers, json={"listing_id": item.pk})
    assert unlock.status_code == 404
    submit = {"declaration_accepted": True, "declaration_version": settings.DECLARATION_VERSION}
    new = {"animal_type_id": item.animal_type_id}
    refused = [
        client.post("/listings", headers=session.headers, json=new),
        client.post(f"/listings/{draft.pk}/submit", headers=session.headers, json=submit),
        client.post(f"/listings/{held.pk}/activate", headers=session.headers),
        client.post(f"/admin/listings/{waiting.pk}/approve", headers=staff.headers),
    ]
    assert {r.json()["code"] for r in refused} == {"broker_rejected"}
    assert add(client, session, phone="9812300046")["code"] == "broker_rejected"
    # Changing the label does not get around it.
    User.objects.filter(pk=broker.pk).update(account_type="farmer")
    again = client.post("/listings", headers=session.headers, json=new)
    assert again.json()["code"] == "broker_rejected"
    assert client.get("/me", headers=session.headers).json()["broker_rejected"] is True

    restored = client.post(f"{path}/broker-restore", headers=staff.headers)
    assert restored.json()["broker_rejected"] is False
    assert seen() == [item.pk]
    assert AuditLog.objects.filter(action__in=["broker.reject", "broker.restore"]).count() == 3


def test_only_a_broker_can_be_rejected(client: TestClient, seeded: None, staff_login: Login) -> None:
    staff = staff_login("moderator")
    answer = client.post(f"/admin/users/{f.user().pk}/broker-reject", headers=staff.headers)
    assert answer.json()["code"] == "not_a_broker"


def test_deleting_the_account_erases_the_people_but_not_the_rejection(
    client: TestClient, seeded: None, login: Login, staff_login: Login
) -> None:
    session, broker, person, _ = live_for_owner(client, login)
    staff = staff_login("moderator")
    client.post(f"/admin/users/{broker.pk}/broker-reject", headers=staff.headers)
    assert client.delete("/me", headers=session.headers).status_code == 204
    person.refresh_from_db()
    assert (person.name, person.phone) == ("", "") and person.removed_at is not None
    allow_new_otp()
    new = login(BROKER)
    assert new.user_id != broker.pk
    assert client.get("/me", headers=new.headers).json()["broker_rejected"] is True


def test_open_posts_keep_the_person_and_the_broker_label(
    client: TestClient, seeded: None, login: Login
) -> None:
    session, _, person, item = live_for_owner(client, login)
    path = f"/me/sellers/{person.pk}"
    assert client.get("/me/sellers", headers=session.headers).json()[0]["open_posts"] == 1
    farmer = {"account_type": "farmer"}
    assert client.delete(path, headers=session.headers).json()["code"] == "seller_has_posts"
    changed = client.patch(path, headers=session.headers, json={"phone": "9812300046"})
    assert changed.json()["code"] == "seller_has_posts"
    assert client.patch("/me", headers=session.headers, json=farmer).json()["code"] == "broker_has_posts"
    client.post(f"/listings/{item.pk}/sold", headers=session.headers)
    assert client.delete(path, headers=session.headers).status_code == 204
    assert client.patch("/me", headers=session.headers, json=farmer).status_code == 200


def test_the_total_is_the_owners_price_plus_the_margin_and_only_the_broker_sees_the_sums(
    client: TestClient, seeded: None, login: Login, staff_login: Login
) -> None:
    session, _, _, item = live_for_owner(client, login)
    path = f"/listings/{item.pk}"
    sums = {"owner_price_paise": 60_123_00, "margin_paise": 4_567_00}
    own = client.patch(path, headers=session.headers, json=sums).json()
    assert (own["price_paise"], own["status"]) == (64_690_00, "live")
    assert (own["owner_price_paise"], own["margin_paise"]) == (60_123_00, 4_567_00)

    buyer = login(BUYER)
    staff = staff_login("super_admin")
    for answer in (
        client.get("/listings", headers=buyer.headers),
        client.get(path, headers=buyer.headers),
        client.get("/public/animals"),
        client.get(f"/public/animals/{item.pk}"),
        client.get(f"/admin/listings/{item.pk}", headers=staff.headers),
    ):
        assert "6469000" in answer.text
        assert "margin" not in answer.text and "owner_price" not in answer.text
        assert "6012300" not in answer.text and "456700" not in answer.text

    more = client.patch(path, headers=session.headers, json={"margin_paise": 5_000_00}).json()
    assert more["price_paise"] == 65_123_00
    plain = client.patch(path, headers=session.headers, json={"price_paise": 70_000_00}).json()
    assert (plain["price_paise"], plain["owner_price_paise"], plain["margin_paise"]) == (
        70_000_00,
        None,
        None,
    )


@pytest.mark.parametrize(
    ("data", "code"),
    [
        ({"margin_paise": 100}, "owner_price_required"),
        ({"owner_price_paise": 100, "margin_paise": 100, "price_paise": 200}, "price_conflict"),
        ({"owner_price_paise": 10_000_000_00, "margin_paise": 1}, "invalid_price"),
    ],
)
def test_wrong_sums_are_refused(
    client: TestClient, seeded: None, login: Login, data: dict[str, int], code: str
) -> None:
    session, broker = make_broker(login)
    item = f.listing(seller=broker)
    answer = client.patch(f"/listings/{item.pk}", headers=session.headers, json=data)
    assert answer.json()["code"] == code


def test_a_live_post_can_be_private_and_public_again(client: TestClient, seeded: None, login: Login) -> None:
    session, broker, _, item = live_for_owner(client, login)
    buyer = login(BUYER)
    path = f"/listings/{item.pk}"

    def visible() -> list[bool]:
        return [
            client.get(path, headers=buyer.headers).status_code == 200,
            client.get(f"/public/animals/{item.pk}").status_code == 200,
            bool(client.get("/listings", headers=buyer.headers).json()["items"]),
            client.post(
                f"/sellers/{broker.pk}/unlock", headers=buyer.headers, json={"listing_id": item.pk}
            ).status_code
            == 200,
        ]

    assert client.patch(path, headers=session.headers, json={"is_private": True}).json()["is_private"] is True
    assert visible() == [False] * 4
    mine = client.get("/me/listings", headers=session.headers).json()
    assert [row["id"] for row in mine] == [item.pk]
    public = client.patch(path, headers=session.headers, json={"is_private": False}).json()
    assert (public["is_private"], public["status"]) == (False, "live")  # already approved
    assert visible() == [True] * 4


def test_a_private_record_needs_no_approval_and_can_be_sold(
    client: TestClient, seeded: None, login: Login
) -> None:
    session, broker = make_broker(login)
    cow = f.listing(seller=broker).animal_type_id
    made = client.post("/listings", headers=session.headers, json={"animal_type_id": cow, "is_private": True})
    assert (made.json()["status"], made.json()["is_private"]) == ("draft", True)
    sold = client.post(f"/listings/{made.json()['id']}/sold", headers=session.headers)
    assert sold.json()["status"] == "sold"
    unfinished = f.listing(seller=broker)
    refused = client.post(f"/listings/{unfinished.pk}/sold", headers=session.headers)
    assert refused.json()["code"] == "invalid_status_change"


def test_sending_a_private_record_makes_it_public(client: TestClient, seeded: None, login: Login) -> None:
    session, broker = make_broker(login)
    item = f.listing(seller=broker, is_private=True)
    sent = client.post(
        f"/listings/{item.pk}/submit",
        headers=session.headers,
        json={"declaration_accepted": True, "declaration_version": settings.DECLARATION_VERSION},
    )
    assert (sent.json()["status"], sent.json()["is_private"]) == ("pending", False)


def test_only_brokers_have_private_posts_and_sums(client: TestClient, seeded: None, login: Login) -> None:
    session, farmer = make_broker(login)
    User.objects.filter(pk=farmer.pk).update(account_type="farmer")
    item = f.listing(seller=farmer)
    for data in ({"is_private": True}, {"owner_price_paise": 100, "margin_paise": 1}):
        answer = client.patch(f"/listings/{item.pk}", headers=session.headers, json=data)
        assert answer.json()["code"] == "broker_only"
