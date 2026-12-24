"""Field rules for posts."""

import re
from decimal import Decimal

from catalog.models import AnimalType, Breed
from core.errors import ApiError
from locations.models import Village

MIN_AGE_MONTHS = 6
MAX_PRICE_PAISE = 10_000_000_00  # ₹1 crore
POST_DAYS = 30
ASK_AFTER_DAYS = 7  # ask the seller if the animal is still for sale
HIDE_AFTER_DAYS = 2  # no answer: hide the post until they answer
CLOSE_AFTER_HOLD_DAYS = 90

# Ten digits that look like an Indian mobile number, allowing spaces, dots or dashes between digits,
# with or without +91 / 0 in front. Also catches numbers written with Tamil digits.
_TAMIL_DIGITS = str.maketrans("௦௧௨௩௪௫௬௭௮௯", "0123456789")
# A value a seller can change on a post.
FieldValue = int | str | Decimal | float | None
Changes = dict[str, FieldValue]


def as_id(value: FieldValue, field: str) -> int:
    """An id from the changes. The API types make these ints; this keeps that true here too."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(400, "invalid_value", "A value is missing or not valid", {"field": field})
    return value


_PHONE_IN_TEXT = re.compile(r"(?:\+?91|0)?[\s.\-]*[6-9](?:[\s.\-]*\d){9}")

# Rough box around India, to catch swapped or empty coordinates.
_LAT = (Decimal("6.0"), Decimal("37.5"))
_LNG = (Decimal("68.0"), Decimal("97.5"))

DETAIL_FIELDS = (
    "animal_type_id",
    "breed_id",
    "sex",
    "age_months",
    "milk_litres_per_day",
    "description",
    "state_id",
    "district_id",
    "taluk_id",
    "village_id",
    "latitude",
    "longitude",
)


def contains_phone_number(text: str) -> bool:
    return bool(_PHONE_IN_TEXT.search(text.translate(_TAMIL_DIGITS)))


def check_description(text: str) -> None:
    if contains_phone_number(text):
        raise ApiError(400, "phone_number_in_text", "Remove the phone number from the text")


def check_animal(animal_type_id: int, breed_id: int | None) -> None:
    if not AnimalType.objects.filter(pk=animal_type_id, active=True).exists():
        raise ApiError(400, "invalid_animal_type", "Choose an animal type")
    if (
        breed_id is not None
        and not Breed.objects.filter(pk=breed_id, animal_type_id=animal_type_id, active=True).exists()
    ):
        raise ApiError(400, "invalid_breed", "The breed does not match the animal type")


def check_age(age_months: int) -> None:
    if age_months < MIN_AGE_MONTHS:
        raise ApiError(400, "animal_too_young", "Animals under six months cannot be posted")


def check_location(state_id: int, district_id: int, taluk_id: int, village_id: int) -> None:
    ok = Village.objects.filter(
        pk=village_id,
        active=True,
        taluk_id=taluk_id,
        taluk__district_id=district_id,
        taluk__district__state_id=state_id,
    ).exists()
    if not ok:
        raise ApiError(400, "invalid_location", "The village does not match the taluk, district and state")


def check_point(latitude: Decimal, longitude: Decimal) -> None:
    if not (_LAT[0] <= latitude <= _LAT[1] and _LNG[0] <= longitude <= _LNG[1]):
        raise ApiError(400, "invalid_point", "The map pin is outside India")
