import getpass
import io
from collections.abc import Callable, Iterator
from datetime import timedelta

import pytest
from django.core.management import CommandError, call_command
from django.utils import timezone
from django_bolt.testing import TestClient

from accounts.models import AuditLog, OtpRequest, User
from core import demo_data
from listings import service as listing_service
from listings import tasks as media_tasks
from listings.models import Listing
from marketplace.models import Enquiry
from notifications import tasks as notification_tasks
from notifications.models import Notification, NotificationSettings
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db

PHONE = "9876543210"
Run = Callable[..., None]


@pytest.fixture
def run(monkeypatch: pytest.MonkeyPatch) -> Run:
    def start(phone: str, pin: str, again: str | None = None) -> None:
        typed: Iterator[str] = iter([pin, pin if again is None else again])
        monkeypatch.setattr("builtins.input", lambda _prompt: phone)
        monkeypatch.setattr(getpass, "getpass", lambda _prompt: next(typed))
        call_command("create_demo_account")

    return start


def login(client: TestClient, pin: str) -> int:
    return client.post("/auth/pin/login", json={"phone": PHONE, "pin": pin}).status_code


class MemoryStorage:
    """Keeps files in memory. The real storage is tested in test_media.py."""

    def __init__(self) -> None:
        self.files: dict[tuple[str, str], bytes] = {}

    def put_object(self, Bucket: str, Key: str, Body: bytes, **_: str) -> None:
        self.files[Bucket, Key] = Body

    def get_object(self, Bucket: str, Key: str) -> dict[str, io.BytesIO]:
        return {"Body": io.BytesIO(self.files[Bucket, Key])}

    def copy_object(self, Bucket: str, Key: str, CopySource: dict[str, str], **_: str) -> None:
        self.files[Bucket, Key] = self.files[CopySource["Bucket"], CopySource["Key"]]


@pytest.fixture(autouse=True)
def storage(monkeypatch: pytest.MonkeyPatch) -> MemoryStorage:
    memory = MemoryStorage()
    monkeypatch.setattr(demo_data, "s3_client", lambda: memory)
    monkeypatch.setattr(media_tasks, "s3_client", lambda: memory)
    return memory


def test_the_reviewer_logs_in_without_a_code_and_a_second_run_unlocks_the_account(
    client: TestClient, seeded: None, run: Run, capsys: pytest.CaptureFixture[str]
) -> None:
    run(PHONE, "2580")
    asked = client.post("/auth/otp/request", json={"phone": PHONE}).json()
    assert asked["login_with"] == "pin"
    body = client.post("/auth/pin/login", json={"phone": PHONE, "pin": "2580"}).json()
    assert body["user"]["name"] == "Demo account"
    assert body["user"]["language"] == "en"
    assert body["user"]["profile_complete"] is True
    assert not OtpRequest.objects.exists()

    for _ in range(5):
        login(client, "0000")
    assert login(client, "2580") == 429
    run(PHONE, "7391")
    assert (login(client, "7391"), login(client, "2580")) == (200, 400)
    assert User.objects.filter(name="Demo account").count() == 1
    assert Listing.objects.count() == 7  # the second run adds no second copy

    shown = capsys.readouterr().out + str(list(AuditLog.objects.values_list("data", flat=True)))
    assert PHONE not in shown and "2580" not in shown and "7391" not in shown


def test_a_real_account_is_never_taken_over(client: TestClient, seeded: None, run: Run) -> None:
    real = f.user()
    User.objects.filter(pk=real.pk).update(phone=f"+91{PHONE}")
    with pytest.raises(CommandError, match="normal account"):
        run(PHONE, "2580")
    real.refresh_from_db()
    assert real.name != "Demo account" and real.pin_hash == ""


@pytest.mark.parametrize(
    ("phone", "pin", "again"),
    [("123", "2580", None), (PHONE, "1234", None), (PHONE, "25", None), (PHONE, "2580", "2581")],
)
def test_bad_input_creates_nothing(seeded: None, run: Run, phone: str, pin: str, again: str | None) -> None:
    with pytest.raises(CommandError):
        run(phone, pin, again)
    assert not User.objects.exists()


def test_the_demo_account_and_real_users_never_see_each_others_posts(
    client: TestClient,
    seeded: None,
    run: Run,
    login: Callable[[str], Session],
    staff_login: Callable[[str], Session],
) -> None:
    run(PHONE, "2580")
    body = client.post("/auth/pin/login", json={"phone": PHONE, "pin": "2580"}).json()
    demo = {"Authorization": f"Bearer {body['tokens']['access_token']}"}
    real = login("9876500011").headers
    animal = f.listing(
        status="live", first_live_at=timezone.now(), expires_at=timezone.now() + timedelta(days=9)
    )
    f.ready_photo(animal)
    demo_ids = set(Listing.objects.filter(seller__is_demo=True).values_list("pk", flat=True))

    def ids(path: str, headers: dict[str, str]) -> set[int]:
        return {row["id"] for row in client.get(path, headers=headers).json()["items"]}

    assert ids("/listings", demo) == demo_ids and len(demo_ids) == 7
    assert ids("/listings", real) == ids("/public/animals", {}) == {animal.pk}
    assert [row["id"] for row in client.get("/public/sitemap").json()] == [animal.pk]

    sample = Listing.objects.filter(seller__name="Demo seller Kumar").order_by("pk")[0]
    for headers, hidden in ((demo, animal), (real, sample)):
        calls = [
            client.get(f"/listings/{hidden.pk}", headers=headers),
            client.post(f"/listings/{hidden.pk}/favourite", headers=headers),
            client.post(f"/listings/{hidden.pk}/enquiries", headers=headers, json={"kind": "visit"}),
            client.post(
                f"/listings/{hidden.pk}/report", headers=headers, json={"reason": "fake", "note": ""}
            ),
            client.post(
                f"/sellers/{hidden.seller_id}/unlock", headers=headers, json={"listing_id": hidden.pk}
            ),
        ]
        assert [c.status_code for c in calls] == [404] * 5
    assert client.get(f"/public/animals/{sample.pk}").status_code == 404

    detail = client.get(f"/listings/{sample.pk}", headers=demo).json()
    assert detail["photos"], "the sample photo is published"
    contact = client.post(f"/sellers/{sample.seller_id}/unlock", headers=demo, json={"listing_id": sample.pk})
    assert contact.json()["phone"] == "+910001000001"
    assert client.post("/auth/otp/request", json={"phone": "+910001000001"}).status_code == 400

    visit = Enquiry.objects.get()
    assert client.post(f"/enquiries/{visit.pk}/accept", headers=demo).status_code == 200

    numbers = client.get("/admin/metrics", headers=staff_login("super_admin").headers).json()
    assert (numbers["posts_approved"], numbers["contacts"], numbers["enquiries"]) == (1, 0, 0)
    assert numbers["new_users"] == User.objects.filter(is_demo=False).count()


def test_the_samples_stay_and_alert_nobody(client: TestClient, seeded: None, run: Run) -> None:
    run(PHONE, "2580")
    demo = User.objects.get(name="Demo account")
    sample = Listing.objects.filter(seller=demo).get()
    kind = sample.animal_type.code
    real = f.user()
    User.objects.filter(pk=real.pk).update(district=sample.district)
    for user in (demo, real):
        NotificationSettings.objects.create(user=user, animal_type_codes=[kind])
    other = f.listing(
        status="live",
        first_live_at=timezone.now(),
        expires_at=timezone.now() + timedelta(days=30),
        animal_type=sample.animal_type,
    )
    Listing.objects.filter(pk=other.pk).update(district=sample.district)
    for listing_id in Listing.objects.filter(seller__is_demo=True).values_list("pk", flat=True):
        notification_tasks.match_new_listing(listing_id)
    assert not Notification.objects.filter(kind="new_listing").exists()
    notification_tasks.match_new_listing(other.pk)
    assert Notification.objects.get(kind="new_listing").user_id == real.pk

    year = timezone.now() + timedelta(days=365)
    listing_service.ask_still_for_sale(year)
    listing_service.run_expiry(year)
    assert Listing.objects.filter(seller__is_demo=True, status="live", asked_at=None).count() == 6
    other.refresh_from_db()
    assert other.status != "live"
