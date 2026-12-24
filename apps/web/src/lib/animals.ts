import { fill, formatRupees, type Language } from '@maatusanthai/shared';
import { text } from '../i18n/index.ts';
import type { AnimalType, Card } from './api.ts';

export const typeCodes = ['cow', 'bull', 'buffalo', 'goat', 'sheep'] as const;
export type TypeCode = (typeof typeCodes)[number];

export function isTypeCode(code: string | undefined): code is TypeCode {
  return typeCodes.some((c) => c === code);
}

export interface CardView {
  id: number;
  code: TypeCode;
  /** Breed and animal, such as "Kangayam bull". */
  name: string;
  /** The same with a capital first letter, for headings. */
  heading: string;
  price: string;
  facts: string[];
  place: string;
}

export const capital = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

export function ageText(months: number | null, lang: Language): string | null {
  if (months === null) return null;
  const t = text[lang].animal;
  if (months < 24) return fill(t.months, { count: months });
  return fill(t.years, { count: Math.floor(months / 12) });
}

export function cardView(card: Card, types: AnimalType[], lang: Language): CardView {
  const t = text[lang];
  const type = types.find((x) => x.id === card.animal_type_id);
  const code = isTypeCode(type?.code) ? type.code : 'cow';
  const breed = type?.breeds.find((b) => b.id === card.breed_id);
  const animal = t.types[code].one;
  const breedName = breed && (lang === 'en' ? breed.name_en : breed.name_ta);
  const [taluk, district] = lang === 'en' ? [card.taluk_en, card.district_en] : [card.taluk_ta, card.district_ta];
  const sex = card.sex === 'female' ? t.animal.female : card.sex === 'male' ? t.animal.male : null;
  // A cow or a bull already says the sex.
  const showSex = code !== 'cow' && code !== 'bull';
  const milk = card.milk_litres_per_day === null ? null : Number(card.milk_litres_per_day);
  const name = breedName ? fill(t.animal.breedAndAnimal, { breed: breedName, animal }) : animal;
  return {
    id: card.id,
    code,
    name,
    heading: capital(name),
    price: card.price_paise === null ? t.animal.noPrice : formatRupees(card.price_paise),
    facts: [
      ageText(card.age_months, lang),
      showSex ? sex : null,
      milk ? fill(t.animal.milk, { litres: milk }) : null,
      card.by_broker ? t.animal.byBroker : null,
    ].filter((x): x is string => x !== null),
    place: taluk && taluk !== district ? `${taluk}, ${district}` : district,
  };
}
