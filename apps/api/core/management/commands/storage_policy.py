"""Makes only the public bucket readable by anyone, with a bucket policy. The private bucket gets none."""

import json

from django.conf import settings
from django.core.management.base import BaseCommand, CommandParser


def public_read_policy(bucket: str) -> str:
    return json.dumps(
        {
            "Version": "2012-10-17",
            "Statement": [
                {
                    "Sid": "PublicReadProcessedMedia",
                    "Effect": "Allow",
                    "Principal": "*",
                    "Action": ["s3:GetObject"],
                    "Resource": [f"arn:aws:s3:::{bucket}/*"],
                }
            ],
        }
    )


class Command(BaseCommand):
    help = "Print, or with --apply set, the read-only policy for the public bucket."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--apply", action="store_true", help="Set the policy on the public bucket")

    def handle(self, *args: object, **options: object) -> None:
        policy = public_read_policy(settings.S3_BUCKET_PUBLIC)
        if not options["apply"]:
            self.stdout.write(policy)
            return
        from core.storage import s3_client

        s3_client().put_bucket_policy(Bucket=settings.S3_BUCKET_PUBLIC, Policy=policy)
        self.stdout.write(self.style.SUCCESS(f"Public read policy set on {settings.S3_BUCKET_PUBLIC}"))
