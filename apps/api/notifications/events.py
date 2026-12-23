"""Things that happen in the app and may send a notification. Each one queues a background job.

Each function takes ids, never objects, so the job reads fresh rows. Call them after the
transaction commits (transaction.on_commit), so the job never sees rows that were rolled back.
"""


def listing_first_live(listing_id: int) -> None:
    from notifications import tasks

    tasks.match_new_listing.delay(listing_id)


def listing_on_hold(listing_id: int) -> None:
    from notifications import tasks

    tasks.listing_on_hold.delay(listing_id)


def enquiry_created(enquiry_id: int) -> None:
    from notifications import tasks

    tasks.enquiry_created.delay(enquiry_id)


def visit_decided(enquiry_id: int) -> None:
    from notifications import tasks

    tasks.visit_decided.delay(enquiry_id)
