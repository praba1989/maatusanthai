"""Plans, orders and balances. Money is whole paise. Change balances only through billing.credits."""

from django.db import models
from django.db.models import Q


class Audience(models.TextChoices):
    SELLER = "seller", "Seller"  # buys posts
    BUYER = "buyer", "Buyer"  # buys contacts


class CreditKind(models.TextChoices):
    POST = "post", "Post"
    CONTACT = "contact", "Contact"


class Product(models.Model):
    """A plan. One-time purchase. A sold plan can be turned off but not deleted."""

    code = models.CharField(max_length=40, unique=True)
    audience = models.CharField(max_length=8, choices=Audience.choices)
    name_en = models.CharField(max_length=60)
    name_ta = models.CharField(max_length=60)
    price_paise = models.PositiveBigIntegerField()
    quantity = models.PositiveIntegerField()
    is_free = models.BooleanField(default=False)  # the Free plan given once per phone number
    # The product ID set up in Google Play Console (a consumable one-time product). Empty for Free.
    play_product_id = models.CharField(max_length=100, blank=True, default="")
    popular = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    sort_order = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "products"
        ordering = ["audience", "sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["audience"], condition=Q(is_free=True), name="products_one_free_per_audience"
            ),
            models.CheckConstraint(
                condition=Q(is_free=False) | Q(price_paise=0), name="products_free_is_zero"
            ),
        ]

    @property
    def credit_kind(self) -> str:
        return CreditKind.POST if self.audience == Audience.SELLER else CreditKind.CONTACT


class OrderStatus(models.TextChoices):
    CREATED = "created", "Created"
    PENDING = "pending", "Pending"
    PAID = "paid", "Paid"
    FAILED = "failed", "Failed"
    CANCELLED = "cancelled", "Cancelled"
    REFUNDED = "refunded", "Refunded"


class Order(models.Model):
    user = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="orders")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="orders")
    provider = models.CharField(max_length=24)
    provider_ref = models.CharField(max_length=500, null=True)  # noqa: DJ001 (unique when set)
    status = models.CharField(max_length=10, choices=OrderStatus.choices, default=OrderStatus.CREATED)
    amount_paise = models.PositiveBigIntegerField()
    quantity = models.PositiveIntegerField()
    paid_at = models.DateTimeField(null=True)
    # Sent to Google Play with the purchase and checked again on verification, so a purchase
    # token cannot be used for another account. A keyed hash of the user id, never the phone.
    account_ref = models.CharField(max_length=64, default="")
    provider_order_id = models.CharField(max_length=100, blank=True, default="")
    is_test = models.BooleanField(default=False)
    consumed_at = models.DateTimeField(null=True)  # Google refunds unconsumed purchases after 3 days
    refunded_at = models.DateTimeField(null=True)
    refund_recovered = models.PositiveIntegerField(default=0)  # credits taken back
    refund_unrecovered = models.PositiveIntegerField(default=0)  # already used, so not taken back
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "orders"
        indexes = [models.Index(fields=["user", "created_at"], name="orders_user_created_idx")]
        constraints = [
            models.UniqueConstraint(fields=["provider", "provider_ref"], name="orders_provider_ref_uniq"),
        ]


class CreditBalance(models.Model):
    user = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="credit_balances")
    kind = models.CharField(max_length=8, choices=CreditKind.choices)
    balance = models.IntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "credit_balances"
        constraints = [
            models.UniqueConstraint(fields=["user", "kind"], name="credit_balances_user_kind_uniq"),
            models.CheckConstraint(condition=Q(balance__gte=0), name="credit_balances_not_negative"),
        ]


class LedgerReason(models.TextChoices):
    FREE_GRANT = "free_grant", "Free plan"
    PURCHASE = "purchase", "Purchase"
    REFUND = "refund", "Refund"
    POST_LIVE = "post_live", "Post went live"
    POST_ACTIVATE = "post_activate", "Post activated"
    CONTACT_UNLOCK = "contact_unlock", "Contact unlocked"
    CONTACT_RETURN = "contact_return", "Contact returned"
    ADJUSTMENT = "adjustment", "Admin adjustment"


class CreditLedger(models.Model):
    """One row for every balance change. The sum of `delta` equals the balance."""

    user = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="credit_ledger")
    kind = models.CharField(max_length=8, choices=CreditKind.choices)
    delta = models.IntegerField()
    balance_after = models.IntegerField()
    reason = models.CharField(max_length=16, choices=LedgerReason.choices)
    ref_type = models.CharField(max_length=32, blank=True, default="")
    ref_id = models.CharField(max_length=64, blank=True, default="")
    # Makes a retried job or webhook safe: the same key never changes a balance twice.
    idempotency_key = models.CharField(max_length=120, unique=True, null=True)  # noqa: DJ001
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "credit_ledger"
        ordering = ["id"]
        indexes = [models.Index(fields=["user", "kind"], name="credit_ledger_user_kind_idx")]
        constraints = [models.CheckConstraint(condition=~Q(delta=0), name="credit_ledger_non_zero")]


class AppSettings(models.Model):
    """App-wide settings, the same for every district. One row only."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    payments_on = models.BooleanField(default=False)
    # Posting is free unless this is on. It has an effect only while payments are on.
    posts_paid = models.BooleanField(default=False, db_default=False)
    videos_on = models.BooleanField(default=True, db_default=True)  # may sellers add a video to a post?
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "app_settings"
        constraints = [models.CheckConstraint(condition=Q(id=1), name="app_settings_single_row")]

    @classmethod
    def load(cls) -> "AppSettings":
        settings, _ = cls.objects.get_or_create(id=1)
        return settings

    @property
    def charges_posts(self) -> bool:
        return self.payments_on and self.posts_paid
