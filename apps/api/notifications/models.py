"""Push tokens, the in-app notification list and settings. Saved buyer alerts wait until after the pilot."""

from django.db import models


class DeviceToken(models.Model):
    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="device_tokens")
    token = models.CharField(max_length=512, unique=True)
    platform = models.CharField(max_length=10, default="android")
    last_seen_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "device_tokens"


class Notification(models.Model):
    """Every push is also saved here. Text never contains a phone number or exact location."""

    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=32)
    title = models.CharField(max_length=120)
    body = models.CharField(max_length=300)
    data = models.JSONField(default=dict)
    # Makes a retried job safe: the same key never creates a second notification.
    dedupe_key = models.CharField(max_length=120, unique=True, null=True)  # noqa: DJ001
    read_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # Push delivery. New-animal alerts wait for the 7 am to 8 pm window and the daily limit.
    push_after = models.DateTimeField(null=True)  # None: no push, only the in-app list
    pushed_at = models.DateTimeField(null=True)
    combined = models.BooleanField(default=False)  # sent inside one combined message

    class Meta:
        db_table = "notifications"
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["user", "created_at"], name="notifications_user_created_idx"),
            models.Index(
                fields=["push_after"],
                condition=models.Q(pushed_at__isnull=True, push_after__isnull=False),
                name="notifications_due_idx",
            ),
        ]


class NotificationSettings(models.Model):
    user = models.OneToOneField(
        "accounts.User", on_delete=models.CASCADE, related_name="notification_settings"
    )
    new_animals = models.BooleanField(default=True)
    enquiries = models.BooleanField(default=True)
    animal_type_codes = models.JSONField(default=list)  # the types the buyer chose
    recent_animal_type_codes = models.JSONField(default=list)  # the types the buyer searched recently
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "notification_settings"
