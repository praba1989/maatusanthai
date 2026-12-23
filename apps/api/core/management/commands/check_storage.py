"""Checks the storage set-up end to end: private files need a signed link, public files open plainly."""

import time
import uuid

import requests
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core.storage import s3_client


def plain_url(bucket: str, key: str) -> str:
    """The unsigned address of an object, the way a stranger would try it."""
    endpoint = settings.S3_ENDPOINT.rstrip("/")
    if settings.S3_FORCE_PATH_STYLE:
        return f"{endpoint}/{bucket}/{key}"
    scheme, host = endpoint.split("://", 1)
    return f"{scheme}://{bucket}.{host}/{key}"


class Command(BaseCommand):
    help = "Upload two test files and check who can read them. Removes them afterwards."

    def handle(self, *args: object, **options: object) -> None:
        client = s3_client()
        key = f"healthcheck/{uuid.uuid4().hex}.txt"
        body = b"storage check"
        problems: list[str] = []
        client.put_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key, Body=body, ContentType="text/plain")
        # The same copy the publish task makes.
        if settings.S3_PUBLIC_OBJECT_ACL:
            client.copy_object(
                Bucket=settings.S3_BUCKET_PUBLIC,
                Key=key,
                CopySource={"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key},
                ACL="public-read",
            )
        else:
            client.copy_object(
                Bucket=settings.S3_BUCKET_PUBLIC,
                Key=key,
                CopySource={"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key},
            )
        try:
            time.sleep(1)
            private = requests.get(plain_url(settings.S3_BUCKET_PRIVATE, key), timeout=10)
            if private.status_code < 400:
                problems.append("A private file opened without a signed link. Remove public access from it.")
            signed = client.generate_presigned_url(
                "get_object", Params={"Bucket": settings.S3_BUCKET_PRIVATE, "Key": key}, ExpiresIn=60
            )
            if requests.get(signed, timeout=10).content != body:
                problems.append("A signed link to a private file did not work.")
            base = settings.MEDIA_PUBLIC_BASE_URL or plain_url(settings.S3_BUCKET_PUBLIC, "")
            base = base.rstrip("/")
            public = requests.get(f"{base}/{key}", timeout=10)
            if public.status_code != 200:
                problems.append(f"A published file did not open (HTTP {public.status_code}).")
            listing = requests.get(plain_url(settings.S3_BUCKET_PRIVATE, ""), timeout=10)
            if listing.status_code < 400:
                problems.append("Anyone can list the private bucket.")
        finally:
            client.delete_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key)
            client.delete_object(Bucket=settings.S3_BUCKET_PUBLIC, Key=key)
        if problems:
            raise CommandError("\n".join(problems))
        self.stdout.write(
            self.style.SUCCESS("Storage is correct: private needs a signed link, public opens.")
        )
