"""Broker rules (PLAN.md section 3, Brokers).

A broker posts animals for people in a private list. Buyers only ever get the broker's own number.
Never return a listed person's name or number outside the broker's own routes and the admin panel.
"""

from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.models import AccountType, BrokerRejection, BrokerSeller, Staff, User
from core.errors import ApiError
from core.security import normalize_indian_mobile, phone_hash
from locations.models import Village

MAX_SELLERS = 500


def check_broker(user: User) -> None:
    if user.account_type != AccountType.BROKER:
        raise ApiError(403, "broker_only", "Choose Broker in your details first")
    check_not_rejected(user)


def check_not_rejected(user: User) -> None:
    if user.broker_rejected_at is not None:
        raise ApiError(403, "broker_rejected", "Our team has stopped this account from posting")


def _open_posts(seller: BrokerSeller) -> bool:
    from listings.models import Listing
    from listings.state_machine import FINAL

    return Listing.objects.filter(broker_seller=seller).exclude(status__in=FINAL).exists()


def _clean_phone(broker: User, raw: str) -> str:
    phone = normalize_indian_mobile(raw)
    if phone is None:
        raise ApiError(400, "invalid_phone", "Enter a valid 10-digit mobile number")
    if phone in (broker.phone, broker.alternate_phone):
        raise ApiError(400, "seller_phone_is_yours", "Enter the seller's number, not your own")
    return phone


def _clean_name(raw: str) -> str:
    name = raw.strip()
    if not name:
        raise ApiError(400, "invalid_name", "Enter the seller's name")
    return name


def _village(village_id: int) -> Village:
    village = Village.objects.filter(pk=village_id, active=True).first()
    if village is None:
        raise ApiError(400, "invalid_location", "Choose the seller's village")
    return village


def lock_seller(broker: User, seller_id: int) -> BrokerSeller:
    """Call inside a transaction, so a person cannot be removed while a post is being linked."""
    seller = (
        BrokerSeller.objects.select_for_update()
        .filter(pk=seller_id, broker=broker, removed_at__isnull=True)
        .first()
    )
    if seller is None:
        raise ApiError(404, "seller_not_found", "This seller is not in your list")
    return seller


def add_seller(broker: User, name: str, phone: str, village_id: int, consent: bool) -> BrokerSeller:
    check_broker(broker)
    if not consent:
        raise ApiError(400, "seller_consent_required", "Confirm that the seller agreed")
    if BrokerSeller.objects.filter(broker=broker, removed_at__isnull=True).count() >= MAX_SELLERS:
        raise ApiError(409, "too_many_sellers", "Your list is full. Remove a seller first")
    try:
        with transaction.atomic():
            return BrokerSeller.objects.create(
                broker=broker,
                name=_clean_name(name),
                phone=_clean_phone(broker, phone),
                village=_village(village_id),
                consent_at=timezone.now(),
            )
    except IntegrityError:
        raise ApiError(409, "seller_exists", "This number is already in your list") from None


def update_seller(
    broker: User, seller_id: int, name: str | None, phone: str | None, village_id: int | None
) -> BrokerSeller:
    check_broker(broker)
    try:
        with transaction.atomic():
            seller = lock_seller(broker, seller_id)
            if name is not None:
                seller.name = _clean_name(name)
            if phone is not None:
                clean = _clean_phone(broker, phone)
                if clean != seller.phone and _open_posts(seller):
                    # Another number means another person: admins checked the posts with this one.
                    raise ApiError(409, "seller_has_posts", "This seller still has open posts")
                seller.phone = clean
            if village_id is not None:
                seller.village = _village(village_id)
            seller.save()
            return seller
    except IntegrityError:
        raise ApiError(409, "seller_exists", "This number is already in your list") from None


def remove_seller(broker: User, seller_id: int) -> None:
    """Erases the name and number. Refused while the person still has a post that has not ended."""
    with transaction.atomic():
        seller = lock_seller(broker, seller_id)
        if _open_posts(seller):
            raise ApiError(409, "seller_has_posts", "This seller still has open posts")
        _erase([seller])


def erase_all(broker: User) -> None:
    """The broker deletes the account: the listed people's details go with it."""
    _erase(list(BrokerSeller.objects.select_for_update().filter(broker=broker, removed_at__isnull=True)))


def _erase(sellers: list[BrokerSeller]) -> None:
    now = timezone.now()
    for seller in sellers:
        seller.name = ""
        seller.phone = ""
        seller.removed_at = now
        seller.save(update_fields=["name", "phone", "removed_at"])


def check_type_change(user: User, account_type: str) -> None:
    """A broker with open posts for other people stays a broker, so buyers keep seeing the label."""
    from listings.models import Listing
    from listings.state_machine import FINAL

    if user.account_type != AccountType.BROKER or account_type == AccountType.BROKER:
        return
    if Listing.objects.filter(seller=user, broker_seller__isnull=False).exclude(status__in=FINAL).exists():
        raise ApiError(409, "broker_has_posts", "First finish the posts you made for other sellers")


def reject(staff: Staff, user_id: int) -> User:
    """Stops a broker. Their live posts are hidden at once; nothing is deleted, so it can be undone."""
    with transaction.atomic():
        user = _lock_user(user_id)
        if user.broker_rejected_at is not None:
            return user  # pressing the button twice is fine
        if user.account_type != AccountType.BROKER or not user.phone:
            raise ApiError(409, "not_a_broker", "This user is not a broker")
        user.broker_rejected_at = timezone.now()
        user.save(update_fields=["broker_rejected_at", "updated_at"])
        BrokerRejection.objects.get_or_create(phone_hash=phone_hash(user.phone), defaults={"staff": staff})
        _tell(user, "broker_rejected")
        return user


def restore(user_id: int) -> User:
    with transaction.atomic():
        user = _lock_user(user_id)
        if user.broker_rejected_at is None:
            return user
        user.broker_rejected_at = None
        user.save(update_fields=["broker_rejected_at", "updated_at"])
        if user.phone:
            BrokerRejection.objects.filter(phone_hash=phone_hash(user.phone)).delete()
        _tell(user, "broker_restored")
        return user


def _lock_user(user_id: int) -> User:
    user = User.objects.select_for_update().filter(pk=user_id, deleted_at__isnull=True).first()
    if user is None:
        raise ApiError(404, "not_found", "User not found")
    return user


def _tell(user: User, kind: str) -> None:
    from notifications import events

    user_id, key = user.pk, f"{kind}:{user.pk}:{timezone.now().isoformat()}"
    transaction.on_commit(lambda: events.broker_decided(user_id, kind, key))


def carry_rejection(user: User) -> None:
    """A new account with a rejected broker's number starts as rejected."""
    if user.phone and BrokerRejection.objects.filter(phone_hash=phone_hash(user.phone)).exists():
        user.broker_rejected_at = timezone.now()
        user.save(update_fields=["broker_rejected_at", "updated_at"])
