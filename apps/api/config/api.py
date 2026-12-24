"""The one BoltAPI instance. Each app adds its routes here."""

from django_bolt import BoltAPI
from django_bolt.openapi import OpenAPIConfig

from accounts.admin_api import router as admin_router
from accounts.api import router as app_router
from accounts.broker_api import admin_router as broker_admin_router
from accounts.broker_api import router as broker_router
from adminpanel.api import router as adminpanel_router
from billing.api import admin_router as billing_admin_router
from billing.api import router as billing_router
from catalog.api import router as catalog_router
from core.errors import format_error
from core.health import register_health
from listings.api import admin_router as listings_admin_router
from listings.api import router as listings_router
from locations.api import router as locations_router
from marketplace.api import admin_router as marketplace_admin_router
from marketplace.api import router as marketplace_router
from marketplace.public_api import router as public_router
from notifications.api import router as notifications_router

# Our /admin routes are the admin panel API (there is no Django admin), so keep them in the schema.
api = BoltAPI(
    django_middleware=["core.middleware.SyncHandlersInThreads"],
    error_formatter=format_error,
    openapi_config=OpenAPIConfig(title="MaatuSanthai API", version="0.1.0", exclude_paths=["/static"]),
)

register_health(api)
api.include_router(app_router)
api.include_router(broker_router)
api.include_router(admin_router)
api.include_router(broker_admin_router)
api.include_router(catalog_router)
api.include_router(locations_router)
api.include_router(listings_router)
api.include_router(listings_admin_router)
api.include_router(adminpanel_router)
api.include_router(marketplace_router)
api.include_router(public_router)
api.include_router(marketplace_admin_router)
api.include_router(notifications_router)
api.include_router(billing_router)
api.include_router(billing_admin_router)
