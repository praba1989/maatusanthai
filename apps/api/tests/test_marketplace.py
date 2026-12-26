import threading
from collections.abc import Callable
from decimal import Decimal

import pytest
from django.db import connection
from django_bolt.testing import TestClient

from accounts.models import User
from billing import credits
from billing.models import CreditLedger, LedgerReason
from catalog.models import AnimalType
from core.errors import ApiError
from listings import service as listing_service
from listings.models import Listing
from locations.models import Taluk, Village
from marketplace import search, service
from marketplace.models import ContactUnlock, Enquiry
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db

# Erode town and places at known distances from it.
ERODE = (11.3410, 77.7172)
EXACT_LAT, EXACT_LNG = Decimal("11.345678"), Decimal("77.712345")


def seller_with_numbers(phone: str = "+919812345678", alternate: str = "+919898989898") -> User:
    seller = f.user()
    seller.phone = phone
    seller.alternate_phone = alternate
    seller.save()
    return seller


def live(seller: User | None = None, **fields: object) -> Listing:
    fields.setdefault("latitude", EXACT_LAT)
    fields.setdefault("longitude", EXACT_LNG)
    return f.listing(seller=seller, status="live", **fields)


def me(session: Session) -> User:
    return User.objects.get(pk=session.user_id)


# --- Search ---------------------------------------------------------------------------------------


def test_only_live_posts_appear_in_search(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    visible = live()
    for status in ("draft", "pending", "awaiting_plan", "on_hold", "sold", "removed", "closed"):
        f.listing(status=status)
    session = login("9876500001")
    body = client.get("/listings", headers=session.headers).json()
    assert [i["id"] for i in body["items"]] == [visible.pk]
    for status in ("on_hold", "sold", "removed"):
        other = f.listing(status=status)
        assert client.get(f"/listings/{other.pk}", headers=session.headers).status_code == 404


def test_post_disappears_from_search_when_sold_or_on_hold(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    item = live()
    session = login("9876500002")
    assert len(client.get("/listings", headers=session.headers).json()["items"]) == 1
    listing_service.mark_sold(item.seller, item.pk)
    assert client.get("/listings", headers=session.headers).json()["items"] == []


def test_filter_by_each_location_level(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    villages = list(Village.objects.select_related("taluk__district").order_by("id"))
    first, other_taluk = villages[0], next(v for v in villages if v.taluk_id != villages[0].taluk_id)
    other_district = next(v for v in villages if v.taluk.district_id != first.taluk.district_id)

    def at(v: Village) -> Listing:
        return live(village=v, taluk=v.taluk, district=v.taluk.district, state=v.taluk.district.state)

    a, b, c = at(first), at(other_taluk), at(other_district)
    session = login("9876500003")

    def ids(query: str) -> set[int]:
        return {i["id"] for i in client.get(f"/listings?{query}", headers=session.headers).json()["items"]}

    assert ids(f"taluk_id={first.taluk_id}") == {a.pk} | (
        {b.pk} if other_taluk.taluk_id == first.taluk_id else set()
    )
    assert ids(f"district_id={first.taluk.district_id}") == {
        x.pk for x in (a, b, c) if x.district_id == first.taluk.district_id
    }
    assert ids(f"state_id={first.taluk.district.state_id}") == {a.pk, b.pk, c.pk}


def test_filter_by_distance(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    near = live(latitude=Decimal("11.40"), longitude=Decimal("77.72"))  # about 7 km
    middle = live(latitude=Decimal("11.50"), longitude=Decimal("77.72"))  # about 18 km
    far = live(latitude=Decimal("11.00"), longitude=Decimal("77.00"))  # about 87 km
    session = login("9876500004")

    def found(radius: int) -> list[int]:
        q = f"latitude={ERODE[0]}&longitude={ERODE[1]}&radius_km={radius}"
        return [i["id"] for i in client.get(f"/listings?{q}", headers=session.headers).json()["items"]]

    assert found(10) == [near.pk]
    assert found(25) == [near.pk, middle.pk]  # nearest first
    assert found(100) == [near.pk, middle.pk, far.pk]
    item = client.get(
        f"/listings?latitude={ERODE[0]}&longitude={ERODE[1]}&radius_km=10", headers=session.headers
    )
    assert item.json()["items"][0]["distance_km"] == 8  # to the middle of the 2 km area, not to the pin


def test_place_and_distance_together_are_refused(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876500005")
    response = client.get(
        "/listings?district_id=1&latitude=11&longitude=77&radius_km=10", headers=session.headers
    )
    assert response.status_code == 400
    assert response.json()["code"] == "filter_conflict"
    bad_radius = client.get("/listings?latitude=11&longitude=77&radius_km=30", headers=session.headers)
    assert bad_radius.json()["code"] == "invalid_distance"


def test_type_price_filters_and_paging(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    goat = AnimalType.objects.get(code="goat")
    cheap_goats = [live(animal_type=goat, price_paise=8_000_00) for _ in range(25)]
    live(price_paise=90_000_00)
    session = login("9876500006")
    first = client.get(
        f"/listings?animal_type_id={goat.pk}&max_price_paise=10000000", headers=session.headers
    ).json()
    assert len(first["items"]) == 20 and first["next_cursor"]
    second = client.get(
        f"/listings?animal_type_id={goat.pk}&max_price_paise=10000000&cursor={first['next_cursor']}",
        headers=session.headers,
    ).json()
    seen = [i["id"] for i in first["items"] + second["items"]]
    assert sorted(seen) == sorted(x.pk for x in cheap_goats)
    assert second["next_cursor"] is None


# --- Privacy --------------------------------------------------------------------------------------


def _secrets(seller: User) -> list[str]:
    assert seller.phone and seller.alternate_phone
    return [
        seller.phone,
        seller.phone[-10:],
        seller.alternate_phone[-10:],
        str(EXACT_LAT),
        str(EXACT_LNG),
        "11.3456",
        "77.7123",
    ]


def test_no_response_has_a_phone_number_or_exact_pin_before_it_is_allowed(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller = seller_with_numbers()
    item = live(seller=seller)
    buyer = login("9876500007")
    h = buyer.headers
    responses = [
        client.get("/listings", headers=h),
        client.get(f"/listings?latitude={ERODE[0]}&longitude={ERODE[1]}&radius_km=10", headers=h),
        client.get(f"/listings/{item.pk}", headers=h),
        client.post(f"/listings/{item.pk}/favourite", headers=h),
        client.get("/me/favourites", headers=h),
        client.post(f"/listings/{item.pk}/report", headers=h, json={"reason": "fake"}),
        client.post(
            f"/listings/{item.pk}/enquiries", headers=h, json={"kind": "call"}
        ),  # refused: not unlocked
        client.post(f"/listings/{item.pk}/enquiries", headers=h, json={"kind": "visit"}),
        client.get("/me/enquiries?role=buyer", headers=h),
    ]
    enquiry_id = responses[7].json()["id"]
    responses.append(client.get(f"/enquiries/{enquiry_id}/location", headers=h))  # refused: not accepted
    for response in responses:
        assert response.status_code < 500, response.text
        for secret in _secrets(seller):
            assert secret not in response.text, (response.status_code, response.text)

    card = responses[0].json()["items"][0]
    assert card["approx_point"] != {"latitude": float(EXACT_LAT), "longitude": float(EXACT_LNG)}
    assert abs(card["approx_point"]["latitude"] - float(EXACT_LAT)) < 0.02
    assert responses[6].json()["code"] == "unlock_required"
    assert responses[9].json()["code"] == "visit_not_accepted"


def test_village_and_seller_name_are_shown_only_after_unlocking(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller = seller_with_numbers()
    seller.name = "Hidden Seller"
    seller.save()
    item = live(seller=seller)
    assert item.village and item.taluk
    buyer = login("9876500061")
    h = buyer.headers
    client.post(f"/listings/{item.pk}/favourite", headers=h)
    visit = client.post(f"/listings/{item.pk}/enquiries", headers=h, json={"kind": "visit"})
    assert visit.status_code == 201  # payments are off, so no contact is needed
    paths = ["/listings", f"/listings/{item.pk}", "/me/favourites", "/me/enquiries?role=buyer"]

    def cards() -> list[dict[str, object]]:
        return [
            client.get("/listings", headers=h).json()["items"][0],
            client.get(f"/listings/{item.pk}", headers=h).json()["card"],
            client.get("/me/favourites", headers=h).json()[0],
        ]

    assert "Hidden Seller" not in visit.text
    for path in paths:
        assert "Hidden Seller" not in client.get(path, headers=h).text, path
    assert [c["village"] for c in cards()] == [None, None, None]
    assert all(c["taluk"] and c["district"] for c in cards())

    client.post(f"/sellers/{seller.pk}/unlock", headers=h, json={"listing_id": item.pk})
    assert all(c["village"] for c in cards())
    assert client.get(f"/listings/{item.pk}", headers=h).json()["seller"]["name"] == "Hidden Seller"
    enquiry = client.get("/me/enquiries?role=buyer", headers=h).json()["items"][0]
    assert enquiry["other_name"] == "Hidden Seller"

    other = login("9876500062")  # one buyer's unlock opens nothing for another buyer
    assert client.get(f"/listings/{item.pk}", headers=other.headers).json()["card"]["village"] is None


def test_seller_still_sees_the_village_of_their_own_post(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876500063")
    live(seller=me(session))
    assert client.get("/listings", headers=session.headers).json()["items"][0]["village"]


def test_village_filter_does_not_tell_where_an_animal_is(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    item = live()
    assert item.village_id
    session = login("9876500064")
    other = Village.objects.exclude(pk=item.village_id).first()
    assert other
    for village_id in (item.village_id, other.pk):
        page = client.get(f"/listings?village_id={village_id}", headers=session.headers).json()
        assert [i["id"] for i in page["items"]] == [item.pk]


def test_distance_search_cannot_find_the_exact_pin(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    """Two pins in the same area must look the same from every place, also at the edge of a radius."""
    first = live(latitude=Decimal("11.3401"), longitude=Decimal("77.7001"))
    second = live(latitude=Decimal("11.3599"), longitude=Decimal("77.7199"))
    session = login("9876500065")
    seen = set()
    for step in range(60):
        latitude = 11.35 + 0.07 + step * 0.001  # moves across the 10 km edge
        q = f"latitude={latitude}&longitude=77.71&radius_km=10"
        items = client.get(f"/listings?{q}", headers=session.headers).json()["items"]
        found = {i["id"]: i["distance_km"] for i in items}
        assert found.get(first.pk) == found.get(second.pk), latitude
        seen.add(bool(found))
    assert seen == {True, False}  # the edge really was crossed


def test_visit_request_needs_a_contact_when_payments_are_on(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    f.payments(True)
    seller = seller_with_numbers()
    item, sibling = live(seller=seller), live(seller=seller)
    buyer = login("9876500066")
    h = buyer.headers
    credits.apply(me(buyer), credits.Change("contact", 2, LedgerReason.ADJUSTMENT))
    before = credits.balance_of(me(buyer), "contact")
    refused = client.post(f"/listings/{item.pk}/enquiries", headers=h, json={"kind": "visit"})
    assert refused.status_code == 403 and refused.json()["code"] == "unlock_required"
    assert not Enquiry.objects.filter(buyer=me(buyer)).exists()

    client.post(f"/sellers/{seller.pk}/unlock", headers=h, json={"listing_id": item.pk})
    for post in (item, sibling):  # one contact covers all animals of this seller
        answer = client.post(f"/listings/{post.pk}/enquiries", headers=h, json={"kind": "visit"})
        assert answer.status_code == 201
    assert credits.balance_of(me(buyer), "contact") == before - 1


def test_unlock_returns_both_numbers(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller = seller_with_numbers()
    item = live(seller=seller)
    buyer = login("9876500008")
    response = client.post(
        f"/sellers/{seller.pk}/unlock", headers=buyer.headers, json={"listing_id": item.pk}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["phone"] == seller.phone and body["alternate_phone"] == seller.alternate_phone
    detail = client.get(f"/listings/{item.pk}", headers=buyer.headers).json()
    assert detail["seller"]["unlocked"] is True
    assert seller.phone not in str(detail)  # details never carry the number, even after unlocking


def test_exact_pin_only_after_the_seller_accepts(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller_session = login("9876500009")
    item = live(seller=me(seller_session))
    buyer = login("9876500010")
    enquiry = client.post(
        f"/listings/{item.pk}/enquiries", headers=buyer.headers, json={"kind": "visit"}
    ).json()

    seller_view = client.get("/me/enquiries?role=seller", headers=seller_session.headers).json()
    assert seller_view["items"][0]["id"] == enquiry["id"]

    other_buyer = login("9876500011")
    assert client.post(f"/enquiries/{enquiry['id']}/accept", headers=other_buyer.headers).status_code == 404
    assert (
        client.post(f"/enquiries/{enquiry['id']}/accept", headers=seller_session.headers).status_code == 200
    )
    assert client.get(f"/enquiries/{enquiry['id']}/location", headers=other_buyer.headers).status_code == 404

    location = client.get(f"/enquiries/{enquiry['id']}/location", headers=buyer.headers)
    assert location.status_code == 200
    assert Decimal(str(location.json()["latitude"])) == EXACT_LAT
    assert item.village is not None  # many villages share a name, so the taluk comes with it
    assert location.json()["village"] == search.village_name(item.village, "ta")
    assert location.json()["village"].endswith(f", {item.village.taluk.name_ta}")


def test_declined_visit_never_reveals_the_pin(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller_session = login("9876500012")
    item = live(seller=me(seller_session))
    buyer = login("9876500013")
    enquiry = client.post(
        f"/listings/{item.pk}/enquiries", headers=buyer.headers, json={"kind": "visit"}
    ).json()
    client.post(f"/enquiries/{enquiry['id']}/decline", headers=seller_session.headers)
    accept_after = client.post(f"/enquiries/{enquiry['id']}/accept", headers=seller_session.headers)
    assert accept_after.json()["code"] == "already_decided"
    assert client.get(f"/enquiries/{enquiry['id']}/location", headers=buyer.headers).status_code == 403


# --- Unlocking ------------------------------------------------------------------------------------


def test_unlocking_the_same_seller_again_is_free_for_all_their_animals(seeded: None) -> None:
    f.payments(True)
    seller = seller_with_numbers()
    first, second = live(seller=seller), live(seller=seller)
    buyer = f.user()
    credits.apply(buyer, credits.Change("contact", 2, "adjustment"))
    assert service.unlock(buyer, first.pk).charged is True
    assert service.unlock(buyer, second.pk).charged is False
    assert service.unlock(buyer, first.pk).charged is False
    assert credits.balance_of(buyer, "contact") == 1


def test_no_contacts_left(seeded: None) -> None:
    f.payments(True)
    item = live(seller=seller_with_numbers())
    with pytest.raises(ApiError) as caught:
        service.unlock(f.user(), item.pk)
    assert caught.value.code == "not_enough_credits"
    assert not ContactUnlock.objects.exists()  # nothing half-done


def test_unlocking_is_free_while_payments_are_off(seeded: None) -> None:
    item = live(seller=seller_with_numbers())
    buyer = f.user()
    assert service.unlock(buyer, item.pk).contacts_left is None
    assert not CreditLedger.objects.filter(user=buyer).exists()


@pytest.mark.django_db(transaction=True)
def test_two_unlocks_at_the_same_moment_use_one_contact(seeded: None) -> None:
    f.payments(True)
    item = live(seller=seller_with_numbers())
    buyer = f.user()
    credits.apply(buyer, credits.Change("contact", 5, "adjustment"))
    start = threading.Barrier(2)
    errors: list[Exception] = []

    def tap() -> None:
        start.wait()
        try:
            service.unlock(buyer, item.pk)
        except Exception as exc:
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=tap) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    assert credits.balance_of(buyer, "contact") == 4
    assert ContactUnlock.objects.filter(buyer=buyer).count() == 1


def test_own_posts_are_marked_and_cannot_be_unlocked(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876500014")
    item = live(seller=me(session))
    body = client.get("/listings", headers=session.headers).json()
    assert body["items"][0]["is_own"] is True
    response = client.post(
        f"/sellers/{session.user_id}/unlock", headers=session.headers, json={"listing_id": item.pk}
    )
    assert response.status_code == 400 and response.json()["code"] == "cannot_unlock_self"
    visit = client.post(f"/listings/{item.pk}/enquiries", headers=session.headers, json={"kind": "visit"})
    assert visit.json()["code"] == "own_listing"


def test_unlock_needs_a_live_post_of_that_seller(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    seller = seller_with_numbers()
    item = live(seller=seller)
    sold = f.listing(seller=seller, status="sold")
    buyer = login("9876500015")
    assert (
        client.post(
            f"/sellers/{seller.pk}/unlock", headers=buyer.headers, json={"listing_id": sold.pk}
        ).status_code
        == 404
    )
    wrong = client.post(
        f"/sellers/{seller.pk + 999}/unlock", headers=buyer.headers, json={"listing_id": item.pk}
    )
    assert wrong.status_code == 404


def test_returned_contact_is_refunded_and_unlocking_again_costs_a_contact(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    f.payments(True)
    item = live(seller=seller_with_numbers())
    buyer = f.user()
    credits.apply(buyer, credits.Change("contact", 1, "adjustment"))
    service.unlock(buyer, item.pk)
    assert credits.balance_of(buyer, "contact") == 0
    unlock = ContactUnlock.objects.get()

    moderator = staff_login("moderator")
    for _ in range(2):  # returning twice refunds once
        response = client.post(
            f"/admin/unlocks/{unlock.pk}/return", headers=moderator.headers, json={"reason": "wrong_number"}
        )
        assert response.status_code == 204
    assert credits.balance_of(buyer, "contact") == 1
    assert service.unlock(buyer, item.pk).charged is True
    assert credits.balance_of(buyer, "contact") == 0


def test_report_once_and_moderator_resolves(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    item = live()
    buyer = login("9876500016")
    a = client.post(f"/listings/{item.pk}/report", headers=buyer.headers, json={"reason": "sold"}).json()
    b = client.post(f"/listings/{item.pk}/report", headers=buyer.headers, json={"reason": "sold"}).json()
    assert a == b
    moderator = staff_login("moderator")
    reports = client.get("/admin/reports", headers=moderator.headers).json()["items"]
    assert [r["id"] for r in reports] == [a["id"]]
    client.post(f"/admin/reports/{a['id']}/resolve", headers=moderator.headers, json={"status": "dismissed"})
    assert client.get("/admin/reports", headers=moderator.headers).json()["items"] == []


def test_taluks_exist_for_fixtures(seeded: None) -> None:
    assert Taluk.objects.count() >= 2
