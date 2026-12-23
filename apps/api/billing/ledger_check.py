"""Checks that the ledger and the balances agree: the sum of ledger rows equals each balance."""

from django.db.models import Sum

from billing.models import CreditBalance, CreditLedger


def mismatches() -> list[tuple[int, str, int, int]]:
    """Returns (user_id, kind, balance, ledger_sum) for every disagreement."""
    sums = {
        (row["user_id"], row["kind"]): row["total"] or 0
        for row in CreditLedger.objects.values("user_id", "kind").annotate(total=Sum("delta"))
    }
    balances = {(b.user_id, b.kind): b.balance for b in CreditBalance.objects.all()}
    problems = []
    for key in sorted(set(sums) | set(balances)):
        balance, total = balances.get(key, 0), sums.get(key, 0)
        if balance != total:
            problems.append((key[0], key[1], balance, total))
    return problems
