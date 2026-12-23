from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from accounts.models import AuditLog, Staff
from tests.conftest import Session

pytestmark = pytest.mark.django_db


def test_staff_login_and_me(client: TestClient, staff_login: Callable[[str], Session]) -> None:
    session = staff_login("moderator")
    me = client.get("/admin/auth/me", headers=session.headers)
    assert me.status_code == 200
    assert me.json()["role"] == "moderator"
    assert AuditLog.objects.filter(action="staff.login").count() == 1


def test_wrong_password_is_refused_and_audited(
    client: TestClient, staff_login: Callable[[str], Session]
) -> None:
    staff_login("moderator")
    response = client.post("/admin/auth/login", json={"email": "moderator@example.test", "password": "wrong"})
    assert response.status_code == 401
    assert response.json()["code"] == "login_failed"
    assert AuditLog.objects.filter(action="staff.login_failed").count() == 1


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/admin/staff"),
        ("post", "/admin/staff"),
        ("patch", "/admin/staff/1"),
        ("get", "/admin/audit-logs"),
    ],
)
def test_moderator_gets_403_on_super_admin_apis(
    client: TestClient, staff_login: Callable[[str], Session], method: str, path: str
) -> None:
    session = staff_login("moderator")
    response = getattr(client, method)(
        path, headers=session.headers, **({"json": {}} if method != "get" else {})
    )
    assert response.status_code == 403


def test_app_user_token_cannot_open_admin_apis(client: TestClient, login: Callable[[str], Session]) -> None:
    user = login("9876500099")
    assert client.get("/admin/auth/me", headers=user.headers).status_code in (401, 403)
    assert client.get("/admin/staff", headers=user.headers).status_code in (401, 403)


def test_role_is_checked_in_the_database_not_only_the_token(
    client: TestClient, staff_login: Callable[[str], Session]
) -> None:
    session = staff_login("super_admin")
    assert client.get("/admin/staff", headers=session.headers).status_code == 200
    Staff.objects.filter(pk=session.user_id).update(role="moderator")
    assert client.get("/admin/staff", headers=session.headers).status_code == 403
    Staff.objects.filter(pk=session.user_id).update(active=False)
    assert client.get("/admin/auth/me", headers=session.headers).status_code == 401


def test_super_admin_creates_and_deactivates_staff_with_audit(
    client: TestClient, staff_login: Callable[[str], Session]
) -> None:
    admin = staff_login("super_admin")
    created = client.post(
        "/admin/staff",
        headers=admin.headers,
        json={
            "email": "New.Mod@Example.test",
            "name": "New Mod",
            "role": "moderator",
            "password": "another-long-password",
        },
    )
    assert created.status_code == 201, created.text
    new_id = created.json()["id"]
    assert created.json()["email"] == "new.mod@example.test"
    assert "password" not in created.text

    login = client.post(
        "/admin/auth/login", json={"email": "new.mod@example.test", "password": "another-long-password"}
    )
    assert login.status_code == 200
    refresh = login.json()["tokens"]["refresh_token"]

    off = client.patch(f"/admin/staff/{new_id}", headers=admin.headers, json={"active": False})
    assert off.status_code == 200
    assert client.post("/admin/auth/refresh", json={"refresh_token": refresh}).status_code == 401

    actions = list(AuditLog.objects.order_by("id").values_list("action", flat=True))
    assert "staff.create" in actions and "staff.update" in actions

    logs = client.get("/admin/audit-logs?limit=2", headers=admin.headers).json()
    assert len(logs["items"]) == 2
    assert logs["next_cursor"] is not None


def test_super_admin_cannot_demote_themselves(
    client: TestClient, staff_login: Callable[[str], Session]
) -> None:
    admin = staff_login("super_admin")
    response = client.patch(
        f"/admin/staff/{admin.user_id}", headers=admin.headers, json={"role": "moderator"}
    )
    assert response.status_code == 409
