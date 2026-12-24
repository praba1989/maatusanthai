"""Accounts, login and admin staff.

Phone numbers are personal data: never log them and never return them outside the unlock API.
"""

from django.db import models
from django.db.models import Q


class Language(models.TextChoices):
    TAMIL = "ta", "Tamil"
    ENGLISH = "en", "English"


class AccountType(models.TextChoices):
    FARMER = "farmer", "Farmer"
    TRADER = "trader", "Trader"
    BROKER = "broker", "Broker"  # may also post animals for the sellers in their own list


class User(models.Model):
    """One mobile number is one account. Every account can buy and sell."""

    # Null after the account is deleted, so the number can register again.
    phone = models.CharField(max_length=16, unique=True, null=True)  # noqa: DJ001 (NULL keeps it unique)
    alternate_phone = models.CharField(max_length=16, blank=True, default="")
    name = models.CharField(max_length=80, blank=True, default="")
    language = models.CharField(max_length=2, choices=Language.choices, default=Language.TAMIL)
    account_type = models.CharField(max_length=10, choices=AccountType.choices, blank=True, default="")
    state = models.ForeignKey("locations.State", on_delete=models.PROTECT, null=True, related_name="+")
    district = models.ForeignKey("locations.District", on_delete=models.PROTECT, null=True, related_name="+")
    taluk = models.ForeignKey("locations.Taluk", on_delete=models.PROTECT, null=True, related_name="+")
    village = models.ForeignKey("locations.Village", on_delete=models.PROTECT, null=True, related_name="+")
    # Empty until the user sets a PIN, and after a login with a code (forgotten PIN).
    pin_hash = models.CharField(max_length=256, blank=True, default="", db_default="")
    pin_attempts = models.PositiveSmallIntegerField(default=0, db_default=0)
    # Set when an admin rejects this broker: no new posts, and the live ones are hidden from buyers.
    broker_rejected_at = models.DateTimeField(null=True)
    # For app store reviewers: sees only demo posts, and nobody else sees its posts.
    is_demo = models.BooleanField(default=False, db_default=False)
    profile_completed_at = models.DateTimeField(null=True)
    deleted_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return f"user:{self.pk}"

    @property
    def is_active(self) -> bool:
        return self.deleted_at is None


class OtpRequest(models.Model):
    """One OTP sent to one phone. The phone and the code are stored only as keyed hashes."""

    phone_hash = models.CharField(max_length=64, db_index=True)
    code_hash = models.CharField(max_length=64)
    ip = models.GenericIPAddressField(null=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "otp_requests"
        indexes = [models.Index(fields=["ip", "created_at"], name="otp_requests_ip_created_idx")]


class LoginTry(models.Model):
    """One wrong PIN or one check of a number, for the limit per IP address. Kept for a day."""

    ip = models.GenericIPAddressField()
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "login_tries"
        indexes = [models.Index(fields=["ip", "created_at"], name="login_tries_ip_created_idx")]


class RefreshToken(models.Model):
    """Refresh tokens rotate: each use replaces the token. Reusing an old one revokes its whole family."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True, related_name="refresh_tokens")
    staff = models.ForeignKey("Staff", on_delete=models.CASCADE, null=True, related_name="refresh_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    family = models.UUIDField(db_index=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True)
    revoked_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "refresh_tokens"
        constraints = [
            models.CheckConstraint(
                condition=(Q(user__isnull=False) & Q(staff__isnull=True))
                | (Q(user__isnull=True) & Q(staff__isnull=False)),
                name="refresh_tokens_one_owner",
            )
        ]


class FreeGrantClaim(models.Model):
    """Records that a phone number already got its free posts and contacts. Kept after account deletion."""

    phone_hash = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "free_grant_claims"


class BrokerSeller(models.Model):
    """A person a broker sells for. Only that broker and the admins may see the name and number."""

    broker = models.ForeignKey(User, on_delete=models.CASCADE, related_name="broker_sellers")
    name = models.CharField(max_length=80)
    phone = models.CharField(max_length=16)
    village = models.ForeignKey("locations.Village", on_delete=models.PROTECT, related_name="+")
    # When the broker confirmed that this person agreed to the sale and to sharing these details.
    consent_at = models.DateTimeField()
    # The name and number are erased when the broker removes the person. Old posts keep the row.
    removed_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "broker_sellers"
        indexes = [models.Index(fields=["phone"], name="broker_sellers_phone_idx")]
        constraints = [
            models.UniqueConstraint(
                fields=["broker", "phone"],
                condition=Q(removed_at__isnull=True),
                name="broker_sellers_phone_uniq",
            )
        ]


class BrokerRejection(models.Model):
    """A rejected broker's number, as a keyed hash. Kept, so a new account does not undo the decision."""

    phone_hash = models.CharField(max_length=64, unique=True)
    staff = models.ForeignKey("Staff", on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "broker_rejections"


class StaffRole(models.TextChoices):
    MODERATOR = "moderator", "Moderator"
    SUPER_ADMIN = "super_admin", "Super admin"


class Staff(models.Model):
    """Admin panel accounts. Separate from app users."""

    email = models.EmailField(unique=True)
    name = models.CharField(max_length=80)
    password_hash = models.CharField(max_length=256)
    role = models.CharField(max_length=16, choices=StaffRole.choices)
    active = models.BooleanField(default=True)
    last_login_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "staff"

    def __str__(self) -> str:
        return f"staff:{self.pk}"


class AuditLog(models.Model):
    """A record of every admin action. Never store phone numbers or exact locations in `data`."""

    staff = models.ForeignKey(Staff, on_delete=models.PROTECT, null=True, related_name="audit_logs")
    action = models.CharField(max_length=64)
    target_type = models.CharField(max_length=32, blank=True, default="")
    target_id = models.CharField(max_length=64, blank=True, default="")
    data = models.JSONField(default=dict)
    ip = models.GenericIPAddressField(null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "audit_logs"
        ordering = ["-id"]
        indexes = [models.Index(fields=["target_type", "target_id"], name="audit_logs_target_idx")]
