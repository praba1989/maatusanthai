"""How a place is written on one line."""

from collections.abc import Iterable

from locations.models import Place


def place_line(places: Iterable[Place | None], language: str) -> str:
    """Village, taluk, district. Many taluks have the name of their district: a repeat is shown once."""
    names: list[str] = []
    for place in places:
        if place is None:
            continue
        name = place.name_en if language == "en" else place.name_ta
        if not names or names[-1] != name:
            names.append(name)
    return ", ".join(names)
