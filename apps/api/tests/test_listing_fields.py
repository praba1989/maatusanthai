"""Clearing a value of a post: breed and milk are cleared with 0, the description with empty text."""

from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from catalog.models import AnimalType, Breed
from locations.models import Village
from tests.conftest import Session

pytestmark = pytest.mark.django_db(transaction=True)


def test_values_can_be_cleared(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    seller = login("9000000001")
    breed = Breed.objects.filter(animal_type__code="cow").select_related("animal_type").first()
    assert breed is not None
    response = client.post(
        "/listings",
        json={
            "animal_type_id": breed.animal_type_id,
            "breed_id": breed.pk,
            "milk_litres_per_day": 8.5,
            "description": "Quiet animal",
        },
        headers=seller.headers,
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert (created["breed_id"], created["description"]) == (breed.pk, "Quiet animal")

    # Left out: nothing changes.
    kept = client.patch(f"/listings/{created['id']}", json={"age_months": 30}, headers=seller.headers).json()
    assert (kept["breed_id"], kept["description"]) == (breed.pk, "Quiet animal")

    cleared = client.patch(
        f"/listings/{created['id']}",
        json={"breed_id": 0, "milk_litres_per_day": 0, "description": ""},
        headers=seller.headers,
    ).json()
    assert (cleared["breed_id"], cleared["milk_litres_per_day"], cleared["description"]) == (None, None, "")


def test_own_post_names_its_place(client: TestClient, seeded: None, login: Callable[[str], Session]) -> None:
    seller = login("9000000001")
    village = Village.objects.select_related("taluk__district").get(name_en="Bhavani")
    cow = AnimalType.objects.get(code="cow")
    empty = client.post("/listings", json={"animal_type_id": cow.pk}, headers=seller.headers).json()
    assert empty["place"] == ""
    changed = client.patch(
        f"/listings/{empty['id']}",
        json={
            "state_id": village.taluk.district.state_id,
            "district_id": village.taluk.district_id,
            "taluk_id": village.taluk_id,
            "village_id": village.pk,
        },
        headers=seller.headers,
    ).json()
    assert changed["place"].startswith(village.name_ta)
