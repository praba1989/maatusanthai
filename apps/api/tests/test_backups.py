import shutil
from datetime import UTC, datetime

import pytest
from django.conf import settings
from django.core.management import CommandError, call_command
from django.test import override_settings

from core import backups


def test_backup_keys_sort_by_time() -> None:
    early = backups.backup_key(datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC))
    late = backups.backup_key(datetime(2026, 11, 2, 3, 4, 5, tzinfo=UTC))
    assert early.startswith("backups/db/2026/01/02/")
    assert early < late


def test_restore_refuses_the_live_database() -> None:
    with pytest.raises(CommandError, match="live database"):
        call_command("restore_database", "--target-url", settings.DATABASES_URL, "--key", "backups/db/x.dump")


def test_same_database_ignores_credentials() -> None:
    assert backups.same_database("postgres://a:b@db:5432/main", "postgres://c:d@db/main")
    assert not backups.same_database("postgres://a:b@db:5432/main", "postgres://a:b@db:5432/restore_test")


def _pg_dump_matches_server() -> bool:
    """pg_dump must be at least the server's major version."""
    import subprocess

    from django.db import connection

    tool = shutil.which("pg_dump")
    if tool is None:
        return False
    out = subprocess.run([tool, "--version"], capture_output=True, text=True, check=True).stdout  # noqa: S603
    with connection.cursor() as cursor:
        cursor.execute("SHOW server_version_num")
        row = cursor.fetchone()
    server_major = int(str(row[0]) if row else "0") // 10000
    return int(out.split()[-1].split(".")[0]) >= server_major


@pytest.mark.django_db
def test_backup_uploads_to_the_private_bucket() -> None:
    from core.storage import s3_client

    if not _pg_dump_matches_server():
        pytest.skip("pg_dump is missing or older than the server here; the API image has the right one")

    with override_settings(ENVIRONMENT="development"):
        call_command("ensure_buckets", verbosity=0)
    key = backups.create_backup(settings.DATABASES_URL)
    try:
        assert key.startswith(backups.PREFIX)
        s3_client().head_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key)
    finally:
        s3_client().delete_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=key)


def test_alerts_never_include_the_log_message() -> None:
    import logging

    from core.alerts import WebhookAlertHandler

    handler = WebhookAlertHandler("https://alerts.invalid/hook", "staging")
    try:
        raise ValueError("buyer +919876543210 at 11.1,78.2")
    except ValueError:
        import sys

        record = logging.LogRecord(
            "listings", logging.ERROR, __file__, 1, "failed for %s", ("+919876543210",), sys.exc_info()
        )
    text = handler.summary(record)
    assert "ValueError" in text
    assert "9876543210" not in text
    assert "78.2" not in text
