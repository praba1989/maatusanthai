import ipaddress

from django_bolt import Request


def client_ip(request: Request) -> str | None:
    """The caller's IP address, or None when it is missing or not a valid address."""
    meta = getattr(request, "META", None) or {}
    value = meta.get("REMOTE_ADDR") if isinstance(meta, dict) else None
    if not isinstance(value, str):
        return None
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None
