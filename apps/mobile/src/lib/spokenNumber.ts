/**
 * Reads a number the way people say it, in Tamil or English: "75 ஆயிரம்", "எழுபத்தைந்தாயிரம்", "1.5 லட்சம்",
 * "one lakh twenty thousand". A word it does not know gives null, so a price is never guessed.
 */

const nfc = (word: string) => word.normalize('NFC');
const WORDS = new Map<string, number[]>(); // a word can hold more than one part: "ஐந்தாயிரம்" is 5, 1000

const THOUSAND = 1000;
const LAKH = 100_000;
const HALF = 0.5;

function add(word: string, ...parts: number[]): void {
  if (!WORDS.has(nfc(word))) WORDS.set(nfc(word), parts);
}

/** "ஐந்து" becomes "ஐந்த": the last u goes when another word is joined on. */
const stem = (word: string) => word.replace(/ு$/, '');

const TAMIL: Record<number, string[]> = {
  1: ['ஒன்று', 'ஒண்ணு'], 2: ['இரண்டு', 'ரெண்டு'], 3: ['மூன்று', 'மூணு'], 4: ['நான்கு', 'நாலு'], 5: ['ஐந்து', 'அஞ்சு'],
  6: ['ஆறு'], 7: ['ஏழு'], 8: ['எட்டு'], 9: ['ஒன்பது', 'ஒம்பது'], 10: ['பத்து'],
  11: ['பதினொன்று', 'பதினொண்ணு'], 12: ['பன்னிரண்டு', 'பனிரெண்டு', 'பன்னிரெண்டு'], 13: ['பதிமூன்று', 'பதிமூணு'], 14: ['பதினான்கு', 'பதினாலு'],
  15: ['பதினைந்து', 'பதினஞ்சு'], 16: ['பதினாறு'], 17: ['பதினேழு'], 18: ['பதினெட்டு'], 19: ['பத்தொன்பது', 'பத்தொம்பது'],
  20: ['இருபது'], 30: ['முப்பது'], 40: ['நாற்பது'], 50: ['ஐம்பது'], 60: ['அறுபது'], 70: ['எழுபது'], 80: ['எண்பது'], 90: ['தொண்ணூறு'],
};
const TAMIL_TENS: Record<number, string> = { 20: 'இருபத்', 30: 'முப்பத்', 40: 'நாற்பத்', 50: 'ஐம்பத்', 60: 'அறுபத்', 70: 'எழுபத்', 80: 'எண்பத்', 90: 'தொண்ணூற்' };
const SIGN: Record<string, string> = { ஒ: 'ொ', இ: 'ி', ஐ: 'ை', அ: '', ஆ: 'ா', ஏ: 'ே', எ: 'ெ' };

for (const [tens, start] of Object.entries(TAMIL_TENS)) {
  const letter = tens === '90' ? 'ற' : 'த';
  for (const end of ['ி', 'ு']) add(`${start}${letter}${end}`, Number(tens)); // "எழுபத்தி ஐந்து"
  for (let one = 1; one <= 9; one += 1) {
    for (const word of TAMIL[one] ?? []) {
      const sign = SIGN[word.charAt(0)];
      TAMIL[Number(tens) + one] = [
        ...(TAMIL[Number(tens) + one] ?? []),
        `${start}${letter}ி${word}`, // எழுபத்திமூன்று
        ...(sign === undefined ? [] : [`${start}${letter}${sign}${word.slice(1)}`]), // எழுபத்தைந்து
      ];
    }
  }
}
for (const [value, words] of Object.entries(TAMIL)) {
  for (const word of words) {
    add(word, Number(value));
    add(`${stem(word)}ாயிரம்`, Number(value), THOUSAND);
    if (Number(value) < 10) add(`${stem(word)}ரை`, Number(value) + HALF); // ஒன்றரை
  }
}
add('ஒரு', 1);
add('ஓர்', 1);
add('இரு', 2);
add('அரை', HALF);
add('கால்', 0.25);
add('முக்கால்', 0.75);
add('ஆயிரம்', THOUSAND);
add('ஓராயிரம்', 1, THOUSAND);
add('ஈராயிரம்', 2, THOUSAND);
add('மூவாயிரம்', 3, THOUSAND);
for (const word of ['லட்சம்', 'இலட்சம்', 'லட்சங்கள்']) add(word, LAKH);
const HUNDREDS: Record<number, string[]> = {
  100: ['நூறு'], 200: ['இருநூறு', 'இரநூறு'], 300: ['முந்நூறு', 'முன்னூறு'], 400: ['நானூறு'], 500: ['ஐந்நூறு', 'ஐநூறு', 'அஞ்ஞூறு'], 600: ['அறுநூறு'], 700: ['எழுநூறு'], 800: ['எண்ணூறு', 'எண்நூறு'],
};
for (const [value, words] of Object.entries(HUNDREDS)) {
  for (const word of words) {
    add(word, Number(value));
    for (const end of ['ற்றி', 'ற்று']) add(word.replace(/று$/, end), Number(value)); // "நூற்றி இருபது"
  }
}
add('தொள்ளாயிரம்', 900);
for (const [word, parts] of [...WORDS]) {
  if (word.endsWith('ம்')) for (const end of ['த்து', 'த்தி']) add(word.replace(/ம்$/, end), ...parts); // "ஆயிரத்து", "லட்சத்து"
}

'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').forEach((word, value) => add(word, value));
'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').forEach((word, i) => add(word, (i + 2) * 10));
add('half', HALF);
add('hundred', 100);
add('thousand', THOUSAND);
for (const word of ['lakh', 'lakhs', 'lac', 'lacs']) add(word, LAKH);
add('பூஜ்யம்', 0);
add('பூஜ்ஜியம்', 0);

/** Said with a number, and it changes nothing. */
const FILLERS = new Set(
  ['and', 'a', 'rs', 'rupees', 'rupee', 'only', 'years', 'year', 'months', 'month', 'litres', 'litre', 'liters', 'liter', 'ரூபாய்', 'ரூபா', 'ரூ', 'வயது', 'வருடம்', 'வருஷம்', 'ஆண்டு', 'ஆண்டுகள்', 'மாதம்', 'மாதங்கள்', 'மாசம்', 'லிட்டர்'].map(nfc),
);
const SCALES = new Set([THOUSAND, LAKH]);

function partsOf(spoken: string): number[] | null {
  const words = nfc(spoken)
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/₹/g, ' ')
    .replace(/(\d)(?=[^\d.\s])/g, '$1 ') // "75ஆயிரம்"
    .split(/[\s,-]+/)
    .map((word) => word.replace(/\.$/, ''))
    .filter((word) => word !== '' && !FILLERS.has(word));
  const parts: number[] = [];
  for (const word of words) {
    if (/^\d+(\.\d+)?$/.test(word)) parts.push(Number(word));
    else {
      const known = WORDS.get(word);
      if (!known) return null;
      parts.push(...known);
    }
  }
  return parts.length ? parts : null;
}

/** The amount that was said, or null when it is not clear. */
export function spokenNumber(spoken: string): number | null {
  const parts = partsOf(spoken);
  if (!parts) return null;
  let total = 0;
  let current: number | null = null; // what was said since the last "thousand" or "lakh"
  let lastScale = Infinity;
  for (const part of parts) {
    if (SCALES.has(part)) {
      if (part >= lastScale) return null;
      total += (current ?? 1) * part;
      current = null;
      lastScale = part;
    } else if (current === null) {
      current = part;
    } else if (part === 100 && current >= 1 && current < 10) {
      current *= 100;
    } else {
      // "seventy five" and "two hundred fifty" belong together; "75 000" or "2 6" does not.
      const room = current > 0 && current % 100 === 0 ? 100 : current >= 20 && current < 100 && current % 10 === 0 ? 10 : 0;
      if (part <= 0 || part >= room || !Number.isInteger(part)) return null;
      current += part;
    }
  }
  if (current !== null && lastScale !== Infinity && current >= lastScale) return null;
  return Math.round((total + (current ?? 0)) * 1000) / 1000;
}

/** A mobile number said digit by digit or in groups: only its ten digits, or null. */
export function spokenPhone(spoken: string): string | null {
  const digits = nfc(spoken)
    .toLowerCase()
    .split(/[\s,+()-]+/)
    .filter(Boolean)
    .map((word) => {
      if (/^\d+$/.test(word)) return word;
      const parts = WORDS.get(word);
      return parts?.length === 1 && Number.isInteger(parts[0]) && (parts[0] ?? 10) < 10 ? String(parts[0]) : 'x';
    })
    .join('');
  const match = /^(?:91|0)?([6-9]\d{9})$/.exec(digits);
  return match?.[1] ?? null;
}
