import pytest

from accounts.models import User
from billing import credits
from billing.models import CreditBalance, CreditLedger, LedgerReason
from core.errors import ApiError

pytestmark = pytest.mark.django_db


def make_user() -> User:
    return User.objects.create(phone="+919800000001")


def test_change_writes_a_ledger_row_with_the_new_balance() -> None:
    user = make_user()
    row = credits.apply(user, credits.Change("post", 3, LedgerReason.FREE_GRANT))
    assert row is not None and row.balance_after == 3
    assert credits.balance_of(user, "post") == 3


def test_same_idempotency_key_changes_the_balance_once() -> None:
    user = make_user()
    change = credits.Change("contact", 5, LedgerReason.PURCHASE, idempotency_key="order:1")
    assert credits.apply(user, change) is not None
    assert credits.apply(user, change) is None
    assert credits.balance_of(user, "contact") == 5
    assert CreditLedger.objects.count() == 1


def test_balance_never_goes_below_zero() -> None:
    user = make_user()
    credits.apply(user, credits.Change("post", 1, LedgerReason.FREE_GRANT))
    with pytest.raises(ApiError) as caught:
        credits.apply(user, credits.Change("post", -2, LedgerReason.POST_LIVE))
    assert caught.value.status_code == 409
    assert credits.balance_of(user, "post") == 1
    assert CreditLedger.objects.count() == 1


def test_database_refuses_a_negative_balance_even_without_the_service() -> None:
    from django.db import IntegrityError, transaction

    user = make_user()
    with pytest.raises(IntegrityError), transaction.atomic():
        CreditBalance.objects.create(user=user, kind="post", balance=-1)
