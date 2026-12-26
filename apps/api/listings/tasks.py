"""Worker jobs for media and post expiry. Every job is safe to run twice."""

import io
import logging
import shutil
import subprocess
import tempfile
from datetime import timedelta
from pathlib import Path
from typing import TYPE_CHECKING

from botocore.exceptions import ClientError
from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps

from core.storage import s3_client
from listings import media_service, service
from listings.media_rules import MAX_VIDEO_SECONDS, PHOTO_WIDTHS, STALE_UPLOAD_HOURS
from listings.models import Listing, ListingMedia, ListingStatus, MediaKind, MediaStatus

if TYPE_CHECKING:
    from mypy_boto3_s3.type_defs import CopySourceTypeDef

log = logging.getLogger(__name__)

Image.MAX_IMAGE_PIXELS = 60_000_000  # refuse decompression bombs


def _download(key: str) -> bytes:
    return bytes(s3_client().get_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key)["Body"].read())


def _upload(key: str, data: bytes, content_type: str, bucket: str | None = None) -> None:
    s3_client().put_object(
        Bucket=bucket or settings.S3_BUCKET_PRIVATE, Key=key, Body=data, ContentType=content_type
    )


def _fail(media: ListingMedia, reason: str) -> None:
    media.status = MediaStatus.FAILED
    media.processed = {**media.processed, "error": reason}
    media.save(update_fields=["status", "processed"])


def make_photo_sizes(original: bytes) -> dict[int, bytes]:
    """JPEG copies at each width. Re-encoding drops all metadata, including GPS."""
    with Image.open(io.BytesIO(original)) as image:
        image.load()
        upright = ImageOps.exif_transpose(image).convert("RGB")
    sizes: dict[int, bytes] = {}
    for width in PHOTO_WIDTHS:
        copy = upright.copy()
        if copy.width > width:
            copy.thumbnail((width, width * 10), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        copy.save(buffer, format="JPEG", quality=82, optimize=True, progressive=True)
        sizes[width] = buffer.getvalue()
    return sizes


def _process_photo(media: ListingMedia) -> None:
    try:
        sizes = make_photo_sizes(_download(media.original_key))
    except (OSError, Image.DecompressionBombError, ValueError):
        _fail(media, "not_a_valid_image")
        return
    base = f"processed/{media.listing_id}/{media.pk}"
    keys: dict[str, str] = {}
    for width, data in sizes.items():
        key = f"{base}/{width}.jpg"
        _upload(key, data, "image/jpeg")
        keys[str(width)] = key
    media.processed = {"sizes": keys, "public": False}
    media.status = MediaStatus.READY
    media.save(update_fields=["processed", "status"])


def _ffmpeg() -> tuple[str, str] | None:
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    return (ffmpeg, ffprobe) if ffmpeg and ffprobe else None


def _process_video(media: ListingMedia) -> None:
    tools = _ffmpeg()
    if tools is None:
        raise RuntimeError("ffmpeg and ffprobe must be installed on the worker")
    ffmpeg, ffprobe = tools
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "in"
        source.write_bytes(_download(media.original_key))
        probe = subprocess.run(  # noqa: S603
            [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(source)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        try:
            duration = float(probe.stdout.strip())
        except ValueError:
            _fail(media, "not_a_valid_video")
            return
        if duration > MAX_VIDEO_SECONDS + 0.5:
            _fail(media, "video_too_long")
            return
        out, poster = Path(tmp) / "720.mp4", Path(tmp) / "poster.jpg"
        result = subprocess.run(  # noqa: S603
            [
                ffmpeg,
                "-y",
                "-v",
                "error",
                "-i",
                str(source),
                "-map_metadata",
                "-1",
                "-vf",
                "scale=-2:'min(720,ih)'",
                "-pix_fmt",
                "yuv420p",  # HDR videos of newer phones would not play on many low-cost phones
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "26",
                "-c:a",
                "aac",
                "-b:a",
                "96k",
                "-movflags",
                "+faststart",
                str(out),
            ],
            capture_output=True,
            timeout=600,
            check=False,
        )
        if result.returncode != 0:
            _fail(media, "not_a_valid_video")
            return
        subprocess.run(  # noqa: S603
            [
                ffmpeg,
                "-y",
                "-v",
                "error",
                "-i",
                str(out),
                "-frames:v",
                "1",
                "-map_metadata",
                "-1",
                str(poster),
            ],
            capture_output=True,
            timeout=120,
            check=False,
        )
        base = f"processed/{media.listing_id}/{media.pk}"
        _upload(f"{base}/720.mp4", out.read_bytes(), "video/mp4")
        processed: dict[str, object] = {"video": f"{base}/720.mp4", "public": False}
        if poster.exists():
            _upload(f"{base}/poster.jpg", poster.read_bytes(), "image/jpeg")
            processed["poster"] = f"{base}/poster.jpg"
    media.duration_seconds = round(duration)
    media.processed = processed
    media.status = MediaStatus.READY
    media.save(update_fields=["duration_seconds", "processed", "status"])


@shared_task(
    name="listings.process_media",
    autoretry_for=(ClientError, RuntimeError),
    retry_backoff=True,
    max_retries=5,
)
def process_media(media_id: int) -> None:
    media = ListingMedia.objects.filter(pk=media_id).first()
    if media is None or media.status != MediaStatus.PROCESSING:
        return  # deleted, or already done
    if media.kind == MediaKind.PHOTO:
        _process_photo(media)
    elif media.kind == MediaKind.VIDEO:
        _process_video(media)
    if media.status == MediaStatus.READY and media.edit_id is None:
        listing_status = Listing.objects.filter(pk=media.listing_id).values_list("status", flat=True).first()
        if listing_status == "live":
            publish_listing_media.delay(media.listing_id)


@shared_task(
    name="listings.publish_listing_media", autoretry_for=(ClientError,), retry_backoff=True, max_retries=5
)
def publish_listing_media(listing_id: int) -> None:
    """Copies processed photos and videos of a live post to the public bucket."""
    client = s3_client()
    for media in ListingMedia.objects.filter(
        listing_id=listing_id,
        edit__isnull=True,
        status=MediaStatus.READY,
        kind__in=[MediaKind.PHOTO, MediaKind.VIDEO],
    ):
        for key in media_service.processed_keys(media):
            source: CopySourceTypeDef = {"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key}
            public = settings.S3_BUCKET_PUBLIC
            if settings.S3_PUBLIC_OBJECT_ACL:
                client.copy_object(Bucket=public, Key=key, CopySource=source, ACL="public-read")
            else:
                # Cloudflare R2 has no object ACLs; public access is set on the bucket itself.
                client.copy_object(Bucket=public, Key=key, CopySource=source)
        if not media.processed.get("public"):
            media.processed = {**media.processed, "public": True}
            media.save(update_fields=["processed"])


@shared_task(
    name="listings.unpublish_listing_media", autoretry_for=(ClientError,), retry_backoff=True, max_retries=5
)
def unpublish_listing_media(listing_id: int) -> None:
    keys: list[str] = []
    for media in ListingMedia.objects.filter(listing_id=listing_id):
        if media.processed.get("public"):
            keys.extend(media_service.processed_keys(media))
            media.processed = {**media.processed, "public": False}
            media.save(update_fields=["processed"])
    if keys:
        delete_objects(keys, settings.S3_BUCKET_PUBLIC)


@shared_task(name="listings.delete_objects", autoretry_for=(ClientError,), retry_backoff=True, max_retries=5)
def delete_objects(keys: list[str], bucket: str) -> None:
    client = s3_client()
    for start in range(0, len(keys), 1000):
        chunk = keys[start : start + 1000]
        client.delete_objects(Bucket=bucket, Delete={"Objects": [{"Key": k} for k in chunk], "Quiet": True})


@shared_task(name="listings.cleanup_stale_uploads")
def cleanup_stale_uploads() -> int:
    """Removes uploads that were never completed, after 24 hours."""
    cutoff = timezone.now() - timedelta(hours=STALE_UPLOAD_HOURS)
    stale = list(
        ListingMedia.objects.filter(
            status__in=[MediaStatus.UPLOADING, MediaStatus.FAILED], created_at__lt=cutoff
        )
    )
    with transaction.atomic():
        media_service.delete_media_rows(stale)
    return len(stale)


@shared_task(name="listings.cleanup_ended_posts")
def cleanup_ended_posts() -> int:
    """Every Sunday night: deletes all files of sold and removed posts. The post's text stays as history."""
    ended = ListingMedia.objects.filter(listing__status__in=[ListingStatus.SOLD, ListingStatus.REMOVED])
    deleted = 0
    while rows := list(ended.order_by("pk")[:500]):
        with transaction.atomic():
            media_service.delete_media_rows(rows)
        deleted += len(rows)
    return deleted


@shared_task(name="listings.run_expiry")
def run_expiry() -> dict[str, int]:
    return service.run_expiry()


@shared_task(name="listings.ask_still_for_sale")
def ask_still_for_sale() -> dict[str, int]:
    return service.ask_still_for_sale()
