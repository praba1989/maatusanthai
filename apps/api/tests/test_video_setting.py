from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from accounts.models import AuditLog, User
from billing.models import AppSettings
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


def test_super_admin_turns_videos_off_and_on(
    client: TestClient, seeded: None, login: Callable[[str], Session], staff_login: Callable[[str], Session]
) -> None:
    session, admin = login("9876522211"), staff_login("super_admin")
    item = f.listing(seller=User.objects.get(pk=session.user_id))

    def ask(kind: str, content_type: str) -> tuple[int, str]:
        body = {"listing_id": item.pk, "kind": kind, "content_type": content_type, "size_bytes": 1000}
        answer = client.post("/media/upload-url", headers=session.headers, json=body)
        return answer.status_code, answer.json().get("code", "")

    assert client.get("/master-data").json()["videos_on"] is True
    changed = client.patch("/admin/settings", headers=admin.headers, json={"videos_on": False})
    assert changed.json() == {"payments_on": False, "posts_paid": False, "videos_on": False}
    log = AuditLog.objects.filter(action="settings.update").get()
    assert log.data == {"videos_on": False}

    assert client.get("/master-data").json()["videos_on"] is False
    assert ask("video", "video/mp4") == (409, "videos_off")
    assert ask("photo", "image/jpeg")[0] == 200

    client.patch("/admin/settings", headers=admin.headers, json={"videos_on": True})
    assert ask("video", "video/mp4")[0] == 200


def test_settings_change_one_at_a_time_and_only_by_a_super_admin(
    client: TestClient, seeded: None, staff_login: Callable[[str], Session]
) -> None:
    admin, moderator = staff_login("super_admin"), staff_login("moderator")
    client.patch("/admin/settings", headers=admin.headers, json={"videos_on": False})
    client.patch("/admin/settings", headers=admin.headers, json={"payments_on": True})
    row = AppSettings.load()
    assert (row.payments_on, row.videos_on) == (True, False)
    assert client.patch("/admin/settings", headers=admin.headers, json={}).status_code == 400
    refused = client.patch("/admin/settings", headers=moderator.headers, json={"videos_on": True})
    assert refused.status_code == 403
