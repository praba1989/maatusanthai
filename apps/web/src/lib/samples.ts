import { fill, formatRupees, type Language } from '@maatusanthai/shared';
import { text } from '../i18n/index.ts';
import { ageText, capital, typeCodes, type TypeCode } from './animals.ts';

/**
 * Examples that show how a post looks while nothing is for sale yet. They are fixed data, not posts:
 * always labelled as examples, never linked, and left out of the sitemap and structured data.
 *
 * Photo number n of an animal is public/images/<animal>-<n>.webp. `pexels` is its number on pexels.com
 * (https://www.pexels.com/photo/<number>/), kept so the licence can be checked later.
 */
interface Sample {
  pexels: number;
  rupees: number;
  ageMonths: number;
  milkLitres?: number;
  place: keyof typeof places;
}

const places = {
  coimbatore: { en: 'Coimbatore', ta: 'கோயம்புத்தூர்' },
  dharmapuri: { en: 'Dharmapuri', ta: 'தர்மபுரி' },
  dindigul: { en: 'Dindigul', ta: 'திண்டுக்கல்' },
  erode: { en: 'Erode', ta: 'ஈரோடு' },
  karur: { en: 'Karur', ta: 'கரூர்' },
  madurai: { en: 'Madurai', ta: 'மதுரை' },
  namakkal: { en: 'Namakkal', ta: 'நாமக்கல்' },
  salem: { en: 'Salem', ta: 'சேலம்' },
  theni: { en: 'Theni', ta: 'தேனி' },
  tiruppur: { en: 'Tiruppur', ta: 'திருப்பூர்' },
} as const satisfies Record<string, Record<Language, string>>;

const samples: Record<TypeCode, readonly Sample[]> = {
  cow: [
    { pexels: 30147594, rupees: 45_000, ageMonths: 48, milkLitres: 8, place: 'erode' },
    { pexels: 27008159, rupees: 52_000, ageMonths: 60, milkLitres: 9, place: 'tiruppur' },
    { pexels: 15741040, rupees: 38_000, ageMonths: 36, milkLitres: 6, place: 'salem' },
    { pexels: 13114795, rupees: 41_000, ageMonths: 72, milkLitres: 7, place: 'karur' },
    { pexels: 15639150, rupees: 35_000, ageMonths: 30, place: 'dindigul' },
  ],
  bull: [
    { pexels: 11767972, rupees: 60_000, ageMonths: 36, place: 'tiruppur' },
    { pexels: 12572140, rupees: 75_000, ageMonths: 48, place: 'erode' },
    { pexels: 33532510, rupees: 55_000, ageMonths: 42, place: 'theni' },
    { pexels: 8910165, rupees: 68_000, ageMonths: 60, place: 'karur' },
    { pexels: 16583701, rupees: 72_000, ageMonths: 54, place: 'coimbatore' },
  ],
  buffalo: [
    { pexels: 28382912, rupees: 70_000, ageMonths: 60, milkLitres: 10, place: 'namakkal' },
    { pexels: 31093215, rupees: 62_000, ageMonths: 48, milkLitres: 8, place: 'salem' },
    { pexels: 20120620, rupees: 65_000, ageMonths: 72, milkLitres: 9, place: 'dharmapuri' },
    { pexels: 38150054, rupees: 58_000, ageMonths: 40, milkLitres: 7, place: 'erode' },
    { pexels: 21966880, rupees: 18_000, ageMonths: 8, place: 'madurai' },
  ],
  goat: [
    { pexels: 1011630, rupees: 12_000, ageMonths: 14, place: 'coimbatore' },
    { pexels: 29065175, rupees: 9_500, ageMonths: 10, place: 'madurai' },
    { pexels: 6453829, rupees: 15_000, ageMonths: 24, place: 'theni' },
    { pexels: 13078466, rupees: 8_000, ageMonths: 9, place: 'dindigul' },
    { pexels: 2926575, rupees: 11_000, ageMonths: 12, place: 'karur' },
  ],
  sheep: [
    { pexels: 9270002, rupees: 10_000, ageMonths: 12, place: 'salem' },
    { pexels: 20829532, rupees: 9_000, ageMonths: 11, place: 'dharmapuri' },
    { pexels: 11010618, rupees: 11_500, ageMonths: 18, place: 'namakkal' },
    { pexels: 14635225, rupees: 10_500, ageMonths: 15, place: 'erode' },
    { pexels: 18692757, rupees: 9_800, ageMonths: 13, place: 'dindigul' },
  ],
};

export interface SampleView {
  image: string;
  heading: string;
  price: string;
  facts: string[];
  place: string;
}

/** All examples of one animal, or the first `each` of every animal. */
export function sampleViews(lang: Language, code?: TypeCode, each = 5): SampleView[] {
  const t = text[lang];
  return (code ? [code] : typeCodes).flatMap((type) =>
    samples[type].slice(0, each).map((s, i) => ({
      image: `/images/${type}-${i + 1}.webp`,
      heading: capital(t.types[type].one),
      price: formatRupees(s.rupees * 100),
      facts: [ageText(s.ageMonths, lang), s.milkLitres ? fill(t.animal.milk, { litres: s.milkLitres }) : null].filter(
        (x): x is string => x !== null,
      ),
      place: places[s.place][lang],
    })),
  );
}
