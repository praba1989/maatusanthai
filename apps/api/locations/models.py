"""Location master list: State → District → Taluk → Village. Match on LGD codes, never on names."""

from collections.abc import Iterable

from django.db import models
from django.db.models.base import ModelBase

from locations.search_key import search_key


class Place(models.Model):
    lgd_code = models.CharField(max_length=16, unique=True)
    name_en = models.CharField(max_length=120)
    name_ta = models.CharField(max_length=120)
    active = models.BooleanField(default=True)  # Turn old places off; never delete them.
    is_sample = models.BooleanField(default=False)  # True for the sample data used before the real import.

    search_key = models.CharField(max_length=240, default="", editable=False)  # filled in by save()

    class Meta:
        abstract = True
        ordering = ["name_en"]

    def __str__(self) -> str:
        return self.name_en

    def save(
        self,
        *,
        force_insert: bool | tuple[ModelBase, ...] = False,
        force_update: bool = False,
        using: str | None = None,
        update_fields: Iterable[str] | None = None,
    ) -> None:
        self.search_key = search_key(self.name_en)
        if update_fields is not None:
            update_fields = {*update_fields, "search_key"}
        super().save(
            force_insert=force_insert, force_update=force_update, using=using, update_fields=update_fields
        )


class State(Place):
    class Meta(Place.Meta):
        db_table = "states"


class District(Place):
    state = models.ForeignKey(State, on_delete=models.PROTECT, related_name="districts")

    class Meta(Place.Meta):
        db_table = "districts"


class Taluk(Place):
    district = models.ForeignKey(District, on_delete=models.PROTECT, related_name="taluks")

    class Meta(Place.Meta):
        db_table = "taluks"


class Village(Place):
    taluk = models.ForeignKey(Taluk, on_delete=models.PROTECT, related_name="villages")
    # Centre of the village, used later for the approximate point shown to buyers.
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)

    class Meta(Place.Meta):
        db_table = "villages"
        indexes = [
            models.Index(fields=["name_en"], name="villages_name_en_idx"),
            models.Index(fields=["name_ta"], name="villages_name_ta_idx"),
        ]
