import io
from collections.abc import Callable

import httpx
import pytest
from django.conf import settings
from django.core.management import call_command
from django.test import override_settings
from django_bolt.testing import TestClient
from PIL import Image

from core.storage import s3_client
from listings import tasks
from listings.media_rules import RULES, KindRule
from listings.models import Listing, ListingMedia
from tests import factories as f
from tests.conftest import Session

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def buckets() -> None:
    with override_settings(ENVIRONMENT="development"):
        call_command("ensure_buckets", verbosity=0)


def jpeg_with_gps() -> bytes:
    image = Image.new("RGB", (2000, 1500), (90, 140, 60))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # Make
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    gps[2] = (11.0, 20.0, 30.0)
    gps[3] = "E"
    gps[4] = (77.0, 30.0, 15.0)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", exif=exif)
    return buffer.getvalue()


def own_draft(session: Session) -> Listing:
    from accounts.models import User

    item = f.listing(seller=User.objects.get(pk=session.user_id))
    ListingMedia.objects.filter(listing=item).delete()
    return item


def upload(
    client: TestClient, session: Session, item: Listing, kind: str, content_type: str, body: bytes
) -> int:
    response = client.post(
        "/media/upload-url",
        headers=session.headers,
        json={"listing_id": item.pk, "kind": kind, "content_type": content_type, "size_bytes": len(body)},
    )
    assert response.status_code == 200, response.text
    data = response.json()
    put = httpx.put(data["upload_url"], content=body, headers=data["headers"], timeout=30)
    assert put.status_code == 200, put.text
    media_id: int = data["media_id"]
    return media_id


def test_photo_is_processed_without_gps_or_other_metadata(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876511111")
    item = own_draft(session)
    original = jpeg_with_gps()
    with Image.open(io.BytesIO(original)) as check:
        assert check.getexif().get_ifd(0x8825)  # the test photo really has GPS

    media_id = upload(client, session, item, "photo", "image/jpeg", original)
    done = client.post("/media/complete", headers=session.headers, json={"media_id": media_id})
    assert done.status_code == 200 and done.json()["status"] == "processing"

    tasks.process_media(media_id)
    media = ListingMedia.objects.get(pk=media_id)
    assert media.status == "ready"
    assert set(media.processed["sizes"]) == {"320", "800", "1600"}
    for width, key in media.processed["sizes"].items():
        data = s3_client().get_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key)["Body"].read()
        with Image.open(io.BytesIO(data)) as processed:
            assert processed.width == min(int(width), 2000)
            assert len(processed.getexif()) == 0
            assert "exif" not in processed.info
        assert b"PhoneMaker" not in data

    tasks.process_media(media_id)  # running twice changes nothing
    assert ListingMedia.objects.get(pk=media_id).processed == media.processed


def test_wrong_real_file_type_is_refused_after_upload(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876511112")
    item = own_draft(session)
    media_id = upload(
        client, session, item, "photo", "image/jpeg", b"%PDF-1.7 not a photo at all" + b"0" * 200
    )
    response = client.post("/media/complete", headers=session.headers, json={"media_id": media_id})
    assert response.status_code == 400
    assert response.json()["code"] == "file_type_not_allowed"
    assert ListingMedia.objects.get(pk=media_id).status == "failed"


def test_oversized_file_is_refused_after_upload(
    client: TestClient, seeded: None, login: Callable[[str], Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    session = login("9876511113")
    item = own_draft(session)
    body = jpeg_with_gps()
    # Ask for an upload link with a small size, then upload a bigger file with a smaller limit in force.
    monkeypatch.setitem(RULES, "photo", KindRule(len(body) - 1, 10, RULES["photo"].content_types))
    response = client.post(
        "/media/upload-url",
        headers=session.headers,
        json={"listing_id": item.pk, "kind": "photo", "content_type": "image/jpeg", "size_bytes": 100},
    )
    data = response.json()
    assert httpx.put(data["upload_url"], content=body, headers=data["headers"], timeout=30).status_code == 200
    done = client.post("/media/complete", headers=session.headers, json={"media_id": data["media_id"]})
    assert done.status_code == 400
    assert done.json()["code"] == "file_too_large"


def test_upload_link_refuses_types_and_sizes_up_front(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876511114")
    item = own_draft(session)
    bad_type = client.post(
        "/media/upload-url",
        headers=session.headers,
        json={"listing_id": item.pk, "kind": "photo", "content_type": "image/gif", "size_bytes": 100},
    )
    assert bad_type.json()["code"] == "file_type_not_allowed"
    too_big = client.post(
        "/media/upload-url",
        headers=session.headers,
        json={
            "listing_id": item.pk,
            "kind": "video",
            "content_type": "video/mp4",
            "size_bytes": 101 * 1024 * 1024,
        },
    )
    assert too_big.json()["code"] == "file_too_large"


def test_upload_link_only_works_for_the_declared_content_type(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    session = login("9876511115")
    item = own_draft(session)
    response = client.post(
        "/media/upload-url",
        headers=session.headers,
        json={"listing_id": item.pk, "kind": "photo", "content_type": "image/jpeg", "size_bytes": 10},
    )
    url = response.json()["upload_url"]
    wrong = httpx.put(url, content=b"x" * 10, headers={"Content-Type": "text/html"}, timeout=30)
    assert wrong.status_code == 403


def test_someone_else_cannot_upload_to_my_post(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    owner = login("9876511116")
    item = own_draft(owner)
    other = login("9876511117")
    response = client.post(
        "/media/upload-url",
        headers=other.headers,
        json={"listing_id": item.pk, "kind": "photo", "content_type": "image/jpeg", "size_bytes": 100},
    )
    assert response.status_code == 404


def test_new_photos_of_a_live_post_wait_in_the_edit(
    client: TestClient, seeded: None, login: Callable[[str], Session]
) -> None:
    from accounts.models import User

    session = login("9876511118")
    item = f.listing(seller=User.objects.get(pk=session.user_id), status="live")
    media_id = upload(client, session, item, "photo", "image/jpeg", jpeg_with_gps())
    assert ListingMedia.objects.get(pk=media_id).edit_id is not None


@pytest.mark.skipif(
    tasks._ffmpeg() is None, reason="ffmpeg is not installed here (CI and the worker image have it)"
)
def test_video_is_compressed_to_720p_and_long_videos_are_refused(
    client: TestClient, seeded: None, login: Callable[[str], Session], tmp_path: object
) -> None:
    import subprocess
    from pathlib import Path

    ffmpeg = tasks._ffmpeg()
    assert ffmpeg is not None
    session = login("9876511119")
    item = own_draft(session)

    def make_video(seconds: int) -> bytes:
        out = Path(str(tmp_path)) / f"v{seconds}.mp4"
        subprocess.run(  # noqa: S603
            [
                ffmpeg[0],
                "-y",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                f"testsrc=size=1920x1080:rate=10:duration={seconds}",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                str(out),
            ],
            check=True,
        )
        return out.read_bytes()

    short_id = upload(client, session, item, "video", "video/mp4", make_video(3))
    client.post("/media/complete", headers=session.headers, json={"media_id": short_id})
    tasks.process_media(short_id)
    media = ListingMedia.objects.get(pk=short_id)
    assert media.status == "ready" and media.processed["video"].endswith("720.mp4")

    ListingMedia.objects.filter(pk=short_id).delete()
    long_id = upload(client, session, item, "video", "video/mp4", make_video(65))
    client.post("/media/complete", headers=session.headers, json={"media_id": long_id})
    tasks.process_media(long_id)
    media = ListingMedia.objects.get(pk=long_id)
    assert media.status == "failed" and media.processed["error"] == "video_too_long"
