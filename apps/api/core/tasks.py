from celery import shared_task


@shared_task(name="core.ping")
def ping() -> str:
    """Lets you check that the worker runs: `celery -A config call core.ping`."""
    return "pong"
