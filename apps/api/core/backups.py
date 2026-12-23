"""Database backups: pg_dump into the private bucket, and restore into a separate database."""

import os
import shutil
import subprocess
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import unquote, urlparse

from django.conf import settings

from core.storage import s3_client

PREFIX = "backups/db/"
KEEP_DAYS = 30


def _pg_env(url: str) -> tuple[list[str], dict[str, str]]:
    """Connection flags for pg tools. The password goes in the environment, never on the command line."""
    parsed = urlparse(url)
    args = [
        "--host",
        parsed.hostname or "localhost",
        "--port",
        str(parsed.port or 5432),
        "--username",
        unquote(parsed.username or ""),
        "--dbname",
        parsed.path.lstrip("/"),
    ]
    env = {**os.environ, "PGPASSWORD": unquote(parsed.password or "")}
    return args, env


def _tool(name: str) -> str:
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"{name} is not installed (it is in the API image)")
    return path


def backup_key(now: datetime) -> str:
    return f"{PREFIX}{now:%Y/%m/%d}/maatusanthai-{now:%Y%m%dT%H%M%SZ}.dump"


def create_backup(database_url: str) -> str:
    """Dumps the database in pg_dump's compressed format and uploads it. Returns the object key."""
    args, env = _pg_env(database_url)
    key = backup_key(datetime.now(UTC))
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "db.dump"
        subprocess.run(  # noqa: S603 - fixed tool and flags, no shell
            [_tool("pg_dump"), *args, "--format=custom", "--no-owner", "--file", str(path)],
            env=env,
            check=True,
        )
        s3_client().upload_file(str(path), settings.S3_BUCKET_PRIVATE, key)
    return key


def latest_backup() -> str | None:
    paginator = s3_client().get_paginator("list_objects_v2")
    keys = [
        obj["Key"]
        for page in paginator.paginate(Bucket=settings.S3_BUCKET_PRIVATE, Prefix=PREFIX)
        for obj in page.get("Contents", [])
        if "Key" in obj
    ]
    return max(keys) if keys else None


def delete_old_backups(now: datetime, keep_days: int = KEEP_DAYS) -> int:
    client = s3_client()
    cutoff = now - timedelta(days=keep_days)
    removed = 0
    for page in client.get_paginator("list_objects_v2").paginate(
        Bucket=settings.S3_BUCKET_PRIVATE, Prefix=PREFIX
    ):
        for obj in page.get("Contents", []):
            if "Key" in obj and "LastModified" in obj and obj["LastModified"] < cutoff:
                client.delete_object(Bucket=settings.S3_BUCKET_PRIVATE, Key=obj["Key"])
                removed += 1
    return removed


def same_database(a: str, b: str) -> bool:
    pa, pb = urlparse(a), urlparse(b)
    return (pa.hostname, pa.port or 5432, pa.path) == (pb.hostname, pb.port or 5432, pb.path)


def restore_backup(key: str, target_url: str) -> None:
    """Restores a backup into target_url, replacing what is there. Never the live database."""
    if same_database(target_url, settings.DATABASES_URL):
        raise ValueError("Refusing to restore over the live database. Restore into a new database first.")
    args, env = _pg_env(target_url)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "db.dump"
        s3_client().download_file(settings.S3_BUCKET_PRIVATE, key, str(path))
        subprocess.run(  # noqa: S603 - fixed tool and flags, no shell
            [
                _tool("pg_restore"),
                *args,
                "--clean",
                "--if-exists",
                "--no-owner",
                "--exit-on-error",
                str(path),
            ],
            env=env,
            check=True,
        )
