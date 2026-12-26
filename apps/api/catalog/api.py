"""GET /master-data: animal types, breeds and rejection reasons in Tamil and English."""

import msgspec
from django.conf import settings
from django_bolt import Router
from django_bolt.auth import AllowAny

from billing.models import AppSettings
from catalog.models import AnimalType, Breed, RejectionReason

router = Router(tags=["master-data"])


class BreedOut(msgspec.Struct):
    id: int
    code: str
    name_en: str
    name_ta: str


class AnimalTypeOut(msgspec.Struct):
    id: int
    code: str
    name_en: str
    name_ta: str
    breeds: list[BreedOut]


class RejectionReasonOut(msgspec.Struct):
    id: int
    code: str
    text_en: str
    text_ta: str


class MasterDataOut(msgspec.Struct):
    animal_types: list[AnimalTypeOut]
    rejection_reasons: list[RejectionReasonOut]
    declaration_version: str
    min_age_months: int
    videos_on: bool  # may sellers add a video? The super admin decides.


@router.get("/master-data", guards=[AllowAny()])
def master_data() -> MasterDataOut:
    breeds_by_type: dict[int, list[BreedOut]] = {}
    for b in Breed.objects.filter(active=True, animal_type__active=True):
        breeds_by_type.setdefault(b.animal_type_id, []).append(
            BreedOut(id=b.pk, code=b.code, name_en=b.name_en, name_ta=b.name_ta)
        )
    return MasterDataOut(
        animal_types=[
            AnimalTypeOut(
                id=t.pk,
                code=t.code,
                name_en=t.name_en,
                name_ta=t.name_ta,
                breeds=breeds_by_type.get(t.pk, []),
            )
            for t in AnimalType.objects.filter(active=True)
        ],
        rejection_reasons=[
            RejectionReasonOut(id=r.pk, code=r.code, text_en=r.text_en, text_ta=r.text_ta)
            for r in RejectionReason.objects.filter(active=True)
        ],
        declaration_version=settings.DECLARATION_VERSION,
        min_age_months=6,
        videos_on=AppSettings.load().videos_on,
    )
