"""Farmers spell a village as they say it; the search must still find it."""

import pytest
from django_bolt.testing import TestClient

from locations.models import District, State, Taluk, Village
from locations.names import place_line
from locations.search_key import search_key


@pytest.mark.parametrize(
    ("typed", "official"),
    [
        ("Kathirimangalam", "Kadirimangalam"),
        ("கதிரிமங்கலம்", "Kadirimangalam"),
        ("Tirupathur", "Tiruppattur"),
        ("Thirupathur", "Tiruppattur"),
        ("திருப்பத்தூர்", "Tiruppattur"),
        ("தூத்துக்குடி", "Thoothukkudi"),
        ("Cholapuram", "சோழபுரம்"),
        ("Pudhur", "Putur"),
    ],
)
def test_one_sound_has_one_key(typed: str, official: str) -> None:
    assert search_key(typed) == search_key(official)


def test_different_places_keep_different_keys() -> None:
    assert len({search_key(n) for n in ("Erode", "Karur", "Salem", "Vellore", "Theni")}) == 5


@pytest.fixture
def places(transactional_db: None) -> None:
    state = State.objects.create(lgd_code="T1", name_en="Tamil Nadu", name_ta="தமிழ்நாடு")
    district = District.objects.create(lgd_code="T2", name_en="Tirupathur", name_ta="Tirupathur", state=state)
    town = Taluk.objects.create(lgd_code="T3", name_en="Tirupathur", name_ta="Tirupathur", district=district)
    ambur = Taluk.objects.create(lgd_code="T4", name_en="Ambur", name_ta="ஆம்பூர்", district=district)
    for code, name, taluk in (
        ("V1", "A.K.Mottur", town),
        ("V2", "Kadirimangalam", town),
        ("V3", "Tiruppattur Town", town),
        ("V4", "Alangayam", ambur),
    ):
        Village.objects.create(lgd_code=code, name_en=name, name_ta=name, taluk=taluk)


def found(client: TestClient, q: str) -> list[str]:
    response = client.get("/locations/search", params={"q": q})
    assert response.status_code == 200
    return [m["village"]["name_en"] for m in response.json()]


def test_other_spelling_and_tamil_letters_find_an_english_only_village(
    client: TestClient, places: None
) -> None:
    assert found(client, "Kathirimangalam") == ["Kadirimangalam"]
    assert found(client, "கதிரி") == ["Kadirimangalam"]


def test_a_taluk_or_district_name_lists_its_villages_after_the_better_match(
    client: TestClient, places: None
) -> None:
    assert found(client, "Tirupathur") == ["Tiruppattur Town", "A.K.Mottur", "Kadirimangalam", "Alangayam"]
    assert found(client, "ஆம்பூர்") == ["Alangayam"]


def test_the_spelling_as_typed_comes_first(client: TestClient, places: None) -> None:
    Village.objects.create(
        lgd_code="V5", name_en="Gadambur", name_ta="Gadambur", taluk=Taluk.objects.get(lgd_code="T3")
    )
    assert found(client, "Ka") == ["Kadirimangalam", "Gadambur"]


def test_a_later_word_is_found(client: TestClient, places: None) -> None:
    assert found(client, "Mottur") == ["A.K.Mottur"]


def test_places_turned_off_and_unknown_names_are_not_found(client: TestClient, places: None) -> None:
    Taluk.objects.filter(lgd_code="T4").update(active=False)
    assert found(client, "Ambur") == []
    assert found(client, "xyzxyz") == []
    assert found(client, "..") == []


def test_renaming_a_village_updates_its_key(places: None) -> None:
    village = Village.objects.get(lgd_code="V4")
    village.name_en = "Vaniyambadi"
    village.save(update_fields=["name_en"])
    village.refresh_from_db()
    assert village.search_key == search_key("Vaniyambadi")


@pytest.mark.django_db
def test_a_taluk_with_the_name_of_its_district_is_written_once(places: None) -> None:
    village = Village.objects.select_related("taluk__district").get(lgd_code="V2")
    line = place_line((village, village.taluk, village.taluk.district), "en")
    assert line == "Kadirimangalam, Tirupathur"
