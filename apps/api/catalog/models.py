"""Master data in Tamil and English."""

from django.db import models


class AnimalType(models.Model):
    code = models.CharField(max_length=32, unique=True)  # cow, bull, buffalo, goat, sheep
    name_en = models.CharField(max_length=60)
    name_ta = models.CharField(max_length=60)
    sort_order = models.PositiveSmallIntegerField(default=0)
    active = models.BooleanField(default=True)

    class Meta:
        db_table = "animal_types"
        ordering = ["sort_order", "id"]

    def __str__(self) -> str:
        return self.code


class Breed(models.Model):
    animal_type = models.ForeignKey(AnimalType, on_delete=models.PROTECT, related_name="breeds")
    code = models.CharField(max_length=48)
    name_en = models.CharField(max_length=80)
    name_ta = models.CharField(max_length=80)
    sort_order = models.PositiveSmallIntegerField(default=0)
    active = models.BooleanField(default=True)

    class Meta:
        db_table = "breeds"
        ordering = ["sort_order", "id"]
        constraints = [models.UniqueConstraint(fields=["animal_type", "code"], name="breeds_type_code_uniq")]

    def __str__(self) -> str:
        return f"{self.animal_type_id}:{self.code}"


class RejectionReason(models.Model):
    code = models.CharField(max_length=48, unique=True)
    text_en = models.CharField(max_length=200)
    text_ta = models.CharField(max_length=200)
    sort_order = models.PositiveSmallIntegerField(default=0)
    active = models.BooleanField(default=True)

    class Meta:
        db_table = "rejection_reasons"
        ordering = ["sort_order", "id"]

    def __str__(self) -> str:
        return self.code
