"""A broker's private list of sellers, and the admin's decision about a broker."""

from django.db.models import Count, Q
from django_bolt import Request, Router

from accounts import brokers
from accounts.auth import MODERATOR, USER, current_staff, current_user
from accounts.models import BrokerSeller, User
from accounts.schemas import BrokerDecisionOut, BrokerSellerIn, BrokerSellerOut, BrokerSellerPatchIn
from core import audit
from core.requests import client_ip
from listings.state_machine import FINAL

router = Router(prefix="/me/sellers", tags=["app"])
admin_router = Router(prefix="/admin/users", tags=["admin"])


def _rows(broker: User) -> list[BrokerSellerOut]:
    rows = (
        BrokerSeller.objects.filter(broker=broker, removed_at__isnull=True)
        .select_related("village__taluk__district")
        .annotate(open_posts=Count("listings", filter=~Q(listings__status__in=FINAL)))
        .order_by("name", "id")
    )
    return [_out(row, broker.language, row.open_posts) for row in rows]


def _out(row: BrokerSeller, language: str, open_posts: int) -> BrokerSellerOut:
    village = row.village
    places = (village, village.taluk, village.taluk.district)
    return BrokerSellerOut(
        id=row.pk,
        name=row.name,
        phone=row.phone,
        state_id=village.taluk.district.state_id,
        district_id=village.taluk.district_id,
        taluk_id=village.taluk_id,
        village_id=village.pk,
        place=", ".join(p.name_en if language == "en" else p.name_ta for p in places),
        open_posts=open_posts,
    )


def _one(broker: User, seller_id: int) -> BrokerSellerOut:
    return next(row for row in _rows(broker) if row.id == seller_id)


@router.get("", **USER)
def my_sellers(request: Request) -> list[BrokerSellerOut]:
    return _rows(current_user(request))


@router.post("", status_code=201, **USER)
def add_seller(request: Request, data: BrokerSellerIn) -> BrokerSellerOut:
    broker = current_user(request)
    row = brokers.add_seller(broker, data.name, data.phone, data.village_id, data.consent)
    return _one(broker, row.pk)


@router.patch("/{seller_id}", **USER)
def update_seller(request: Request, seller_id: int, data: BrokerSellerPatchIn) -> BrokerSellerOut:
    broker = current_user(request)
    brokers.update_seller(broker, seller_id, data.name, data.phone, data.village_id)
    return _one(broker, seller_id)


@router.delete("/{seller_id}", status_code=204, **USER)
def remove_seller(request: Request, seller_id: int) -> None:
    brokers.remove_seller(current_user(request), seller_id)


def _decided(request: Request, user: User, action: str) -> BrokerDecisionOut:
    audit.record(current_staff(request), action, target_type="user", target_id=user.pk, ip=client_ip(request))
    return BrokerDecisionOut(user_id=user.pk, broker_rejected=user.broker_rejected_at is not None)


@admin_router.post("/{user_id}/broker-reject", **MODERATOR)
def reject_broker(request: Request, user_id: int) -> BrokerDecisionOut:
    return _decided(request, brokers.reject(current_staff(request), user_id), "broker.reject")


@admin_router.post("/{user_id}/broker-restore", **MODERATOR)
def restore_broker(request: Request, user_id: int) -> BrokerDecisionOut:
    current_staff(request)
    return _decided(request, brokers.restore(user_id), "broker.restore")
