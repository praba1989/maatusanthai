"""Location pickers and village search."""

from typing import Literal

import msgspec
from django.db.models import Case, IntegerField, Q, Value, When
from django_bolt import Router
from django_bolt.auth import AllowAny

from core.errors import ApiError
from locations.models import District, State, Taluk, Village
from locations.search_key import search_key

router = Router(tags=["locations"])

Level = Literal["state", "district", "taluk", "village"]


class PlaceOut(msgspec.Struct):
    id: int
    lgd_code: str
    name_en: str
    name_ta: str


class VillageMatch(msgspec.Struct):
    village: PlaceOut
    taluk: PlaceOut
    district: PlaceOut
    state: PlaceOut


def _out(place: State | District | Taluk | Village) -> PlaceOut:
    return PlaceOut(id=place.pk, lgd_code=place.lgd_code, name_en=place.name_en, name_ta=place.name_ta)


@router.get("/locations", guards=[AllowAny()])
def list_locations(level: Level, parent_id: int | None = None) -> list[PlaceOut]:
    """Lists the places of one level. Every level but state needs the id of its parent."""
    if level == "state":
        return [_out(p) for p in State.objects.filter(active=True)]
    if parent_id is None:
        raise ApiError(400, "parent_required", "parent_id is required for this level")
    if level == "district":
        return [_out(p) for p in District.objects.filter(active=True, state_id=parent_id)]
    if level == "taluk":
        return [_out(p) for p in Taluk.objects.filter(active=True, district_id=parent_id)]
    return [_out(p) for p in Village.objects.filter(active=True, taluk_id=parent_id)]


@router.get("/locations/search", guards=[AllowAny()])
def search_villages(q: str, district_id: int | None = None, limit: int = 20) -> list[VillageMatch]:
    """Finds villages by Tamil or English name, also when it is spelled a little differently.

    The name of a taluk or district lists its villages, after the villages that match by their own name.
    Each match carries its taluk, district and state.
    """
    term = q.strip()
    if len(term) < 2:
        raise ApiError(400, "query_too_short", "Type at least 2 letters")
    key = search_key(term)

    def starts(place: str) -> Q:
        match = Q(**{f"{place}name_en__istartswith": term}) | Q(**{f"{place}name_ta__startswith": term})
        return match | Q(**{f"{place}search_key__startswith": key}) if len(key) >= 2 else match

    ranks = [
        When(Q(name_en__istartswith=term) | Q(name_ta__startswith=term), then=Value(0)),  # as typed
        When(starts(""), then=Value(1)),
        When(starts("taluk__"), then=Value(2)),
        When(starts("taluk__district__"), then=Value(3)),
    ]
    if len(key) >= 4:  # "Mottur" also finds "A.K.Mottur"
        ranks.append(When(search_key__contains=key, then=Value(4)))
    rows = (
        Village.objects.filter(active=True, taluk__active=True, taluk__district__active=True)
        .annotate(rank=Case(*ranks, default=None, output_field=IntegerField(null=True)))
        .filter(rank__isnull=False)
    )
    if district_id is not None:
        rows = rows.filter(taluk__district_id=district_id)
    rows = rows.select_related("taluk__district__state").order_by("rank", "name_en", "taluk__name_en", "pk")[
        : max(1, min(limit, 50))
    ]
    return [
        VillageMatch(
            village=_out(v),
            taluk=_out(v.taluk),
            district=_out(v.taluk.district),
            state=_out(v.taluk.district.state),
        )
        for v in rows
    ]
