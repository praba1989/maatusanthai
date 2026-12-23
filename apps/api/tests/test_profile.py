from collections.abc import Callable

import pytest
from django.db.models import Sum
from django_bolt.testing import TestClient

from accounts.models import FreeGrantClaim, User
from billing.models import CreditBalance, CreditLedger, Product
from locations.models import Village
from tests.conftest import Session

pytestmark = pytest.mark.django_db

PHONE = "9876500001"


def location(village: Village) -> dict[str, int]:
    return {
        "state_id": village.taluk.district.state_id,
        "district_id": village.taluk.district_id,
        "taluk_id": village.taluk_id,
        "village_id": village.pk,
    }


def complete_profile(client: TestClient, session: Session) -> dict[str, object]:
    village = Village.objects.select_related("taluk__district").first()
    assert village is not None
    response = client.patch(
        "/me",
        headers=session.headers,
        json={"name": "Murugan", "account_type": "farmer", "location": location(village)},
    )
    assert response.status_code == 200, response.text
    body: dict[str, object] = response.json()
    return body


def credits_of(client: TestClient, session: Session) -> dict[str, object]:
    body: dict[str, object] = client.get("/me/credits", headers=session.headers).json()
    return body


def test_completing_the_profile_gives_the_free_plan_once(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login(PHONE)
    assert credits_of(client, session)["posts"] == 0

    body = complete_profile(client, session)
    assert body["profile_complete"] is True
    assert credits_of(client, session) == {"posts": 3, "contacts": 5, "payments_on": False}

    # Saving the profile again gives nothing more.
    client.patch("/me", headers=session.headers, json={"name": "Murugan K"})
    assert credits_of(client, session)["posts"] == 3


def test_free_plan_is_not_given_again_after_account_deletion(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    first = login(PHONE)
    complete_profile(client, first)
    assert client.delete("/me", headers=first.headers).status_code == 204

    deleted = User.objects.get(pk=first.user_id)
    assert deleted.phone is None and deleted.deleted_at is not None
    assert client.get("/me", headers=first.headers).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": first.refresh}).status_code == 401

    second = login(PHONE)
    assert second.user_id != first.user_id
    body = complete_profile(client, second)
    assert body["profile_complete"] is True
    assert credits_of(client, second)["posts"] == 0
    assert credits_of(client, second)["contacts"] == 0
    assert FreeGrantClaim.objects.count() == 1


def test_free_quantities_follow_the_free_plan_setting(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    Product.objects.filter(code="free_seller").update(quantity=1)
    Product.objects.filter(code="free_buyer").update(quantity=1)
    session = login(PHONE)
    complete_profile(client, session)
    assert credits_of(client, session)["posts"] == 1
    assert credits_of(client, session)["contacts"] == 1


def test_ledger_sum_equals_balance(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    for n in range(3):
        complete_profile(client, login(f"98765000{n + 10}"))
    for balance in CreditBalance.objects.all():
        total = CreditLedger.objects.filter(user=balance.user, kind=balance.kind).aggregate(t=Sum("delta"))[
            "t"
        ]
        assert total == balance.balance


def test_location_must_match_its_parents(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login(PHONE)
    village = Village.objects.select_related("taluk__district").first()
    other_taluk = Village.objects.exclude(taluk=village.taluk).first()  # type: ignore[union-attr]
    assert village and other_taluk
    bad = location(village) | {"taluk_id": other_taluk.taluk_id}
    response = client.patch("/me", headers=session.headers, json={"location": bad})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_location"


def test_alternate_number_must_differ_and_is_never_returned(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login(PHONE)
    same = client.patch("/me", headers=session.headers, json={"alternate_phone": PHONE})
    assert same.json()["code"] == "alternate_phone_same"

    ok = client.patch("/me", headers=session.headers, json={"alternate_phone": "9000011122"})
    assert ok.status_code == 200
    assert ok.json()["alternate_phone_last4"] == "1122"
    assert "9000011122" not in ok.text
    assert User.objects.get(pk=session.user_id).alternate_phone == "+919000011122"


def test_unknown_fields_are_refused(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login(PHONE)
    response = client.patch("/me", headers=session.headers, json={"phone": "9000000000"})
    assert response.status_code == 422


def test_account_deletion_removes_open_posts_and_their_files(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    from listings.models import Listing, ListingMedia
    from tests import factories as f

    session = login(PHONE)
    seller = User.objects.get(pk=session.user_id)
    live = f.listing(seller=seller, status="live")
    sold = f.listing(seller=seller, status="sold")
    assert client.delete("/me", headers=session.headers).status_code == 204
    assert Listing.objects.get(pk=live.pk).status == "removed"
    assert Listing.objects.get(pk=sold.pk).status == "sold"
    assert not ListingMedia.objects.filter(listing__seller=seller).exists()
