"""The search boxes of the admin panel."""

from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from accounts.models import AuditLog
from locations.models import Village
from marketplace.models import Report
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db

Ask = Callable[[str], list[dict[str, object]]]


@pytest.fixture
def ask(client: TestClient, seeded: None, staff_login: Callable[[str], Session]) -> Ask:
    headers = staff_login("super_admin").headers

    def _ask(path: str) -> list[dict[str, object]]:
        response = client.get(f"/admin/{path}", headers=headers)
        assert response.status_code == 200, response.text
        body = response.json()
        return list(body["items"] if isinstance(body, dict) else body)

    return _ask


def test_places_of_every_level_are_found_with_the_places_above_them(client: TestClient, ask: Ask) -> None:
    hits = ask("locations/search?q=bhavani")
    assert {h["level"] for h in hits} >= {"taluk", "village"}
    village = next(h for h in hits if h["level"] == "village")
    parents = village["parents"]
    assert isinstance(parents, list)
    assert [p["name_en"] for p in parents] == ["Tamil Nadu", "Erode", "Bhavani"]

    row = Village.objects.select_related("taluk").first()
    assert row is not None
    Village.objects.filter(pk=row.pk).update(active=False)  # staff must find a place to turn it on again
    [by_code] = ask(f"locations/search?q={row.lgd_code}")
    assert by_code["place"]["id"] == row.pk  # type: ignore[index]
    assert client.get("/admin/locations/search?q=bhavani").status_code == 401


def test_a_renamed_place_is_found_by_its_new_name(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    headers = staff_login("super_admin").headers
    row = Village.objects.first()
    assert row is not None
    path = f"/admin/locations/village/{row.pk}"
    assert client.patch(path, headers=headers, json={"name_en": "Kadirimangalam"}).status_code == 200
    hits = client.get("/admin/locations/search?q=Kathirimangalam", headers=headers).json()
    assert [h["place"]["id"] for h in hits] == [row.pk]


def test_posts_by_number_seller_and_district(ask: Ask) -> None:
    post = f.listing(status="live")
    other = f.listing(status="live")
    post.seller.name, other.seller.name = "Kandasamy", "Velu"
    post.seller.save()
    other.seller.save()
    assert [r["id"] for r in ask(f"listings?q=%23{post.pk}")] == [post.pk]
    assert [r["id"] for r in ask("listings?q=kandas")] == [post.pk]
    assert ask("listings?q=nobody") == []
    assert ask("listings?q=99999999999999999999999") == []


def test_reports_and_the_audit_log(ask: Ask) -> None:
    post = f.listing(status="live")
    report = Report.objects.create(listing=post, reporter=f.user(), reason="wrong_number", note="No answer")
    for q in (str(post.pk), "wrong number", "answer"):
        assert [r["id"] for r in ask(f"reports?q={q}")] == [report.pk]
    assert ask("reports?q=zzz") == []

    log = AuditLog.objects.create(action="location.taluk.update", target_type="taluk", target_id="77")
    for q in ("77", "taluk.update"):
        assert [r["id"] for r in ask(f"audit-logs?q={q}")] == [log.pk]
    assert ask("audit-logs?q=zzz") == []
