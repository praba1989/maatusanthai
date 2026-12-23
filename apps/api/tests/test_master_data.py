import pytest
from django_bolt.testing import TestClient

from locations.models import District, Taluk

pytestmark = pytest.mark.django_db


def test_master_data_lists_types_breeds_and_reasons(client: TestClient, seeded: None) -> None:
    body = client.get("/master-data").json()
    assert [t["code"] for t in body["animal_types"]] == ["cow", "bull", "buffalo", "goat", "sheep"]
    cow = body["animal_types"][0]
    assert cow["name_ta"] == "பசு"
    assert any(b["code"] == "kangayam" for b in cow["breeds"])
    assert any(r["code"] == "phone_number" for r in body["rejection_reasons"])
    assert body["min_age_months"] == 6


def test_choosing_a_district_returns_only_its_taluks(client: TestClient, seeded: None) -> None:
    erode = District.objects.get(name_en="Erode")
    body = client.get(f"/locations?level=taluk&parent_id={erode.pk}").json()
    names = {t["name_en"] for t in body}
    assert names == set(Taluk.objects.filter(district=erode).values_list("name_en", flat=True))
    assert "Kangeyam" not in names


def test_inactive_places_are_hidden(client: TestClient, seeded: None) -> None:
    erode = District.objects.get(name_en="Erode")
    Taluk.objects.filter(district=erode, name_en="Bhavani").update(active=False)
    names = {t["name_en"] for t in client.get(f"/locations?level=taluk&parent_id={erode.pk}").json()}
    assert "Bhavani" not in names


def test_level_below_state_needs_a_parent(client: TestClient, seeded: None) -> None:
    response = client.get("/locations?level=district")
    assert response.status_code == 400
    assert response.json()["code"] == "parent_required"


def test_village_search_fills_in_taluk_and_district(client: TestClient, seeded: None) -> None:
    body = client.get("/locations/search?q=vella").json()
    assert len(body) == 1
    match = body[0]
    assert match["village"]["name_en"] == "Vellakoil"
    assert match["taluk"]["name_en"] == "Kangeyam"
    assert match["district"]["name_en"] == "Tiruppur"

    tamil = client.get("/locations/search", params={"q": "வெள்ள"}).json()
    assert tamil[0]["village"]["name_en"] == "Vellakoil"
