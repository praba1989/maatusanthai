"""Every sync route must run in a worker thread. See core/middleware.py for why."""

from config.api import api


def test_every_sync_route_runs_in_a_thread() -> None:
    on_event_loop = [
        f"{method} {path}"
        for method, path, handler_id, _ in api._routes
        if not api._handler_meta[handler_id]["is_async"] and not api._handler_meta[handler_id]["is_blocking"]
    ]
    assert on_event_loop == []
