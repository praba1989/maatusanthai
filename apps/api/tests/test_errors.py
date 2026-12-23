from collections.abc import Iterator

import msgspec
import pytest
from django_bolt import BoltAPI
from django_bolt.testing import TestClient

from core.errors import ApiError, format_error


class Item(msgspec.Struct):
    name: str
    price_paise: int


@pytest.fixture
def client() -> Iterator[TestClient]:
    api = BoltAPI(error_formatter=format_error)

    @api.post("/items")
    async def create_item(item: Item) -> dict[str, str]:
        return {"name": item.name}

    @api.get("/rule")
    async def broken_rule() -> dict[str, str]:
        raise ApiError(409, "listing_not_editable", "This post cannot be edited now", {"state": "sold"})

    with TestClient(api, raise_server_exceptions=False) as test_client:
        yield test_client


def test_business_error_uses_the_shared_format(client: TestClient) -> None:
    response = client.get("/rule")

    assert response.status_code == 409
    assert response.json() == {
        "code": "listing_not_editable",
        "message": "This post cannot be edited now",
        "details": {"state": "sold"},
    }


def test_validation_error_lists_fields(client: TestClient) -> None:
    response = client.post("/items", json={"name": "Kangayam bull", "price_paise": "lots"})

    assert response.status_code == 422
    body = response.json()
    assert set(body) == {"code", "message", "details"}
    assert body["details"]["fields"][0]["loc"][-1] == "price_paise"


def test_unknown_route_is_404_in_the_shared_format(client: TestClient) -> None:
    response = client.get("/nothing-here")

    assert response.status_code == 404
    assert set(response.json()) == {"code", "message", "details"}
