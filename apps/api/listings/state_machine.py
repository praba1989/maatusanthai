"""The listing state machine from PLAN.md section 3. Every status change goes through `transition`."""

from dataclasses import dataclass

from django.utils import timezone

from core.errors import ApiError
from listings.models import ActorType, Listing, ListingStatus, ListingStatusHistory

S = ListingStatus

# Allowed changes: from → {to}. Anything else is refused.
TRANSITIONS: dict[str, frozenset[str]] = {
    # Draft to sold is only for a broker's private post; `mark_sold` checks it.
    S.DRAFT: frozenset({S.PENDING, S.SOLD, S.REMOVED}),
    S.PENDING: frozenset({S.LIVE, S.AWAITING_PLAN, S.ON_HOLD, S.DRAFT, S.REMOVED}),
    S.AWAITING_PLAN: frozenset({S.LIVE, S.PENDING, S.REMOVED}),
    S.LIVE: frozenset({S.ON_HOLD, S.SOLD, S.REMOVED}),
    S.ON_HOLD: frozenset({S.LIVE, S.PENDING, S.SOLD, S.CLOSED, S.REMOVED}),
    S.SOLD: frozenset(),
    S.REMOVED: frozenset(),
    S.CLOSED: frozenset(),
}

FINAL = frozenset({S.SOLD, S.REMOVED, S.CLOSED})
VISIBLE_TO_BUYERS = frozenset({S.LIVE})


@dataclass(frozen=True)
class Actor:
    type: str
    id: int | None = None

    @classmethod
    def system(cls) -> "Actor":
        return cls(ActorType.SYSTEM)


def can_transition(from_status: str, to_status: str) -> bool:
    return to_status in TRANSITIONS.get(from_status, frozenset())


def transition(listing: Listing, to_status: str, actor: Actor, note: str = "") -> None:
    """Changes the status and writes a history row. The caller holds the row lock and saves other fields."""
    from_status = listing.status
    if not can_transition(from_status, to_status):
        raise ApiError(
            409,
            "invalid_status_change",
            "This action is not possible for the post now",
            {"from": from_status, "to": to_status},
        )
    listing.status = to_status
    if to_status == S.ON_HOLD:
        listing.on_hold_at = timezone.now()
    listing.save()
    ListingStatusHistory.objects.create(
        listing=listing,
        from_status=from_status,
        to_status=to_status,
        actor_type=actor.type,
        actor_id=actor.id,
        note=note[:300],
    )
