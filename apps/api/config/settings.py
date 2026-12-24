import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

from celery.schedules import crontab

from config.env import csv, flag, optional, required

BASE_DIR = Path(__file__).resolve().parent.parent

TESTING = "pytest" in sys.modules
ENVIRONMENT = optional("NODE_ENV", "development")
DEBUG = ENVIRONMENT == "development" and not TESTING

# Django's own signing key. JWT secrets are separate (Phase 1).
SECRET_KEY = required("DJANGO_SECRET_KEY")
ALLOWED_HOSTS = ["*"] if DEBUG or TESTING else csv("ALLOWED_HOSTS")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django_bolt",
    "core",
    "locations",
    "catalog",
    "accounts",
    "listings",
    "billing",
    "marketplace",
    "notifications",
]

BOLT_API = ["config.api:api"]


def _database(url: str) -> dict[str, object]:
    parsed = urlparse(url)
    if parsed.scheme not in {"postgres", "postgresql"}:
        raise RuntimeError("DATABASE_URL must be a postgres:// URL")
    return {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": parsed.path.lstrip("/"),
        "USER": unquote(parsed.username or ""),
        "PASSWORD": unquote(parsed.password or ""),
        "HOST": parsed.hostname or "localhost",
        "PORT": str(parsed.port or 5432),
        "CONN_MAX_AGE": 60,
        "TEST": {"NAME": urlparse(optional("DATABASE_URL_TEST", url)).path.lstrip("/")},
    }


DATABASES_URL = required("DATABASE_URL")
DATABASES = {"default": _database(DATABASES_URL)}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Store times in UTC. Apps show them in Asia/Kolkata.
USE_TZ = True
TIME_ZONE = "UTC"
DISPLAY_TIME_ZONE = "Asia/Kolkata"
LANGUAGE_CODE = "en"
USE_I18N = False

REDIS_URL = required("REDIS_URL")

S3_ENDPOINT = required("S3_ENDPOINT")
S3_REGION = required("S3_REGION")
S3_ACCESS_KEY_ID = required("S3_ACCESS_KEY_ID")
S3_SECRET_ACCESS_KEY = required("S3_SECRET_ACCESS_KEY")
S3_BUCKET_PUBLIC = required("S3_BUCKET_PUBLIC")
S3_BUCKET_PRIVATE = required("S3_BUCKET_PRIVATE")
S3_FORCE_PATH_STYLE = flag("S3_FORCE_PATH_STYLE")
MEDIA_PUBLIC_BASE_URL = optional("MEDIA_PUBLIC_BASE_URL")
# true: published files get a public-read ACL (local store).
# false: public access is set on the bucket itself (Cloudflare R2 has no object ACLs).
S3_PUBLIC_OBJECT_ACL = flag("S3_PUBLIC_OBJECT_ACL", default=True)

# --- Login ---
JWT_ACCESS_SECRET = required("JWT_ACCESS_SECRET")
JWT_REFRESH_SECRET = required("JWT_REFRESH_SECRET")  # key for hashing refresh tokens
PHONE_HASH_KEY = required("PHONE_HASH_KEY")  # key for hashing phone numbers and OTP codes
ACCESS_TOKEN_SECONDS = 15 * 60
USER_REFRESH_TOKEN_DAYS = 60
STAFF_REFRESH_TOKEN_DAYS = 7

# OTP. These limits are defaults chosen in Phase 1; PLAN.md does not fix them yet.
# Codes: "whatsapp" in production, "dev" (always 123456) in development and tests.
OTP_PROVIDER = "dev" if TESTING else optional("OTP_PROVIDER", "dev")
WHATSAPP_ACCESS_TOKEN = optional("WHATSAPP_ACCESS_TOKEN", "")
WHATSAPP_PHONE_NUMBER_ID = optional("WHATSAPP_PHONE_NUMBER_ID", "")
WHATSAPP_BUSINESS_ACCOUNT_ID = optional("WHATSAPP_BUSINESS_ACCOUNT_ID", "")
WHATSAPP_TEMPLATE = "login_code"

# Push: "fcm" in staging and production, "fake" in development and tests.
PUSH_PROVIDER = "fake" if TESTING else optional("PUSH_PROVIDER", "fake")
FCM_PROJECT_ID = optional("FCM_PROJECT_ID", "")
FCM_SERVICE_ACCOUNT_FILE = optional("FCM_SERVICE_ACCOUNT_FILE", "")
NEW_ANIMAL_ALERTS_PER_DAY = 3

# Payments: "google_play" in staging and production, "fake" in development and tests.
PAYMENT_PROVIDER = "fake" if TESTING else optional("PAYMENT_PROVIDER", "fake")
GOOGLE_PLAY_PACKAGE_NAME = optional("GOOGLE_PLAY_PACKAGE_NAME", "com.maatusanthai.app")
GOOGLE_PLAY_SERVICE_ACCOUNT_FILE = optional("GOOGLE_PLAY_SERVICE_ACCOUNT_FILE", "")
GOOGLE_PLAY_PUBSUB_AUDIENCE = optional("GOOGLE_PLAY_PUBSUB_AUDIENCE", "")  # the webhook URL
GOOGLE_PLAY_PUBSUB_EMAIL = optional("GOOGLE_PLAY_PUBSUB_EMAIL", "")  # the push subscription's service account
# Phase 7 uses test purchases only. Turn real purchases on only after the launch conditions are met.
ALLOW_REAL_PURCHASES = optional("ALLOW_REAL_PURCHASES", "false") == "true"
ALERT_WINDOW_START_HOUR = 7  # India time
ALERT_WINDOW_END_HOUR = 20
OTP_LENGTH = 6
OTP_TTL_SECONDS = 5 * 60
OTP_MAX_ATTEMPTS = 5  # the sixth wrong attempt is refused
OTP_RESEND_SECONDS = 60
OTP_MAX_PER_PHONE_PER_HOUR = 5
OTP_MAX_PER_PHONE_PER_DAY = 10
OTP_MAX_PER_IP_PER_HOUR = 30

# PIN login. After this many wrong PINs only a code opens the account.
PIN_MAX_ATTEMPTS = 5
# Wrong PINs and checks of a number. Many phones share one address on mobile networks, so not too low.
PIN_MAX_TRIES_PER_IP_PER_HOUR = 60

# Version of the seller declaration text. Change it when the text changes.
DECLARATION_VERSION = "2026-12-v1"

CORS_ALLOWED_ORIGINS = csv("CORS_ORIGINS")
CORS_ALLOW_HEADERS = ["Content-Type", "Authorization", "Accept-Language"]

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = None
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TIMEZONE = "UTC"
CELERY_TASK_ALWAYS_EAGER = TESTING
CELERY_BEAT_SCHEDULE = {
    "listings-expiry": {"task": "listings.run_expiry", "schedule": 15 * 60},
    "listings-still-for-sale": {"task": "listings.ask_still_for_sale", "schedule": 15 * 60},
    "listings-cleanup-uploads": {"task": "listings.cleanup_stale_uploads", "schedule": 60 * 60},
    # Sunday 23:30 in India is Sunday 18:00 UTC.
    "listings-cleanup-ended": {
        "task": "listings.cleanup_ended_posts",
        "schedule": crontab(day_of_week="sun", hour=18, minute=0),
    },
    "notifications-deliver": {"task": "notifications.deliver_due", "schedule": 5 * 60},
    "notifications-hold-soon": {"task": "notifications.hold_reminders", "schedule": 60 * 60},
    "billing-consume": {"task": "billing.consume_paid", "schedule": 15 * 60},
    "billing-voided": {"task": "billing.check_voided", "schedule": 6 * 60 * 60},
    "billing-ledger": {"task": "billing.check_ledger", "schedule": 24 * 60 * 60},
}

# Never log phone numbers, OTPs or exact locations.
ALERT_WEBHOOK_URL = optional("ALERT_WEBHOOK_URL")
_handlers: dict[str, dict[str, object]] = {
    "console": {"class": "logging.StreamHandler", "formatter": "plain"}
}
if ALERT_WEBHOOK_URL and not TESTING:
    _handlers["alerts"] = {
        "()": "core.alerts.WebhookAlertHandler",
        "url": ALERT_WEBHOOK_URL,
        "environment": ENVIRONMENT,
    }
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
    "handlers": _handlers,
    "root": {"handlers": list(_handlers), "level": "INFO"},
    # The access log has request paths with search filters; outside development keep only problems.
    "loggers": {"django.server": {"level": "INFO" if DEBUG else "WARNING"}},
}
