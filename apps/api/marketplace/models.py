"""Buyer actions: contact unlocks, enquiries, favourites and reports."""

from django.db import models


class ContactUnlock(models.Model):
    """One contact unlocks one seller for all their animals."""

    buyer = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="unlocks_made")
    seller = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="unlocks_received")
    listing = models.ForeignKey("listings.Listing", on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    # A moderator can return a contact (wrong number, or already sold). The contact is refunded and
    # the unlock no longer counts, so unlocking the same seller again uses a new contact.
    returned_at = models.DateTimeField(null=True)
    returned_by = models.ForeignKey("accounts.Staff", on_delete=models.PROTECT, null=True, related_name="+")
    return_reason = models.CharField(max_length=40, blank=True, default="")

    class Meta:
        db_table = "contact_unlocks"
        constraints = [
            models.UniqueConstraint(
                fields=["buyer", "seller"],
                condition=models.Q(returned_at__isnull=True),
                name="contact_unlocks_buyer_seller_uniq",
            ),
            models.CheckConstraint(
                condition=~models.Q(buyer=models.F("seller")), name="contact_unlocks_not_self"
            ),
        ]


class EnquiryKind(models.TextChoices):
    CALL = "call", "Call"
    WHATSAPP = "whatsapp", "WhatsApp"
    VISIT = "visit", "Visit request"


class VisitStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    ACCEPTED = "accepted", "Accepted"
    DECLINED = "declined", "Declined"


class Enquiry(models.Model):
    listing = models.ForeignKey("listings.Listing", on_delete=models.CASCADE, related_name="enquiries")
    buyer = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="enquiries")
    kind = models.CharField(max_length=10, choices=EnquiryKind.choices)
    visit_status = models.CharField(max_length=10, choices=VisitStatus.choices, blank=True, default="")
    decided_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "enquiries"
        indexes = [models.Index(fields=["listing", "buyer"], name="enquiries_listing_buyer_idx")]
        constraints = [
            models.UniqueConstraint(
                fields=["listing", "buyer"],
                condition=models.Q(kind="visit", visit_status="pending"),
                name="enquiries_one_pending_visit",
            )
        ]


class Favourite(models.Model):
    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="favourites")
    listing = models.ForeignKey("listings.Listing", on_delete=models.CASCADE, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "favourites"
        constraints = [
            models.UniqueConstraint(fields=["user", "listing"], name="favourites_user_listing_uniq")
        ]


class ReportReason(models.TextChoices):
    FAKE = "fake", "Fake or misleading"
    SOLD = "sold", "Already sold"
    WRONG_NUMBER = "wrong_number", "Wrong phone number"
    SLAUGHTER = "slaughter", "For slaughter"
    ABUSE = "abuse", "Abusive or unsafe"
    OTHER = "other", "Other"


class ReportStatus(models.TextChoices):
    OPEN = "open", "Open"
    ACTIONED = "actioned", "Actioned"
    DISMISSED = "dismissed", "Dismissed"


class Report(models.Model):
    listing = models.ForeignKey("listings.Listing", on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey("accounts.User", on_delete=models.PROTECT, related_name="+")
    reason = models.CharField(max_length=40, choices=ReportReason.choices)
    note = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=10, choices=ReportStatus.choices, default=ReportStatus.OPEN)
    handled_by = models.ForeignKey("accounts.Staff", on_delete=models.PROTECT, null=True, related_name="+")
    handled_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "reports"
        constraints = [
            models.UniqueConstraint(
                fields=["listing", "reporter"],
                condition=models.Q(status="open"),
                name="reports_one_open_per_reporter",
            )
        ]
