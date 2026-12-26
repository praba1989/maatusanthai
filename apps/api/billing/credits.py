"""The credit service. Every balance change happens here, in one transaction, with a ledger row."""

from dataclasses import dataclass

from django.db import IntegrityError, transaction

from accounts.models import User
from billing.models import CreditBalance, CreditLedger, LedgerReason
from core.errors import ApiError


@dataclass(frozen=True)
class Change:
    kind: str
    delta: int
    reason: str
    ref_type: str = ""
    ref_id: str = ""
    idempotency_key: str | None = None


def balance_of(user: User, kind: str) -> int:
    row = CreditBalance.objects.filter(user=user, kind=kind).values_list("balance", flat=True).first()
    return row or 0


def set_balance(user: User, kind: str, balance: int) -> tuple[int, int]:
    """An admin sets the number a user has left. Returns the old and the new balance. Safe to send twice."""
    with transaction.atomic():
        CreditBalance.objects.get_or_create(user=user, kind=kind)
        old = CreditBalance.objects.select_for_update().get(user=user, kind=kind).balance
        if balance != old:
            apply(user, Change(kind, balance - old, LedgerReason.ADJUSTMENT))
    return old, balance


def apply(user: User, change: Change) -> CreditLedger | None:
    """Applies one change. Returns None when the idempotency key was already used.

    Must run inside the caller's transaction when other rows change with it.
    """
    if change.delta == 0:
        raise ValueError("A credit change must not be zero.")
    with transaction.atomic():
        if (
            change.idempotency_key
            and CreditLedger.objects.filter(idempotency_key=change.idempotency_key).exists()
        ):
            return None
        balance, _ = CreditBalance.objects.select_for_update().get_or_create(user=user, kind=change.kind)
        new_balance = balance.balance + change.delta
        if new_balance < 0:
            raise ApiError(409, "not_enough_credits", "Not enough balance", {"kind": change.kind})
        balance.balance = new_balance
        balance.save(update_fields=["balance", "updated_at"])
        try:
            with transaction.atomic():
                return CreditLedger.objects.create(
                    user=user,
                    kind=change.kind,
                    delta=change.delta,
                    balance_after=new_balance,
                    reason=change.reason,
                    ref_type=change.ref_type,
                    ref_id=change.ref_id,
                    idempotency_key=change.idempotency_key,
                )
        except IntegrityError:
            # Another request used the same key at the same moment; undo this change.
            if change.idempotency_key:
                transaction.set_rollback(True)
                return None
            raise
