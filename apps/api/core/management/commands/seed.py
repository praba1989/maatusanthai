"""Loads master data, plans and sample locations. Safe to run more than once."""

from django.core.management.base import BaseCommand, CommandParser
from django.db import transaction

from billing.models import AppSettings, Product
from catalog.models import AnimalType, Breed, RejectionReason
from core import seed_data
from locations.models import District, State, Taluk, Village


class Command(BaseCommand):
    help = "Load animal types, breeds, rejection reasons, plans and SAMPLE locations."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--no-sample-locations", action="store_true", help="Skip the sample locations.")

    @transaction.atomic
    def handle(self, *args: object, **options: object) -> None:
        for sort, (code, en, ta) in enumerate(seed_data.ANIMAL_TYPES):
            animal_type, _ = AnimalType.objects.update_or_create(
                code=code, defaults={"name_en": en, "name_ta": ta, "sort_order": sort}
            )
            for bsort, (bcode, ben, bta) in enumerate(seed_data.BREEDS[code]):
                Breed.objects.update_or_create(
                    animal_type=animal_type,
                    code=bcode,
                    defaults={"name_en": ben, "name_ta": bta, "sort_order": bsort},
                )
        for sort, (code, en, ta) in enumerate(seed_data.REJECTION_REASONS):
            RejectionReason.objects.update_or_create(
                code=code, defaults={"text_en": en, "text_ta": ta, "sort_order": sort}
            )
        for code, audience, en, ta, price, qty, is_free, popular, sort in seed_data.PRODUCTS:
            # Create only: after the first run the super admin owns prices and quantities.
            product, _ = Product.objects.get_or_create(
                code=code,
                defaults={
                    "audience": audience,
                    "name_en": en,
                    "name_ta": ta,
                    "price_paise": price,
                    "quantity": qty,
                    "is_free": is_free,
                    "popular": popular,
                    "sort_order": sort,
                    # Create a consumable one-time product with this ID in Play Console.
                    "play_product_id": "" if is_free else code,
                },
            )
            if not is_free and not product.play_product_id:  # older rows; without it nobody can buy the plan
                product.play_product_id = code
                product.save(update_fields=["play_product_id"])
        AppSettings.load()
        if not options.get("no_sample_locations"):
            self._sample_locations()
        self.stdout.write(self.style.SUCCESS("Seed data loaded."))

    def _sample_locations(self) -> None:
        code, en, ta = seed_data.SAMPLE_STATE
        state, _ = State.objects.update_or_create(
            lgd_code=code, defaults={"name_en": en, "name_ta": ta, "is_sample": True}
        )
        for (dcode, den, dta), taluks in seed_data.SAMPLE_LOCATIONS.items():
            district, _ = District.objects.update_or_create(
                lgd_code=dcode, defaults={"state": state, "name_en": den, "name_ta": dta, "is_sample": True}
            )
            for (tcode, ten, tta), villages in taluks.items():
                taluk, _ = Taluk.objects.update_or_create(
                    lgd_code=tcode,
                    defaults={"district": district, "name_en": ten, "name_ta": tta, "is_sample": True},
                )
                for vcode, ven, vta in villages:
                    Village.objects.update_or_create(
                        lgd_code=vcode,
                        defaults={"taluk": taluk, "name_en": ven, "name_ta": vta, "is_sample": True},
                    )
