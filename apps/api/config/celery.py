"""The job worker. It runs the same Django code as the API, in its own process."""

import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("maatusanthai")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
