"""Push and in-app text in Tamil and English. Never a phone number or exact location."""

TEXT: dict[str, dict[str, tuple[str, str]]] = {
    "new_listing": {
        "ta": ("புதிய {animal} விற்பனைக்கு", "{area} அருகில் ₹{price}. பார்க்கத் தொடவும்."),
        "en": ("New {animal} for sale", "Near {area} for ₹{price}. Tap to see."),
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
        "ta": ("நேரில் பார்க்க கோரிக்கை", "{name} உங்கள் கால்நடையை நேரில் பார்க்க விரும்புகிறார்: {animal}."),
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
    "sale_question": {
        "ta": (
            "இன்னும் விற்பனைக்கு உள்ளதா?",
            "உங்கள் {animal} பதிவு: 2 நாளில் பதில் சொல்லுங்கள். இல்லையென்றால் பதிவு மறைக்கப்படும்.",
        ),
        "en": ("Still for sale?", "Your {animal} post: please answer within 2 days, or it will be hidden."),
    },
    "sale_hidden": {
        "ta": (
            "பதிவு மறைக்கப்பட்டது",
            "உங்கள் {animal} பதிவுக்குப் பதில் வரவில்லை. இன்னும் விற்பனைக்கு என்றால் மீண்டும் காட்டலாம், இலவசம்.",
        ),
        "en": (
            "Post hidden",
            "We got no answer about your {animal} post. If it is still for sale, show it again for free.",
        ),
    },
    "post_approved": {
        "ta": ("பதிவு ஏற்கப்பட்டது", "உங்கள் {animal} பதிவு இப்போது வாங்குபவர்களுக்குத் தெரியும்."),
        "en": ("Post approved", "Buyers can now see your {animal} post."),
    },
    "post_needs_plan": {
        "ta": ("பதிவு ஏற்கப்பட்டது", "உங்கள் {animal} பதிவை வெளியிட ஒரு திட்டத்தை வாங்கி, பதிவை இயக்கவும்."),
        "en": ("Post approved", "To show your {animal} post to buyers, buy a plan and activate it."),
    },
    "post_rejected": {
        "ta": ("பதிவு ஏற்கப்படவில்லை", "{animal}: {reason}. திருத்தி மீண்டும் அனுப்பலாம்."),
        "en": ("Post not approved", "{animal}: {reason}. You can correct it and send it again."),
    },
    "post_removed": {
        "ta": ("பதிவு நீக்கப்பட்டது", "உங்கள் {animal} பதிவை எங்கள் குழு நீக்கியது. வாங்குபவர்கள் இனி அதைப் பார்க்க முடியாது."),
        "en": ("Post removed", "Our team removed your {animal} post. Buyers can no longer see it."),
    },
    "changes_approved": {
        "ta": ("மாற்றங்கள் ஏற்கப்பட்டன", "உங்கள் {animal} பதிவில் புதிய விவரங்கள் சேர்க்கப்பட்டன."),
        "en": ("Changes approved", "Your {animal} post now has the new details."),
    },
    "changes_on_hold": {
        "ta": (
            "மாற்றங்கள் ஏற்கப்பட்டன",
            "உங்கள் {animal} பதிவு நிறுத்தி வைக்கப்பட்டுள்ளது. வாங்குபவர்களுக்குக் காட்ட அதை இயக்கவும்.",
        ),
        "en": ("Changes approved", "Your {animal} post is on hold. Activate it to show it to buyers."),
    },
    "changes_rejected": {
        "ta": ("மாற்றங்கள் ஏற்கப்படவில்லை", "{animal}: {reason}. உங்கள் பழைய விவரங்கள் அப்படியே உள்ளன."),
        "en": ("Changes not approved", "{animal}: {reason}. Your earlier details are unchanged."),
    },
    # Written by our team in the admin panel.
    "staff_message": {
        "ta": ("மாட்டுச் சந்தை குழுவின் செய்தி", "{text}"),
        "en": ("Message from the MaatuSanthai team", "{text}"),
    },
    "staff_message_post": {
        "ta": ("உங்கள் {animal} பதிவு பற்றிய செய்தி", "{text}"),
        "en": ("Message about your {animal} post", "{text}"),
    },
    "broker_rejected": {
        "ta": (
            "தரகர் கணக்கு நிறுத்தப்பட்டது",
            "எங்கள் குழு உங்கள் தரகர் கணக்கை ஏற்கவில்லை. உங்கள் பதிவுகள் வாங்குபவர்களுக்குத் தெரியாது.",
        ),
        "en": (
            "Broker account stopped",
            "Our team did not accept your broker account. Buyers cannot see your posts.",
        ),
    },
    "broker_restored": {
        "ta": ("தரகர் கணக்கு மீண்டும் இயங்குகிறது", "உங்கள் பதிவுகள் மீண்டும் வாங்குபவர்களுக்குத் தெரியும்."),
        "en": ("Broker account active again", "Buyers can see your live posts again."),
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
