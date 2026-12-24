"""The public website API: live posts only, and nothing private, because nobody has to log in."""

from decimal import Decimal

import pytest
from django_bolt.testing import TestClient

from accounts.models import User
from catalog.models import AnimalType
from listings import service as listing_service
from listings.models import Listing, ListingMedia, MediaStatus
from locations.models import Village
from tests import factories as f

pytestmark = pytest.mark.django_db

PATHS = ("/public/animals", "/public/groups", "/public/sitemap")


def live(seller: User | None = None, **fields: object) -> Listing:
    return f.listing(seller=seller, status="live", **fields)


def publish_photos(item: Listing) -> None:
    for media in item.media.all():
        key = f"processed/{item.pk}/{media.pk}"
        media.processed = {"public": True, "sizes": {s: f"{key}/{s}.jpg" for s in ("320", "800", "1600")}}
        media.save()


def test_only_live_posts_are_public(client: TestClient, seeded: None) -> None:
    visible = live()
    for status in ("draft", "pending", "awaiting_plan", "on_hold", "sold", "removed", "closed"):
        hidden = f.listing(status=status)
        assert client.get(f"/public/animals/{hidden.pk}").status_code == 404
    assert [i["id"] for i in client.get("/public/animals").json()["items"]] == [visible.pk]
    assert [i["id"] for i in client.get("/public/sitemap").json()] == [visible.pk]
    assert sum(g["count"] for g in client.get("/public/groups").json()) == 1


def test_sold_post_disappears(client: TestClient, seeded: None) -> None:
    item = live()
    assert client.get(f"/public/animals/{item.pk}").status_code == 200
    listing_service.mark_sold(item.seller, item.pk)
    assert client.get(f"/public/animals/{item.pk}").status_code == 404
    assert client.get("/public/animals").json()["items"] == []


def test_nothing_private_is_returned(client: TestClient, seeded: None) -> None:
    item = live(
        latitude=Decimal("11.123456"), longitude=Decimal("77.654321"), description="Calm and healthy animal"
    )
    ListingMedia.objects.create(
        listing=item,
        kind="document",
        status=MediaStatus.READY,
        original_key="originals/secret-paper.pdf",
        content_type="application/pdf",
    )
    village = item.village
    assert village is not None
    # A village name can also be a taluk name; use one that is not, so the check means something.
    village.name_en, village.name_ta = "Hidden Village", "மறைந்த ஊர்"
    village.save()
    publish_photos(item)
    seller = item.seller
    answers = [client.get(path).text for path in (*PATHS, f"/public/animals/{item.pk}")]
    for text in answers:
        for private in (
            str(seller.phone),
            str(seller.phone)[3:],
            seller.alternate_phone,
            seller.alternate_phone[3:],
            seller.name,
            "11.12",
            "77.65",
            village.name_en,
            village.name_ta,
            "originals/",
            "secret-paper",
        ):
            assert private not in text
    detail = client.get(f"/public/animals/{item.pk}").json()
    assert detail["has_health_paper"] is True
    assert detail["description"] == "Calm and healthy animal"
    assert set(detail["card"]) == {
        "id",
        "animal_type_id",
        "breed_id",
        "sex",
        "age_months",
        "milk_litres_per_day",
        "price_paise",
        "district_id",
        "taluk_en",
        "taluk_ta",
        "district_en",
        "district_ta",
        "photo",
        "by_broker",
    }


def test_only_published_photos_are_shown(client: TestClient, seeded: None) -> None:
    item = live()
    assert client.get(f"/public/animals/{item.pk}").json()["photos"] == []
    publish_photos(item)
    body = client.get(f"/public/animals/{item.pk}").json()
    assert len(body["photos"]) == 1
    assert body["card"]["photo"]["small"].endswith("/320.jpg")


def test_filter_by_type_and_district(client: TestClient, seeded: None) -> None:
    first = Village.objects.select_related("taluk__district__state").order_by("id").first()
    assert first is not None
    other = (
        Village.objects.select_related("taluk__district__state")
        .exclude(taluk__district_id=first.taluk.district_id)
        .first()
    )
    assert other is not None
    goat = AnimalType.objects.get(code="goat")

    def at(v: Village, **fields: object) -> Listing:
        place = {"village": v, "taluk": v.taluk, "district": v.taluk.district}
        return live(None, state=v.taluk.district.state, **place, **fields)

    cow_here, goat_here, cow_there = at(first), at(first, animal_type=goat), at(other)

    def ids(query: str) -> set[int]:
        return {i["id"] for i in client.get(f"/public/animals?{query}").json()["items"]}

    here = first.taluk.district_id
    assert ids(f"animal_type_id={goat.pk}") == {goat_here.pk}
    assert ids(f"district_id={here}") == {cow_here.pk, goat_here.pk}
    assert ids(f"district_id={here}&animal_type_id={cow_here.animal_type_id}") == {cow_here.pk}
    groups = {
        (g["animal_type_id"], g["district_id"]): g["count"] for g in client.get("/public/groups").json()
    }
    assert groups == {
        (cow_here.animal_type_id, here): 1,
        (goat.pk, here): 1,
        (cow_there.animal_type_id, other.taluk.district_id): 1,
    }


def test_paging_shows_every_animal_once(client: TestClient, seeded: None) -> None:
    seller = f.user()
    made = {live(seller=seller).pk for _ in range(23)}
    page = client.get("/public/animals").json()
    assert len(page["items"]) == 20
    rest = client.get("/public/animals", params={"cursor": page["next_cursor"]}).json()
    assert rest["next_cursor"] is None
    seen = [i["id"] for i in page["items"] + rest["items"]]
    assert len(seen) == 23
    assert set(seen) == made


@pytest.mark.parametrize("cursor", ["not-a-cursor", "e30=", "eyJlIjoiMjAyNi0xMy00NVQwMDowMDowMCIsImkiOjF9"])
def test_bad_page_link_is_refused(client: TestClient, seeded: None, cursor: str) -> None:
    response = client.get("/public/animals", params={"cursor": cursor})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_cursor"
