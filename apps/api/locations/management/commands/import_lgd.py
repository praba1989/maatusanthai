"""Import LGD places from a CSV. Dry run unless --apply. See docs/lgd-import.md."""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError, CommandParser

from locations.lgd_import import import_file

SHOW = 30  # lines of each list to print; the full list goes to --report


class Command(BaseCommand):
    help = (
        "Import State → District → Taluk → Village from an LGD CSV. Shows a report; writes only with --apply."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("csv_file", type=Path)
        parser.add_argument("--apply", action="store_true", help="Write the changes (default: dry run)")
        parser.add_argument(
            "--deactivate-missing",
            action="store_true",
            help="Turn off taluks and villages of the imported districts that the file no longer lists",
        )
        parser.add_argument("--report", type=Path, help="Write the full lists to this text file")

    def handle(self, *args: object, **options: object) -> None:
        path = options["csv_file"]
        if not isinstance(path, Path) or not path.is_file():
            raise CommandError(f"File not found: {path}")
        apply = bool(options["apply"])
        try:
            report = import_file(path, apply=apply, deactivate_missing=bool(options["deactivate_missing"]))
        except ValueError as error:
            raise CommandError(str(error)) from error

        mode = "Applied" if apply else "Dry run (nothing written)"
        self.stdout.write(f"{mode}: {report.rows} rows")
        for level in ("state", "district", "taluk", "village"):
            self.stdout.write(f"  {level}: {report.created[level]} new, {report.updated[level]} changed")
        self.stdout.write(f"  turned off: {report.deactivated}")
        sections = [
            ("Villages without a taluk", report.missing_taluk),
            ("Places without a Tamil name (English shown until added)", report.missing_tamil),
            ("Rows skipped", report.skipped),
            ("Conflicting lines", report.conflicts),
        ]
        for title, items in sections:
            if items:
                self.stdout.write(self.style.WARNING(f"{title}: {len(items)}"))
                for item in items[:SHOW]:
                    self.stdout.write(f"  {item}")
                if len(items) > SHOW:
                    self.stdout.write(f"  … and {len(items) - SHOW} more")
        target = options["report"]
        if isinstance(target, Path):
            lines = [
                f"{title} ({len(items)})\n" + "".join(f"  {i}\n" for i in items) for title, items in sections
            ]
            target.write_text("\n".join(lines), encoding="utf-8")
            self.stdout.write(f"Full report: {target}")
        if report.changes == 0:
            self.stdout.write(self.style.SUCCESS("No changes: the database already matches the file."))
