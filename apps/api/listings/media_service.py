"""Signed uploads, upload checks and publishing of processed files."""

import uuid

from botocore.exceptions import ClientError
from django.conf import settings
from django.db import transaction

from accounts.models import User
from billing.models import AppSettings
from core.errors import ApiError
from core.storage import s3_client
from listings import service
from listings.media_rules import RULES, SIGNED_VIEW_SECONDS, UPLOAD_URL_SECONDS, sniff
from listings.models import EditStatus, Listing, ListingEdit, ListingMedia, MediaKind, MediaStatus


def create_upload(
    user: User, listing_id: int, kind: str, content_type: str, size_bytes: int
) -> tuple[ListingMedia, str]:
    rule = RULES.get(kind)
    if rule is None or content_type not in rule.content_types:
        raise ApiError(400, "file_type_not_allowed", "This kind of file is not allowed", {"kind": kind})
    if size_bytes <= 0 or size_bytes > rule.max_bytes:
        raise ApiError(400, "file_too_large", "The file is too large", {"max_bytes": rule.max_bytes})
    if kind == MediaKind.VIDEO and not AppSettings.load().videos_on:
        raise ApiError(409, "videos_off", "Videos cannot be added now")
    with transaction.atomic():
        listing = service.lock_own(user, listing_id)
        edit = service.edit_draft_for_media(listing)
        existing = ListingMedia.objects.filter(listing=listing, kind=kind).exclude(status=MediaStatus.FAILED)
        visible = existing.filter(edit__isnull=True).exclude(pk__in=_pending_removals(edit)).count()
        added = existing.filter(edit=edit).count() if edit else 0
        if visible + added >= rule.max_count:
            raise ApiError(
                409, "too_many_files", "You cannot add more files of this kind", {"max": rule.max_count}
            )
        key = f"originals/{listing.pk}/{uuid.uuid4().hex}.{rule.content_types[content_type]}"
        media = ListingMedia.objects.create(
            listing=listing,
            edit=edit,
            kind=kind,
            original_key=key,
            content_type=content_type,
            size_bytes=size_bytes,
        )
    url = s3_client().generate_presigned_url(
        "put_object",
        Params={"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key, "ContentType": content_type},
        ExpiresIn=UPLOAD_URL_SECONDS,
    )
    return media, url


def _pending_removals(edit: ListingEdit | None) -> list[int]:
    if edit is None:
        return []
    return list(edit.data.get("remove_media_ids", []))


def _reject(media: ListingMedia, code: str, message: str) -> ApiError:
    delete_objects_later([media.original_key])
    media.status = MediaStatus.FAILED
    media.save(update_fields=["status"])
    return ApiError(400, code, message)


def complete_upload(user: User, media_id: int) -> ListingMedia:
    """Checks the real size and type of the uploaded file, then starts processing."""
    media = ListingMedia.objects.select_related("listing").filter(pk=media_id, listing__seller=user).first()
    if media is None:
        raise ApiError(404, "not_found", "File not found")
    if media.status != MediaStatus.UPLOADING:
        return media  # completing twice is fine
    rule = RULES[media.kind]
    client = s3_client()
    try:
        head = client.head_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=media.original_key)
        first = client.get_object(
            Bucket=settings.S3_BUCKET_PRIVATE, Key=media.original_key, Range="bytes=0-63"
        )
        start = first["Body"].read()
    except ClientError as exc:
        raise ApiError(409, "upload_missing", "The file has not been uploaded yet") from exc
    size = int(head["ContentLength"])
    if size > rule.max_bytes:
        raise _reject(media, "file_too_large", "The file is too large")
    real_type = sniff(start)
    if (
        real_type is None
        or real_type not in rule.content_types
        or rule.content_types[real_type] != rule.content_types.get(media.content_type)
    ):
        raise _reject(
            media,
            "file_type_not_allowed",
            "This file is not a real photo, video or document of the allowed type",
        )
    media.size_bytes = size
    media.content_type = real_type
    media.status = MediaStatus.PROCESSING if media.kind != MediaKind.DOCUMENT else MediaStatus.READY
    media.save(update_fields=["size_bytes", "content_type", "status"])
    if media.kind != MediaKind.DOCUMENT:
        from listings import tasks

        transaction.on_commit(lambda: tasks.process_media.delay(media.pk))
    return media


def public_url(key: str) -> str:
    return f"{settings.MEDIA_PUBLIC_BASE_URL.rstrip('/')}/{key}"


def signed_view_url(key: str) -> str:
    """A short-lived link to a private file, for admins and for the seller's own pending files."""
    return s3_client().generate_presigned_url(
        "get_object", Params={"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key}, ExpiresIn=SIGNED_VIEW_SECONDS
    )


def processed_keys(media: ListingMedia) -> list[str]:
    keys = list(media.processed.get("sizes", {}).values())
    for extra in ("video", "poster"):
        if media.processed.get(extra):
            keys.append(media.processed[extra])
    return keys


def publish_later(listing_id: int) -> None:
    from listings import tasks

    tasks.publish_listing_media.delay(listing_id)


def unpublish_later(listing_id: int) -> None:
    from listings import tasks

    tasks.unpublish_listing_media.delay(listing_id)


def delete_objects_later(keys: list[str], bucket: str | None = None) -> None:
    if not keys:
        return
    from listings import tasks

    transaction.on_commit(lambda: tasks.delete_objects.delay(keys, bucket or settings.S3_BUCKET_PRIVATE))


def visible_media(listing: Listing) -> list[ListingMedia]:
    return list(
        ListingMedia.objects.filter(listing=listing, edit__isnull=True).exclude(status=MediaStatus.FAILED)
    )


def edit_media(listing: Listing) -> list[ListingMedia]:
    return list(
        ListingMedia.objects.filter(
            listing=listing, edit__status__in=[EditStatus.DRAFT, EditStatus.PENDING]
        ).exclude(status=MediaStatus.FAILED)
    )


def delete_media_rows(rows: list[ListingMedia]) -> None:
    """Deletes media rows and, after the transaction, their stored files in both buckets."""
    private: list[str] = []
    public: list[str] = []
    for media in rows:
        private.append(media.original_key)
        private.extend(processed_keys(media))
        if media.processed.get("public"):
            public.extend(processed_keys(media))
        media.delete()
    delete_objects_later(private, settings.S3_BUCKET_PRIVATE)
    delete_objects_later(public, settings.S3_BUCKET_PUBLIC)
