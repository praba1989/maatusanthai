"""Creates the two storage buckets if they are missing. For local development only."""

from botocore.exceptions import ClientError
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core.storage import bucket_names, s3_client


class Command(BaseCommand):
    help = "Create the public and private buckets in the local S3-compatible store."

    def handle(self, *args: object, **options: object) -> None:
        if settings.ENVIRONMENT != "development":
            raise CommandError("ensure_buckets runs only when NODE_ENV=development.")
        client = s3_client()
        for name in bucket_names():
            try:
                client.head_bucket(Bucket=name)
                self.stdout.write(f"Bucket {name} exists")
            except ClientError:
                client.create_bucket(Bucket=name)
                self.stdout.write(self.style.SUCCESS(f"Created bucket {name}"))
