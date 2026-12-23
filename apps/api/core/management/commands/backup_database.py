"""Daily backup: run from cron on the server (see docs/runbook.md)."""

from datetime import UTC, datetime

from django.conf import settings
from django.core.management.base import BaseCommand

from core import backups


class Command(BaseCommand):
    help = "Back up the database to the private bucket and delete backups older than 30 days."

    def handle(self, *args: object, **options: object) -> None:
        key = backups.create_backup(settings.DATABASES_URL)
        removed = backups.delete_old_backups(datetime.now(UTC))
        self.stdout.write(self.style.SUCCESS(f"Backup saved as {key}; removed {removed} old backups"))
