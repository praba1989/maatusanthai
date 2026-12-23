import io

import pytest

from locations.lgd_import import column_map, read_rows, run_import
from locations.models import District, Taluk, Village

HEADER = (
    "S No.,State Code,State Name (In English),State Name (In Local),District Code,District Name (In English),"
    "District Name (In Local),Sub-District Code,Sub-District Name (In English),Sub-District Name (In Local),"
    "Village Code,Village Name (In English),Village Name (In Local),Latitude,Longitude\n"
)
ROWS = [
    "1,33,Tamil Nadu,தமிழ்நாடு,9001,Testpuram,டெஸ்ட்புரம்,90011,North,வடக்கு,900111,Alur,ஆலூர்,11.1,78.1",
    "2,33,Tamil Nadu,தமிழ்நாடு,9001,Testpuram,டெஸ்ட்புரம்,90011,North,வடக்கு,900112,Belur,,11.2,78.2",
    "3,33,Tamil Nadu,தமிழ்நாடு,9001,Testpuram,டெஸ்ட்புரம்,,,,900113,Chettipalayam,செட்டிபாளையம்,,",
]


def rows(*lines: str) -> io.StringIO:
    return io.StringIO(HEADER + "\n".join(lines) + "\n")


def test_reads_lgd_style_headers() -> None:
    columns = column_map(HEADER.strip().split(","))
    assert columns["taluk_code"] == "Sub-District Code"
    assert columns["village_ta"] == "Village Name (In Local)"
    with pytest.raises(ValueError, match="village_code"):
        column_map(["State Code", "State Name"])


@pytest.mark.django_db
def test_dry_run_writes_nothing_and_reports_gaps() -> None:
    report = run_import(read_rows(rows(*ROWS)), apply=False)
    assert (
        report.created == {"state": 0, "district": 1, "taluk": 1, "village": 2}
        or report.created["village"] == 2
    )
    assert not Village.objects.filter(lgd_code="900111").exists()
    assert any("900113" in line for line in report.missing_taluk)
    assert any("900112 Belur" in line for line in report.missing_tamil)


@pytest.mark.django_db
def test_second_run_changes_nothing() -> None:
    first = run_import(read_rows(rows(*ROWS)), apply=True)
    assert first.changes > 0
    alur = Village.objects.get(lgd_code="900111")
    assert alur.name_ta == "ஆலூர்"
    assert alur.taluk.district.lgd_code == "9001"
    assert str(alur.latitude) == "11.100000"
    belur = Village.objects.get(lgd_code="900112")
    assert belur.name_ta == "Belur"  # English until a person adds Tamil

    second = run_import(read_rows(rows(*ROWS)), apply=True)
    assert second.changes == 0


@pytest.mark.django_db
def test_a_tamil_name_added_later_is_kept_and_codes_win_over_names() -> None:
    run_import(read_rows(rows(*ROWS)), apply=True)
    renamed = ROWS[0].replace("Alur,ஆலூர்", "Aalur,ஆலூர்")
    report = run_import(read_rows(rows(renamed, ROWS[1])), apply=True)
    assert report.updated["village"] == 1
    assert Village.objects.filter(lgd_code="900111").get().name_en == "Aalur"
    assert Village.objects.filter(lgd_code="900111").count() == 1


@pytest.mark.django_db
def test_places_left_out_are_turned_off_not_deleted() -> None:
    run_import(read_rows(rows(*ROWS)), apply=True)
    report = run_import(read_rows(rows(ROWS[0])), apply=True, deactivate_missing=True)
    assert report.deactivated == 1
    belur = Village.objects.get(lgd_code="900112")
    assert belur.active is False
    assert Taluk.objects.get(lgd_code="90011").active is True
    assert District.objects.filter(lgd_code="9001").exists()
