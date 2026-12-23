"""Upload limits from PLAN.md section 2. File counts per post are defaults chosen in Phase 2."""

from dataclasses import dataclass

MB = 1024 * 1024


@dataclass(frozen=True)
class KindRule:
    max_bytes: int
    max_count: int
    content_types: dict[str, str]  # content type → file extension


RULES = {
    "photo": KindRule(10 * MB, 10, {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}),
    "video": KindRule(100 * MB, 1, {"video/mp4": "mp4", "video/quicktime": "mov"}),
    "document": KindRule(10 * MB, 3, {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png"}),
}

MAX_VIDEO_SECONDS = 60
PHOTO_WIDTHS = (320, 800, 1600)
UPLOAD_URL_SECONDS = 10 * 60
STALE_UPLOAD_HOURS = 24
SIGNED_VIEW_SECONDS = 5 * 60


def sniff(head: bytes) -> str | None:
    """The real content type from the first bytes of a file."""
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if head[4:8] == b"ftyp":
        brand = head[8:12]
        return "video/quicktime" if brand == b"qt  " else "video/mp4"
    return None
