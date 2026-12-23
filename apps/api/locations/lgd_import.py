"""Imports the Local Government Directory (LGD) CSV: State → District → Taluk (sub-district) → Village.

Rules from PLAN.md: match on LGD codes, never on names; turn old places off, never delete them.
The import is a plan first (dry run) and writes only when asked. Running it twice changes nothing
the second time.
"""

import csv
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import TextIO

from django.db import transaction

from locations.models import District, Place, State, Taluk, Village

# LGD downloads name their columns in a few ways. Headers are compared without case, spaces or punctuation.
ALIASES: dict[str, tuple[str, ...]] = {
    "state_code": ("statecode", "statelgdcode"),
    "state_en": ("statename", "statenameinenglish"),
    "state_ta": ("statenameinlocal", "statenamelocal", "statenameta"),
    "district_code": ("districtcode", "districtlgdcode"),
    "district_en": ("districtname", "districtnameinenglish"),
    "district_ta": ("districtnameinlocal", "districtnamelocal", "districtnameta"),
    "taluk_code": ("subdistrictcode", "subdistrictlgdcode", "talukcode", "taluklgdcode"),
    "taluk_en": ("subdistrictname", "subdistrictnameinenglish", "talukname", "taluknameinenglish"),
    "taluk_ta": ("subdistrictnameinlocal", "subdistrictnamelocal", "taluknameinlocal", "taluknameta"),
    "village_code": ("villagecode", "villagelgdcode"),
    "village_en": ("villagename", "villagenameinenglish"),
    "village_ta": ("villagenameinlocal", "villagenamelocal", "villagenameta"),
    "latitude": ("latitude", "lat"),
    "longitude": ("longitude", "long", "lng", "lon"),
}
REQUIRED = (
    "state_code",
    "state_en",
    "district_code",
    "district_en",
    "taluk_code",
    "taluk_en",
    "village_code",
    "village_en",
)
TAMIL = re.compile(r"[\u0B80-\u0BFF]")


def _key(header: str) -> str:
    return re.sub(r"[^a-z0-9]", "", header.lower())


def column_map(headers: Iterable[str]) -> dict[str, str]:
    """Our field name → the file's header. Raises ValueError naming any missing column."""
    by_key = {_key(h): h for h in headers}
    found = {name: next((by_key[a] for a in aliases if a in by_key), "") for name, aliases in ALIASES.items()}
    missing = [name for name in REQUIRED if not found[name]]
    if missing:
        raise ValueError(f"Missing columns: {', '.join(missing)}")
    return {name: header for name, header in found.items() if header}


@dataclass
class Row:
    line: int
    values: dict[str, str]

    def get(self, name: str) -> str:
        return " ".join(self.values.get(name, "").split())


def read_rows(handle: TextIO) -> Iterator[Row]:
    reader = csv.DictReader(handle)
    columns = column_map(reader.fieldnames or [])
    for number, raw in enumerate(reader, start=2):
        yield Row(number, {name: (raw.get(header) or "").strip() for name, header in columns.items()})


@dataclass
class Report:
    created: dict[str, int] = field(
        default_factory=lambda: {"state": 0, "district": 0, "taluk": 0, "village": 0}
    )
    updated: dict[str, int] = field(
        default_factory=lambda: {"state": 0, "district": 0, "taluk": 0, "village": 0}
    )
    deactivated: int = 0
    rows: int = 0
    skipped: list[str] = field(default_factory=list)  # rows that cannot be imported, with the reason
    missing_taluk: list[str] = field(default_factory=list)
    missing_tamil: list[str] = field(default_factory=list)
    conflicts: list[str] = field(default_factory=list)  # one code with two different parents or names

    @property
    def changes(self) -> int:
        return sum(self.created.values()) + sum(self.updated.values()) + self.deactivated


@dataclass
class _Wanted:
    code: str
    name_en: str
    name_ta: str
    parent: str  # parent's LGD code; "" for states
    latitude: Decimal | None = None
    longitude: Decimal | None = None


def _decimal(value: str) -> Decimal | None:
    if not value:
        return None
    try:
        number = Decimal(value)
    except InvalidOperation:
        return None
    return number.quantize(Decimal("0.000001"))


def _collect(rows: Iterable[Row], report: Report) -> dict[str, dict[str, _Wanted]]:
    levels: dict[str, dict[str, _Wanted]] = {"state": {}, "district": {}, "taluk": {}, "village": {}}
    for row in rows:
        report.rows += 1
        missing = [name for name in REQUIRED if not row.get(name)]
        if missing and set(missing) <= {"taluk_code", "taluk_en"}:
            report.missing_taluk.append(
                f"line {row.line}: village {row.get('village_code')} {row.get('village_en')}"
            )
            continue
        if missing:
            report.skipped.append(f"line {row.line}: empty {', '.join(missing)}")
            continue
        chain = [
            ("state", row.get("state_code"), row.get("state_en"), row.get("state_ta"), ""),
            (
                "district",
                row.get("district_code"),
                row.get("district_en"),
                row.get("district_ta"),
                row.get("state_code"),
            ),
            (
                "taluk",
                row.get("taluk_code"),
                row.get("taluk_en"),
                row.get("taluk_ta"),
                row.get("district_code"),
            ),
            (
                "village",
                row.get("village_code"),
                row.get("village_en"),
                row.get("village_ta"),
                row.get("taluk_code"),
            ),
        ]
        for level, code, name_en, name_ta, parent in chain:
            if name_ta and not TAMIL.search(name_ta):
                name_ta = ""  # a "local name" that is not in Tamil script is not a Tamil name
            wanted = _Wanted(code, name_en, name_ta, parent)
            if level == "village":
                wanted.latitude, wanted.longitude = (
                    _decimal(row.get("latitude")),
                    _decimal(row.get("longitude")),
                )
            seen = levels[level].get(code)
            if seen is None:
                levels[level][code] = wanted
            elif (seen.parent, seen.name_en) != (wanted.parent, wanted.name_en):
                report.conflicts.append(f"line {row.line}: {level} {code} differs from an earlier line")
            elif not seen.name_ta and wanted.name_ta:
                seen.name_ta = wanted.name_ta
    return levels


MODELS: dict[str, type[Place]] = {"state": State, "district": District, "taluk": Taluk, "village": Village}
PARENT_FIELD = {"district": "state", "taluk": "district", "village": "taluk"}


def run_import(rows: Iterable[Row], *, apply: bool, deactivate_missing: bool = False) -> Report:
    """Plans the import and, with apply=True, writes it in one transaction."""
    report = Report()
    levels = _collect(rows, report)
    with transaction.atomic():
        ids: dict[str, dict[str, int]] = {}
        for level in ("state", "district", "taluk", "village"):
            model = MODELS[level]
            wanted = levels[level]
            existing = {p.lgd_code: p for p in model._default_manager.filter(lgd_code__in=list(wanted))}
            ids[level] = {code: p.pk for code, p in existing.items()}
            parent_level = PARENT_FIELD.get(level)
            for code, w in sorted(wanted.items()):
                place = existing.get(code)
                name_ta = w.name_ta or (place.name_ta if place and TAMIL.search(place.name_ta) else "")
                if not name_ta:
                    report.missing_tamil.append(f"{level} {code} {w.name_en}")
                    name_ta = w.name_en  # shown until a person adds the Tamil spelling
                fields: dict[str, object] = {
                    "name_en": w.name_en,
                    "name_ta": name_ta,
                    "active": True,
                    "is_sample": False,
                }
                if parent_level:
                    # Every row lists the whole chain, so the parent was handled one level up.
                    fields[f"{PARENT_FIELD[level]}_id"] = ids[parent_level][w.parent]
                if level == "village" and w.latitude is not None and w.longitude is not None:
                    fields["latitude"], fields["longitude"] = w.latitude, w.longitude
                if place is None:
                    report.created[level] += 1
                    if apply:
                        place = model._default_manager.create(lgd_code=code, **fields)
                        ids[level][code] = place.pk
                    else:
                        ids[level][code] = -1  # a dry run has no ids yet
                    continue
                changed = [name for name, value in fields.items() if getattr(place, name) != value]
                if changed:
                    report.updated[level] += 1
                    if apply:
                        for name in changed:
                            setattr(place, name, fields[name])
                        place.save(update_fields=changed)
        if deactivate_missing:
            report.deactivated = _deactivate(levels, apply)
        if not apply:
            transaction.set_rollback(True)
    return report


def _deactivate(levels: dict[str, dict[str, _Wanted]], apply: bool) -> int:
    """Turns off places under the imported districts that the file no longer lists. Never deletes."""
    districts = list(levels["district"])
    count = 0
    stale_taluks = Taluk.objects.filter(district__lgd_code__in=districts, active=True).exclude(
        lgd_code__in=list(levels["taluk"])
    )
    stale_villages = Village.objects.filter(taluk__district__lgd_code__in=districts, active=True).exclude(
        lgd_code__in=list(levels["village"])
    )
    for queryset in (stale_taluks, stale_villages):
        count += queryset.count()
        if apply:
            queryset.update(active=False)
    return count


def import_file(path: Path, *, apply: bool, deactivate_missing: bool = False) -> Report:
    with path.open(newline="", encoding="utf-8-sig") as handle:
        return run_import(read_rows(handle), apply=apply, deactivate_missing=deactivate_missing)
