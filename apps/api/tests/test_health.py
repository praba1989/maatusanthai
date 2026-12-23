import pytest
from django.core.management import call_command
from django.test import override_settings
from django_bolt.testing import TestClient

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def buckets(settings: object) -> None:
    with override_settings(ENVIRONMENT="development"):
        call_command("ensure_buckets")


def test_health_reports_every_service(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "healthy"
    assert set(body["checks"]) == {"check_database", "check_redis", "check_storage"}
    assert all(check["healthy"] for check in body["checks"].values())


def test_health_is_503_when_redis_is_down(client: TestClient) -> None:
    with override_settings(REDIS_URL="redis://127.0.0.1:1"):
        response = client.get("/health")

    assert response.status_code == 503
    body = response.json()
    assert body["checks"]["check_redis"]["healthy"] is False
    assert body["checks"]["check_database"]["healthy"] is True
