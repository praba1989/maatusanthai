from celery import shared_task

from billing import orders
from billing.ledger_check import mismatches


@shared_task(name="billing.consume_paid")
def consume_paid() -> int:
    return orders.consume_paid()


@shared_task(name="billing.check_voided")
def check_voided() -> int:
    return orders.check_voided()


@shared_task(name="billing.check_ledger")
def check_ledger() -> int:
    problems = mismatches()
    if problems:
        import logging

        logging.getLogger(__name__).error("%s balances do not match the ledger", len(problems))
    return len(problems)
