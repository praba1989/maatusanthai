"""Fill in the Tamil names of districts and taluks that the government list gives only in English.

Dry run unless --apply. A place that already has a Tamil name is never changed, so a spelling that a
person corrected in the admin panel stays. Safe to run twice.
"""

import csv
from pathlib import Path

from django.core.management.base import BaseCommand, CommandParser
from django.db import transaction

from locations.lgd_import import TAMIL
from locations.models import District, Place, Taluk

FILE = Path(__file__).resolve().parents[2] / "data" / "tamil_names.csv"
MODELS: dict[str, type[Place]] = {"district": District, "taluk": Taluk}


class Command(BaseCommand):
    help = "Add missing Tamil names of districts and taluks. Writes only with --apply."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--apply", action="store_true", help="Write the changes (default: dry run)")

    @transaction.atomic
    def handle(self, *args: object, **options: object) -> None:
        added = kept = unknown = 0
        with FILE.open(newline="", encoding="utf-8") as handle:
            for row in csv.DictReader(handle):
                place = MODELS[row["level"]]._default_manager.filter(lgd_code=row["lgd_code"]).first()
                if place is None:
                    unknown += 1
                elif TAMIL.search(place.name_ta):
                    kept += 1
                else:
                    added += 1
                    if options["apply"]:
                        place.name_ta = row["name_ta"]
                        place.save(update_fields=["name_ta"])
        mode = "Applied" if options["apply"] else "Dry run (nothing written)"
        self.stdout.write(
            f"{mode}: {added} added, {kept} already had a Tamil name, {unknown} not in the database"
        )
