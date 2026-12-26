"""One simple spelling for a place name, so different spellings of the same sound match.

"Kathirimangalam" and "Kadirimangalam", "Tirupathur" and "Tiruppattur", and the same name typed in
Tamil letters all get the same key. Tamil writes t/d, k/g, p/b and ch/s with one letter each, so the
English letters are joined in the same way.
"""

import re

_TAMIL_CONSONANTS = {
    "க": "k", "ங": "n", "ச": "s", "ஞ": "n", "ட": "t", "ண": "n", "த": "t", "ந": "n", "ப": "p", "ம": "m",
    "ய": "y", "ர": "r", "ல": "l", "வ": "v", "ழ": "l", "ள": "l", "ற": "r", "ன": "n",
    "ஜ": "s", "ஷ": "s", "ஸ": "s", "ஹ": "h", "ஶ": "s",
}  # fmt: skip
_TAMIL_VOWELS = {
    "அ": "a", "ஆ": "a", "இ": "i", "ஈ": "i", "உ": "u", "ஊ": "u",
    "எ": "e", "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
}  # fmt: skip
_TAMIL_SIGNS = {
    "\u0bbe": "a", "\u0bbf": "i", "\u0bc0": "i", "\u0bc1": "u", "\u0bc2": "u", "\u0bc6": "e",
    "\u0bc7": "e", "\u0bc8": "ai", "\u0bca": "o", "\u0bcb": "o", "\u0bcc": "au", "\u0bcd": "",
}  # fmt: skip

# In this order: the longer spellings first.
_ENGLISH = (
    ("zh", "l"), ("sh", "s"), ("ch", "s"), ("th", "t"), ("dh", "t"), ("bh", "p"), ("ph", "p"), ("kh", "k"),
    ("gh", "k"), ("oo", "u"), ("ee", "i"), ("c", "k"), ("q", "k"), ("g", "k"), ("d", "t"), ("b", "p"),
    ("j", "s"), ("z", "s"), ("w", "v"),
)  # fmt: skip


def _from_tamil(text: str) -> str:
    out: list[str] = []
    for i, letter in enumerate(text):
        if letter in _TAMIL_CONSONANTS:
            out.append(_TAMIL_CONSONANTS[letter])
            if text[i + 1 : i + 2] not in _TAMIL_SIGNS:
                out.append("a")  # a consonant without a sign is read with "a"
        else:
            out.append(_TAMIL_VOWELS.get(letter, _TAMIL_SIGNS.get(letter, letter)))
    return "".join(out)


def search_key(name: str) -> str:
    key = _from_tamil(name).lower()
    for spelling, sound in _ENGLISH:
        key = key.replace(spelling, sound)
    key = re.sub(r"[^a-z0-9]", "", key)
    return re.sub(r"(.)\1+", r"\1", key)
