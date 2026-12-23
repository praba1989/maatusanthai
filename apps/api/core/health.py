"""GET /health reports the database, Redis and storage. It answers 503 when one is down."""

import asyncio

import redis.asyncio as aioredis
from django.conf import settings
from django_bolt import JSON, BoltAPI
from django_bolt.auth import AllowAny
from django_bolt.health import HealthCheck, check_database

from core.storage import bucket_names, s3_client


async def check_redis() -> tuple[bool, str]:
    client = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=3, socket_timeout=3)
    try:
        await client.ping()
    finally:
        await client.aclose()
    return True, "Redis connection OK"


def _head_buckets() -> None:
    client = s3_client()
    for name in bucket_names():
        client.head_bucket(Bucket=name)


async def check_storage() -> tuple[bool, str]:
    await asyncio.to_thread(_head_buckets)
    return True, "Storage buckets OK"


def build_health_check() -> HealthCheck:
    health = HealthCheck()  # type: ignore[no-untyped-call]  # Bolt leaves __init__ unannotated
    health.add_check(check_database)
    health.add_check(check_redis)
    health.add_check(check_storage)
    return health


def register_health(api: BoltAPI) -> None:
    health = build_health_check()

    @api.get("/health", guards=[AllowAny()], tags=["health"])
    async def get_health() -> JSON:
        result = await health.run_checks()
        return JSON(result, status_code=200 if result["status"] == "healthy" else 503)
