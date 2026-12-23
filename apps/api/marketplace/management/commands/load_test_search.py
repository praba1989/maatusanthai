"""Search load test: fills a test database with sample live posts and times real searches.

  python manage.py load_test_search --create 50000      # add sample posts (once)
  python manage.py load_test_search --runs 400          # time searches; fails if p95 > 500 ms
  python manage.py load_test_search --cleanup           # remove the sample posts and sellers

Never in production. Sample sellers have phone numbers starting +910000, so cleanup touches only them.
"""

import random
import statistics
import time
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import connection, transaction
from django.utils import timezone

from accounts.models import User
from catalog.models import AnimalType
from listings.models import Listing, ListingMedia, ListingStatus, MediaKind, MediaStatus
from locations.models import Village
from marketplace.search import RADII_KM, Filters, search

SAMPLE_PHONE_PREFIX = "+910000"
TARGET_P95_MS = 500.0
SELLERS = 200


class Command(BaseCommand):
    help = "Create sample posts and measure search speed (p50, p95) for each kind of search."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--create", type=int, default=0, help="Number of sample live posts to add")
        parser.add_argument("--runs", type=int, default=0, help="Number of searches to time")
        parser.add_argument("--cleanup", action="store_true", help="Delete the sample posts and sellers")
        parser.add_argument("--seed", type=int, default=7)

    def handle(self, *args: object, **options: object) -> None:
        if settings.ENVIRONMENT == "production":
            raise CommandError("Never run the load test in production.")
        seed = options["seed"]
        rng = random.Random(seed if isinstance(seed, int) else 7)  # noqa: S311 - test data, not security
        create, runs = options["create"], options["runs"]
        if options["cleanup"]:
            self._cleanup()
        if isinstance(create, int) and create > 0:
            self._create(create, rng)
        if isinstance(runs, int) and runs > 0:
            self._measure(runs, rng)

    def _cleanup(self) -> None:
        sellers = User.objects.filter(phone__startswith=SAMPLE_PHONE_PREFIX)
        with transaction.atomic():
            ListingMedia.objects.filter(listing__seller__in=sellers).delete()
            removed, _ = Listing.objects.filter(seller__in=sellers).delete()
            sellers.delete()
        self.stdout.write(f"Removed {removed} sample rows")

    def _create(self, count: int, rng: random.Random) -> None:
        villages = list(Village.objects.filter(active=True).select_related("taluk__district__state"))
        types = list(AnimalType.objects.prefetch_related("breeds"))
        if not villages or not types:
            raise CommandError("Run `manage.py seed` (or the LGD import) first: no villages or animal types.")
        start = User.objects.filter(phone__startswith=SAMPLE_PHONE_PREFIX).count()
        sellers = User.objects.bulk_create(
            User(
                phone=f"{SAMPLE_PHONE_PREFIX}{start + i:06d}", name="Load test seller", account_type="farmer"
            )
            for i in range(SELLERS)
        )
        now = timezone.now()
        batch: list[Listing] = []
        made = 0
        while made < count:
            village = rng.choice(villages)
            kind = rng.choice(types)
            breeds = list(kind.breeds.all())
            live_for = timedelta(days=rng.uniform(0, 30))
            batch.append(
                Listing(
                    seller=rng.choice(sellers),
                    status=ListingStatus.LIVE,
                    animal_type=kind,
                    breed=rng.choice(breeds) if breeds and rng.random() < 0.7 else None,
                    sex=rng.choice(["female", "male"]),
                    age_months=rng.randint(6, 180),
                    price_paise=rng.randint(50, 2000) * 100_00,
                    state=village.taluk.district.state,
                    district=village.taluk.district,
                    taluk=village.taluk,
                    village=village,
                    # Spread over Tamil Nadu so distance searches see realistic counts.
                    latitude=Decimal(f"{rng.uniform(8.1, 13.5):.6f}"),
                    longitude=Decimal(f"{rng.uniform(76.3, 80.3):.6f}"),
                    first_live_at=now - live_for,
                    expires_at=now - live_for + timedelta(days=30),
                )
            )
            made += 1
            if len(batch) == 2000 or made == count:
                with transaction.atomic():
                    created = Listing.objects.bulk_create(batch)
                    ListingMedia.objects.bulk_create(
                        ListingMedia(
                            listing=item,
                            kind=MediaKind.PHOTO,
                            status=MediaStatus.READY,
                            original_key=f"loadtest/{item.pk}.jpg",
                            content_type="image/jpeg",
                            processed={"public": True, "sizes": {"320": f"p/{item.pk}-320.jpg"}},
                        )
                        for item in created
                    )
                batch = []
                self.stdout.write(f"  {made}/{count}")
        with connection.cursor() as cursor:
            cursor.execute("ANALYZE listings; ANALYZE listing_media;")
        self.stdout.write(self.style.SUCCESS(f"Created {count} sample live posts"))

    def _measure(self, runs: int, rng: random.Random) -> None:
        live = Listing.objects.filter(status=ListingStatus.LIVE).count()
        user = User.objects.filter(phone__startswith=SAMPLE_PHONE_PREFIX).first() or User.objects.first()
        if user is None:
            raise CommandError("No user to search as; run with --create first")
        sample = list(
            Listing.objects.filter(status=ListingStatus.LIVE).values(
                "district_id", "taluk_id", "village_id", "animal_type_id"
            )[:2000]
        )
        if not sample:
            raise CommandError("No live posts; run with --create first")

        def make(kind: str) -> Filters:
            row = rng.choice(sample)
            if kind == "newest":
                return Filters()
            if kind == "type":
                return Filters(animal_type_id=row["animal_type_id"])
            if kind == "district":
                return Filters(district_id=row["district_id"], animal_type_id=row["animal_type_id"])
            if kind == "taluk":
                return Filters(taluk_id=row["taluk_id"])
            if kind == "price":
                return Filters(max_price_paise=rng.randint(100, 1000) * 100_00)
            return Filters(
                latitude=rng.uniform(8.5, 13.0),
                longitude=rng.uniform(76.8, 80.0),
                radius_km=rng.choice(RADII_KM),
            )

        kinds = ["newest", "type", "district", "taluk", "price", "distance"]
        times: dict[str, list[float]] = {k: [] for k in kinds}
        for i in range(runs):
            kind = kinds[i % len(kinds)]
            filters = make(kind)
            started = time.perf_counter()
            search(user, filters)
            times[kind].append((time.perf_counter() - started) * 1000)

        def p95(values: list[float]) -> float:
            return statistics.quantiles(values, n=20)[-1] if len(values) >= 2 else values[0]

        everything = [t for values in times.values() for t in values]
        self.stdout.write(f"{live} live posts, {runs} searches (one page of 20 cards each)")
        self.stdout.write(f"{'search':<10}{'p50 ms':>9}{'p95 ms':>9}{'max ms':>9}")
        for kind, values in times.items():
            if values:
                self.stdout.write(
                    f"{kind:<10}{statistics.median(values):>9.1f}{p95(values):>9.1f}{max(values):>9.1f}"
                )
        overall = p95(everything)
        self.stdout.write(
            f"{'all':<10}{statistics.median(everything):>9.1f}{overall:>9.1f}{max(everything):>9.1f}"
        )
        if overall > TARGET_P95_MS:
            raise CommandError(f"p95 {overall:.0f} ms is above the {TARGET_P95_MS:.0f} ms target")
        self.stdout.write(
            self.style.SUCCESS(f"p95 {overall:.0f} ms is within the {TARGET_P95_MS:.0f} ms target")
        )
