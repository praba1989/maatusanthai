"""Writes the OpenAPI document to a file, for generating the apps' TypeScript types."""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError, CommandParser
from django_bolt.testing import TestClient

from config.api import api


class Command(BaseCommand):
    help = "Write the API's OpenAPI document as JSON."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("output", type=Path)

    def handle(self, *args: object, **options: object) -> None:
        output = options["output"]
        if not isinstance(output, Path):
            raise CommandError("output must be a file path")
        with TestClient(api) as client:
            document = client.get("/docs/openapi.json").json()
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(document, indent=2, ensure_ascii=False, sort_keys=True) + "\n")
        self.stdout.write(f"Wrote {output}")
