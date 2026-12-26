"""Small helpers for the search boxes of the admin panel."""


def as_number(term: str) -> int | None:
    """ "#12" or "12" as a number that fits an id, else None."""
    digits = term.strip().removeprefix("#")
    return int(digits) if digits.isascii() and digits.isdigit() and len(digits) <= 18 else None
