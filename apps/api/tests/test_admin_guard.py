"""Every admin route checks the staff role in the API itself, not only in the panel (CLAUDE.md)."""

import re
from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from config.api import api
from tests.conftest import Session

pytestmark = pytest.mark.django_db

# Login, refresh and logout work with the refresh token in the body, not with a staff access token.
OPEN = {"/admin/auth/login", "/admin/auth/refresh", "/admin/auth/logout"}


def admin_routes() -> list[tuple[str, str]]:
    found = {
        (method, re.sub(r"\{[^}]+\}", "1", path))
        for method, path, _handler, _ in api._routes
        if path.startswith("/admin") and path not in OPEN
    }
    return sorted(found)


def test_there_are_admin_routes_to_check() -> None:
    assert len(admin_routes()) > 25


@pytest.mark.parametrize(("method", "path"), admin_routes())
def test_admin_route_refuses_anonymous_and_normal_users(
    client: TestClient, login: Callable[[str], Session], method: str, path: str
) -> None:
    call = getattr(client, method.lower())
    kwargs: dict[str, object] = {} if method in {"GET", "DELETE"} else {"json": {}}
    assert call(path, **kwargs).status_code == 401

    user = login("+919812345670")
    assert call(path, headers=user.headers, **kwargs).status_code in {401, 403}
