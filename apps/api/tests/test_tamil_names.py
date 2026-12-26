"""The Tamil names of districts and taluks: added once, never over a person's own spelling."""

import csv
from io import StringIO

import pytest
from django.core.management import call_command

from locations.management.commands.set_tamil_names import FILE
from locations.models import District, State, Taluk


def run(*args: str) -> str:
    out = StringIO()
    call_command("set_tamil_names", *args, stdout=out)
    return out.getvalue()


@pytest.mark.django_db
def test_adds_missing_names_and_keeps_a_corrected_one() -> None:
    state = State.objects.create(lgd_code="33", name_en="Tamil Nadu", name_ta="தமிழ்நாடு")
    district = District.objects.create(lgd_code="573", name_en="Erode", name_ta="Erode", state=state)
    taluk = Taluk.objects.create(lgd_code="5750", name_en="Bhavani", name_ta="என் பவானி", district=district)

    assert "1 added, 1 already" in run()
    district.refresh_from_db()
    assert district.name_ta == "Erode"  # the dry run wrote nothing

    run("--apply")
    district.refresh_from_db()
    taluk.refresh_from_db()
    assert (district.name_ta, taluk.name_ta) == ("ஈரோடு", "என் பவானி")
    assert "0 added, 2 already" in run("--apply")


def test_the_list_is_complete() -> None:
    with FILE.open(encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    codes = {(r["level"], r["lgd_code"]) for r in rows}
    assert len(codes) == len(rows)
    assert [sum(r["level"] == level for r in rows) for level in ("district", "taluk")] == [38, 317]
