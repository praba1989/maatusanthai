"""Location master list: State → District → Taluk → Village. Match on LGD codes, never on names."""

from django.db import models


class Place(models.Model):
    lgd_code = models.CharField(max_length=16, unique=True)
    name_en = models.CharField(max_length=120)
    name_ta = models.CharField(max_length=120)
    active = models.BooleanField(default=True)  # Turn old places off; never delete them.
    is_sample = models.BooleanField(default=False)  # True for the sample data used before the real import.

    class Meta:
        abstract = True
        ordering = ["name_en"]

    def __str__(self) -> str:
        return self.name_en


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
