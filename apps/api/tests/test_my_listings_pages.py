from collections.abc import Callable

import pytest
from django_bolt.testing import TestClient

from accounts.models import User
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


def test_a_seller_can_reach_every_post_page_by_page(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876555511")
    seller = User.objects.get(pk=session.user_id)
    own = {f.listing(seller=seller).pk for _ in range(7)}
    f.listing()  # another seller's

    def page(query: str) -> list[int]:
        return [r["id"] for r in client.get(f"/me/listings{query}", headers=session.headers).json()]

    first, second, third = (page(f"?limit=3&offset={n}") for n in (0, 3, 6))
    assert [len(first), len(second), len(third)] == [3, 3, 1]
    assert {*first, *second, *third} == own
    assert set(page("")) == own  # an app without pages still gets its list
    assert len(page("?limit=0&offset=-5")) == 1
