import threading

import pytest
from django.db import connection

from billing import credits
from billing.models import CreditLedger
from core.errors import ApiError
from listings import service
from tests import factories as f


@pytest.mark.django_db(transaction=True)
def test_two_approvals_at_the_same_moment_use_one_post(seeded: None) -> None:
    f.payments(True)
    item = f.listing(status="pending")
    f.give_posts(item.seller, 5)
    moderators = [f.staff(), f.staff()]
    start = threading.Barrier(2)
    results: list[str] = []

    def approve(staff_index: int) -> None:
        start.wait()
        try:
            service.approve(moderators[staff_index], item.pk)
            results.append("approved")
        except ApiError as exc:
            results.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=approve, args=(i,)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert sorted(results) == ["already_decided", "approved"]
    assert credits.balance_of(item.seller, "post") == 4
    assert CreditLedger.objects.filter(reason="post_live").count() == 1
