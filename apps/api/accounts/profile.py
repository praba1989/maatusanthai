"""Profile rules: completing the profile gives the free posts and contacts, once per phone number."""

from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts import brokers, tokens
from accounts.models import FreeGrantClaim, User
from billing import credits
from billing.models import LedgerReason, Product
from core.errors import ApiError
from core.security import normalize_indian_mobile, phone_hash
from locations.models import Village


def set_location(user: User, state_id: int, district_id: int, taluk_id: int, village_id: int) -> None:
    village = (
        Village.objects.select_related("taluk__district__state")
        .filter(pk=village_id, active=True, taluk_id=taluk_id, taluk__district_id=district_id)
        .filter(taluk__district__state_id=state_id)
        .first()
    )
    if village is None:
        raise ApiError(400, "invalid_location", "The village does not match the taluk, district and state")
    user.village = village
    user.taluk = village.taluk
    user.district = village.taluk.district
    user.state = village.taluk.district.state


def set_alternate_phone(user: User, raw: str) -> None:
    if raw == "":
        user.alternate_phone = ""
        return
    phone = normalize_indian_mobile(raw)
    if phone is None:
        raise ApiError(400, "invalid_alternate_phone", "Enter a valid 10-digit mobile number")
    if phone == user.phone:
        raise ApiError(
            400, "alternate_phone_same", "The alternate number must be different from your login number"
        )
    user.alternate_phone = phone


def is_complete(user: User) -> bool:
    return bool(user.name and user.account_type and user.village_id)


def grant_free_once(user: User) -> bool:
    """Gives the Free plan the first time a phone number completes a profile. Returns True if given."""
    if not user.phone:
        return False
    with transaction.atomic():
        try:
            with transaction.atomic():
                FreeGrantClaim.objects.create(phone_hash=phone_hash(user.phone), user=user)
        except IntegrityError:
            return False
        for product in Product.objects.filter(is_free=True, active=True):
            if product.quantity > 0:
                credits.apply(
                    user,
                    credits.Change(
                        kind=product.credit_kind,
                        delta=product.quantity,
                        reason=LedgerReason.FREE_GRANT,
                        ref_type="product",
                        ref_id=str(product.pk),
                        idempotency_key=f"free_grant:{user.pk}:{product.credit_kind}",
                    ),
                )
    return True


def complete_if_ready(user: User) -> None:
    if user.profile_completed_at is None and is_complete(user):
        user.profile_completed_at = timezone.now()
        user.save(update_fields=["profile_completed_at", "updated_at"])
        grant_free_once(user)


def delete_account(user: User) -> None:
    """Removes personal data. The free-grant claim stays, so re-registering gives nothing again."""
    with transaction.atomic():
        tokens.revoke_all_for(user)
        user.phone = None
        user.alternate_phone = ""
        user.name = ""
        user.pin_hash = ""
        user.deleted_at = timezone.now()
        user.save(update_fields=["phone", "alternate_phone", "name", "pin_hash", "deleted_at", "updated_at"])
        _remove_posts_and_files(user)
        brokers.erase_all(user)


def _remove_posts_and_files(user: User) -> None:
    from listings import media_service
    from listings.models import Listing, ListingMedia
    from listings.state_machine import FINAL, Actor, transition

    for listing in Listing.objects.select_for_update().filter(seller=user).exclude(status__in=FINAL):
        transition(listing, "removed", Actor.system(), note="account deleted")
    media_service.delete_media_rows(list(ListingMedia.objects.filter(listing__seller=user)))
