"""Animal posts. Change `status` only through the state machine (Phase 2)."""

from django.db import models
from django.db.models import Q


class ListingStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    PENDING = "pending", "Pending"
    AWAITING_PLAN = "awaiting_plan", "Awaiting plan"
    LIVE = "live", "Live"
    ON_HOLD = "on_hold", "On hold"
    SOLD = "sold", "Sold"
    REMOVED = "removed", "Removed"
    CLOSED = "closed", "Closed"


class Sex(models.TextChoices):
    FEMALE = "female", "Female"
    MALE = "male", "Male"


class Listing(models.Model):
    seller = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="listings")
    # The person a broker sells for. Null: the seller's own animal. Never shown to buyers.
    broker_seller = models.ForeignKey(
        "accounts.BrokerSeller", on_delete=models.PROTECT, null=True, related_name="listings"
    )
    status = models.CharField(max_length=16, choices=ListingStatus.choices, default=ListingStatus.DRAFT)
    animal_type = models.ForeignKey("catalog.AnimalType", on_delete=models.PROTECT, related_name="+")
    breed = models.ForeignKey("catalog.Breed", on_delete=models.PROTECT, null=True, related_name="+")
    sex = models.CharField(max_length=8, choices=Sex.choices, blank=True, default="")
    age_months = models.PositiveSmallIntegerField(null=True)
    milk_litres_per_day = models.DecimalField(max_digits=4, decimal_places=1, null=True)
    price_paise = models.PositiveBigIntegerField(null=True)
    # A broker's own sums: price_paise is always their total. Only the broker sees them.
    owner_price_paise = models.PositiveBigIntegerField(null=True)
    margin_paise = models.PositiveBigIntegerField(null=True)
    # A broker's post for their own records. Hidden from buyers, whatever the status.
    is_private = models.BooleanField(default=False, db_default=False)
    description = models.TextField(blank=True, default="")

    state = models.ForeignKey("locations.State", on_delete=models.PROTECT, null=True, related_name="+")
    district = models.ForeignKey("locations.District", on_delete=models.PROTECT, null=True, related_name="+")
    taluk = models.ForeignKey("locations.Taluk", on_delete=models.PROTECT, null=True, related_name="+")
    village = models.ForeignKey("locations.Village", on_delete=models.PROTECT, null=True, related_name="+")
    # Exact pin. Returned only after the seller accepts a visit request. A PostGIS column
    # `location` (geography) is generated from these two by the migration.
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True)

    declaration_version = models.CharField(max_length=16, blank=True, default="")
    declared_at = models.DateTimeField(null=True)
    submitted_at = models.DateTimeField(null=True)
    first_live_at = models.DateTimeField(null=True)
    expires_at = models.DateTimeField(null=True)
    on_hold_at = models.DateTimeField(null=True)
    # "Is this animal still for sale?" (PLAN.md, Listings). The job asks a week after `available_at`
    # and hides the post when there is no answer. The status stays live and the 30 days keep running.
    available_at = models.DateTimeField(null=True)
    asked_at = models.DateTimeField(null=True)
    hidden_at = models.DateTimeField(null=True)
    rejection_reason = models.ForeignKey(
        "catalog.RejectionReason", on_delete=models.PROTECT, null=True, related_name="+"
    )
    rejection_note = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "listings"
        indexes = [
            models.Index(fields=["status", "district"], name="listings_status_district_idx"),
            models.Index(fields=["status", "taluk"], name="listings_status_taluk_idx"),
            models.Index(fields=["status", "village"], name="listings_status_village_idx"),
            models.Index(fields=["status", "animal_type"], name="listings_status_type_idx"),
            models.Index(fields=["status", "price_paise"], name="listings_status_price_idx"),
            models.Index(fields=["status", "expires_at"], name="listings_status_expires_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(age_months__isnull=True) | Q(age_months__gte=6), name="listings_min_age"
            ),
        ]


_SHOWN = Q(
    status=ListingStatus.LIVE,
    is_private=False,
    hidden_at__isnull=True,
    seller__broker_rejected_at__isnull=True,
)
# What buyers may see. Use this for every answer or message to a buyer.
BUYERS_SEE = _SHOWN & Q(seller__is_demo=False)
# What the demo account of the app store reviewers sees instead: made-up posts, no real person's.
DEMO_SEES = _SHOWN & Q(seller__is_demo=True)


class MediaKind(models.TextChoices):
    PHOTO = "photo", "Photo"
    VIDEO = "video", "Video"
    DOCUMENT = "document", "Health paper"


class MediaStatus(models.TextChoices):
    UPLOADING = "uploading", "Uploading"
    PROCESSING = "processing", "Processing"
    READY = "ready", "Ready"
    FAILED = "failed", "Failed"


class ListingMedia(models.Model):
    listing = models.ForeignKey(Listing, on_delete=models.CASCADE, related_name="media")
    # Set while the file belongs to a pending edit of a live post.
    edit = models.ForeignKey("ListingEdit", on_delete=models.CASCADE, null=True, related_name="media")
    kind = models.CharField(max_length=10, choices=MediaKind.choices)
    status = models.CharField(max_length=12, choices=MediaStatus.choices, default=MediaStatus.UPLOADING)
    original_key = models.CharField(max_length=300, unique=True)  # private bucket
    processed = models.JSONField(default=dict)  # sizes and keys made by the worker
    content_type = models.CharField(max_length=80)
    size_bytes = models.PositiveBigIntegerField(null=True)
    duration_seconds = models.PositiveSmallIntegerField(null=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "listing_media"
        ordering = ["sort_order", "id"]


class EditStatus(models.TextChoices):
    DRAFT = "draft", "Draft"  # the seller is still making changes
    PENDING = "pending", "Pending"
    APPROVED = "approved", "Approved"
    REJECTED = "rejected", "Rejected"
    CANCELLED = "cancelled", "Cancelled"


class ListingEdit(models.Model):
    """A pending change to a live post. Buyers keep seeing the approved version until it is approved."""

    listing = models.ForeignKey(Listing, on_delete=models.CASCADE, related_name="edits")
    data = models.JSONField(default=dict)  # changed detail fields, plus "remove_media_ids"
    status = models.CharField(max_length=10, choices=EditStatus.choices, default=EditStatus.DRAFT)
    # Status of the post when the edit was submitted; a rejected edit returns the post to it.
    from_status = models.CharField(max_length=16, choices=ListingStatus.choices, blank=True, default="")
    submitted_at = models.DateTimeField(null=True)
    rejection_reason = models.ForeignKey(
        "catalog.RejectionReason", on_delete=models.PROTECT, null=True, related_name="+"
    )
    rejection_note = models.CharField(max_length=300, blank=True, default="")
    decided_by = models.ForeignKey("accounts.Staff", on_delete=models.PROTECT, null=True, related_name="+")
    decided_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "listing_edits"
        constraints = [
            models.UniqueConstraint(
                fields=["listing"],
                condition=Q(status__in=["draft", "pending"]),
                name="listing_edits_one_open",
            )
        ]


class ActorType(models.TextChoices):
    USER = "user", "User"
    STAFF = "staff", "Staff"
    SYSTEM = "system", "System"


class ListingStatusHistory(models.Model):
    listing = models.ForeignKey(Listing, on_delete=models.CASCADE, related_name="history")
    from_status = models.CharField(max_length=16, choices=ListingStatus.choices, blank=True, default="")
    to_status = models.CharField(max_length=16, choices=ListingStatus.choices)
    actor_type = models.CharField(max_length=8, choices=ActorType.choices)
    actor_id = models.BigIntegerField(null=True)
    note = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "listing_status_history"
        ordering = ["id"]
