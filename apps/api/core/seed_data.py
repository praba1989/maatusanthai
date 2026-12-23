"""Seed data. Tamil text should be checked by a native speaker before the pilot.

The locations here are SAMPLE DATA for two districts. Their codes start with "S-" so they can never
match a real LGD code. The real LGD import (Phase 9) replaces them.
"""

ANIMAL_TYPES = [
    # code, English, Tamil
    ("cow", "Cow", "பசு"),
    ("bull", "Bull", "காளை"),
    ("buffalo", "Buffalo", "எருமை"),
    ("goat", "Goat", "வெள்ளாடு"),
    ("sheep", "Sheep", "செம்மறி ஆடு"),
]

_CATTLE = [
    ("kangayam", "Kangayam", "காங்கேயம்"),
    ("umblachery", "Umblachery", "உம்பளச்சேரி"),
    ("bargur", "Bargur", "பர்கூர்"),
    ("pulikulam", "Pulikulam", "புளிக்குளம்"),
    ("alambadi", "Alambadi", "ஆலம்பாடி"),
    ("gir", "Gir", "கிர்"),
    ("sahiwal", "Sahiwal", "சாஹிவால்"),
    ("red_sindhi", "Red Sindhi", "சிவப்பு சிந்தி"),
    ("jersey", "Jersey", "ஜெர்சி"),
    ("hf", "Holstein Friesian (HF)", "ஹோல்ஸ்டீன் ஃப்ரீசியன் (HF)"),
    ("crossbred", "Crossbred", "கலப்பினம்"),
    ("local", "Local (Naatu)", "நாட்டு இனம்"),
]

BREEDS = {
    "cow": _CATTLE,
    "bull": _CATTLE,
    "buffalo": [
        ("murrah", "Murrah", "முர்ரா"),
        ("toda", "Toda", "தோடா"),
        ("crossbred", "Crossbred", "கலப்பினம்"),
        ("local", "Local (Naatu)", "நாட்டு இனம்"),
    ],
    "goat": [
        ("tellicherry", "Tellicherry", "தலைச்சேரி"),
        ("salem_black", "Salem Black", "சேலம் கருப்பு"),
        ("kanni", "Kanni Aadu", "கன்னி ஆடு"),
        ("kodi", "Kodi Aadu", "கொடி ஆடு"),
        ("boer", "Boer", "போயர்"),
        ("local", "Local (Naatu)", "நாட்டு இனம்"),
    ],
    "sheep": [
        ("mecheri", "Mecheri", "மேச்சேரி"),
        ("madras_red", "Madras Red", "சென்னை சிவப்பு"),
        ("ramnad_white", "Ramnad White", "ராமநாதபுரம் வெள்ளை"),
        ("vembur", "Vembur", "வேம்பூர்"),
        ("kilakarsal", "Kilakarsal", "கீழக்கரிசல்"),
        ("local", "Local (Naatu)", "நாட்டு இனம்"),
    ],
}

REJECTION_REASONS = [
    (
        "phone_number",
        "A phone number is shown in the text, photos or video",
        "உரை, படம் அல்லது வீடியோவில் தொலைபேசி எண் உள்ளது",
    ),
    (
        "unclear_photos",
        "Photos are not clear. Add clear photos of the animal",
        "படங்கள் தெளிவாக இல்லை. விலங்கின் தெளிவான படங்களைச் சேர்க்கவும்",
    ),
    (
        "under_six_months",
        "The animal must be over six months old",
        "விலங்கு ஆறு மாதங்களுக்கு மேல் வயதுடையதாக இருக்க வேண்டும்",
    ),
    ("slaughter", "Posts for slaughter are not allowed", "இறைச்சிக்கான விற்பனை அனுமதிக்கப்படாது"),
    ("details_mismatch", "The details do not match the photos", "விவரங்கள் படங்களுடன் பொருந்தவில்லை"),
    ("wrong_animal_type", "The animal type is wrong", "விலங்கு வகை தவறாக உள்ளது"),
    ("duplicate", "This animal is already posted", "இந்த விலங்கு ஏற்கனவே பதிவிடப்பட்டுள்ளது"),
    ("other", "Other reason. See the note", "வேறு காரணம். குறிப்பைப் பார்க்கவும்"),
]

# Plans from PLAN.md section 3. Money in paise. The Free plan is given once per phone number;
# the super admin changes its quantities (3 posts and 5 contacts in the pilot).
PRODUCTS = [
    # code, audience, English, Tamil, price_paise, quantity, is_free, popular, sort
    ("free_seller", "seller", "Free", "இலவசம்", 0, 3, True, False, 0),
    ("basic_seller", "seller", "Basic", "அடிப்படை", 9900, 1, False, False, 1),
    ("silver_seller", "seller", "Silver", "சில்வர்", 24900, 3, False, True, 2),
    ("gold_seller", "seller", "Gold", "கோல்டு", 59900, 10, False, False, 3),
    ("platinum_seller", "seller", "Platinum", "பிளாட்டினம்", 149900, 30, False, False, 4),
    ("free_buyer", "buyer", "Free", "இலவசம்", 0, 5, True, False, 0),
    ("basic_buyer", "buyer", "Basic", "அடிப்படை", 9900, 5, False, False, 1),
    ("silver_buyer", "buyer", "Silver", "சில்வர்", 19900, 12, False, True, 2),
    ("gold_buyer", "buyer", "Gold", "கோல்டு", 39900, 30, False, False, 3),
    ("platinum_buyer", "buyer", "Platinum", "பிளாட்டினம்", 79900, 75, False, False, 4),
]

SAMPLE_STATE = ("S-33", "Tamil Nadu", "தமிழ்நாடு")

# SAMPLE DATA. district → taluks → villages. Not checked against LGD.
SAMPLE_LOCATIONS = {
    ("S-33-01", "Erode", "ஈரோடு"): {
        ("S-33-01-01", "Erode", "ஈரோடு"): [
            ("S-33-01-01-001", "Chithode", "சித்தோடு"),
            ("S-33-01-01-002", "Nasiyanur", "நசியனூர்"),
            ("S-33-01-01-003", "Lakkapuram", "லக்காபுரம்"),
        ],
        ("S-33-01-02", "Perundurai", "பெருந்துறை"): [
            ("S-33-01-02-001", "Perundurai", "பெருந்துறை"),
            ("S-33-01-02-002", "Vijayamangalam", "விஜயமங்கலம்"),
            ("S-33-01-02-003", "Kanjikoil", "காஞ்சிக்கோவில்"),
        ],
        ("S-33-01-03", "Bhavani", "பவானி"): [
            ("S-33-01-03-001", "Bhavani", "பவானி"),
            ("S-33-01-03-002", "Ammapettai", "அம்மாபேட்டை"),
            ("S-33-01-03-003", "Kavindapadi", "கவுந்தப்பாடி"),
        ],
    },
    ("S-33-02", "Tiruppur", "திருப்பூர்"): {
        ("S-33-02-01", "Kangeyam", "காங்கேயம்"): [
            ("S-33-02-01-001", "Kangeyam", "காங்கேயம்"),
            ("S-33-02-01-002", "Vellakoil", "வெள்ளகோவில்"),
            ("S-33-02-01-003", "Muthur", "முத்தூர்"),
        ],
        ("S-33-02-02", "Dharapuram", "தாராபுரம்"): [
            ("S-33-02-02-001", "Dharapuram", "தாராபுரம்"),
            ("S-33-02-02-002", "Mulanur", "மூலனூர்"),
            ("S-33-02-02-003", "Kundadam", "குண்டடம்"),
        ],
        ("S-33-02-03", "Avinashi", "அவிநாசி"): [
            ("S-33-02-03-001", "Avinashi", "அவிநாசி"),
            ("S-33-02-03-002", "Cheyur", "சேயூர்"),
            ("S-33-02-03-003", "Thekkalur", "தெக்கலூர்"),
        ],
    },
}
