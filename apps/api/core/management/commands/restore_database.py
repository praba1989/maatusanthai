"""Restore a backup into a separate database, for a restore drill or before switching over."""

from django.core.management.base import BaseCommand, CommandError, CommandParser

from core import backups


class Command(BaseCommand):
    help = "Restore a backup (default: the latest) into the database at --target-url. Never the live one."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--target-url", required=True, help="postgres:// URL of an empty or test database"
        )
        parser.add_argument("--key", help="Backup object key; default is the latest")

    def handle(self, *args: object, **options: object) -> None:
        key = options["key"] or backups.latest_backup()
        if not isinstance(key, str):
            raise CommandError("No backup found")
        target = options["target_url"]
        if not isinstance(target, str):
            raise CommandError("--target-url is required")
        try:
            backups.restore_backup(key, target)
        except ValueError as error:
            raise CommandError(str(error)) from error
        self.stdout.write(self.style.SUCCESS(f"Restored {key}"))
