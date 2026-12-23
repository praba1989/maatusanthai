"""Push and in-app text in Tamil and English. Never a phone number or exact location."""

TEXT: dict[str, dict[str, tuple[str, str]]] = {
    "new_listing": {
        "ta": ("புதிய {animal} விற்பனைக்கு", "{village} அருகில் ₹{price}. பார்க்கத் தொடவும்."),
        "en": ("New {animal} for sale", "Near {village} for ₹{price}. Tap to see."),
    },
    "new_listings_combined": {
        "ta": ("{count} புதிய கால்நடைகள்", "உங்கள் பகுதியில் {count} புதிய கால்நடைகள் விற்பனைக்கு வந்துள்ளன."),
        "en": ("{count} new animals", "{count} new animals are for sale near you."),
    },
    "enquiry": {
        "ta": ("உங்கள் {animal} குறித்து விசாரணை", "{name} உங்களைத் தொடர்பு கொண்டார்."),
        "en": ("Enquiry about your {animal}", "{name} contacted you."),
    },
    "visit_request": {
        "ta": ("நேரில் பார்க்க கோரிக்கை", "{name} உங்கள் {animal}யை நேரில் பார்க்க விரும்புகிறார்."),
        "en": ("Visit request", "{name} wants to visit your {animal}."),
    },
    "visit_accepted": {
        "ta": ("கோரிக்கை ஏற்கப்பட்டது", "விற்பவர் உங்கள் வருகையை ஏற்றுக்கொண்டார். இடத்தைப் பார்க்கத் தொடவும்."),
        "en": ("Visit accepted", "The seller accepted your visit. Tap to see the place."),
    },
    "visit_declined": {
        "ta": ("கோரிக்கை ஏற்கப்படவில்லை", "விற்பவர் இப்போது வருகையை ஏற்கவில்லை."),
        "en": ("Visit declined", "The seller declined your visit for now."),
    },
    "hold_soon": {
        "ta": ("3 நாளில் பதிவு நிறுத்தப்படும்", "உங்கள் {animal} பதிவு 3 நாளில் நிறுத்தி வைக்கப்படும்."),
        "en": ("Post goes on hold in 3 days", "Your {animal} post goes on hold in 3 days."),
    },
    "on_hold": {
        "ta": ("பதிவு நிறுத்தி வைக்கப்பட்டது", "உங்கள் {animal} பதிவு 30 நாள் முடிந்தது. மீண்டும் இயக்கலாம்."),
        "en": ("Post on hold", "Your {animal} post finished its 30 days. You can activate it again."),
    },
}


def render(kind: str, language: str, **values: str | int) -> tuple[str, str]:
    title, body = TEXT[kind].get(language) or TEXT[kind]["en"]
    return title.format(**values), body.format(**values)


def rupees(paise: int | None) -> str:
    """Indian digit grouping: 1,25,000."""
    if not paise:
        return "-"
    digits = str(round(paise / 100))
    if len(digits) <= 3:
        return digits
    head, tail = digits[:-3], digits[-3:]
    groups: list[str] = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ",".join(groups) + "," + tail
