import type { Draft } from './types';

export type FieldValues = Record<string, string | number | null>;

function wholeNumber(value: string): number | null {
  const digits = value.replace(/[^0-9]/g, '');
  return digits === '' ? null : Number(digits);
}

/**
 * The listing fields a draft would send, in the API's units: months, litres, paise, 6-decimal points.
 * null means "not sent". To clear a value on the server, breed and milk are sent as 0 and the description as ''.
 */
export function draftFields(draft: Draft): FieldValues {
  const years = wholeNumber(draft.ageYears);
  const months = wholeNumber(draft.ageMonths);
  const milk = draft.milk.trim() === '' ? null : Number(draft.milk.replace(',', '.'));
  const rupees = wholeNumber(draft.price);
  const ownerPrice = wholeNumber(draft.ownerPrice ?? '');
  const values: FieldValues = {
    animal_type_id: draft.animalTypeId,
    breed_id: draft.breedId ?? 0,
    sex: draft.sex || null,
    age_months: years === null && months === null ? null : (years ?? 0) * 12 + (months ?? 0),
    milk_litres_per_day: milk !== null && Number.isFinite(milk) ? Math.round(milk * 10) / 10 : 0,
    price_paise: rupees === null || ownerPrice !== null ? null : rupees * 100,
    // The server adds these up, so the price itself is not sent with them.
    owner_price_paise: ownerPrice === null ? null : ownerPrice * 100,
    margin_paise: ownerPrice === null ? null : (wholeNumber(draft.margin ?? '') ?? 0) * 100,
    broker_seller_id: draft.seller === undefined || draft.sellerFixed ? null : (draft.seller?.id ?? 0),
    description: draft.description.trim(),
  };
  if (draft.place) {
    values.state_id = draft.place.stateId;
    values.district_id = draft.place.districtId;
    values.taluk_id = draft.place.talukId;
    values.village_id = draft.place.villageId;
  }
  if (draft.point) {
    values.latitude = draft.point.latitude.toFixed(6);
    values.longitude = draft.point.longitude.toFixed(6);
  }
  return values;
}

/** Only what changed since the last sync. Place and point are sent as a group. */
export function changedFields(draft: Draft): FieldValues {
  const all = draftFields(draft);
  const changes: FieldValues = {};
  for (const [key, value] of Object.entries(all)) {
    if (value !== null && draft.synced[key] !== value) changes[key] = value;
  }
  const groups = [
    ['state_id', 'district_id', 'taluk_id', 'village_id'],
    ['latitude', 'longitude'],
  ];
  for (const group of groups) {
    if (group.some((key) => key in changes)) for (const key of group) changes[key] = all[key] ?? null;
  }
  return changes;
}

/** A broker's two amounts, with the total buyers see. */
export function brokerPrice(ownerPrice: string, margin: string): Pick<Draft, 'ownerPrice' | 'margin' | 'price'> {
  const owner = wholeNumber(ownerPrice);
  return { ownerPrice, margin, price: owner === null ? '' : String(owner + (wholeNumber(margin) ?? 0)) };
}

export type MissingField = 'type' | 'age' | 'price' | 'place' | 'point' | 'photo';

/** What is still needed before the post can be sent, in the order of the steps. */
export function missingFields(draft: Draft): MissingField[] {
  const values = draftFields(draft);
  const missing: MissingField[] = [];
  if (values.animal_type_id === null) missing.push('type');
  if (values.age_months === null) missing.push('age');
  if (values.price_paise === null && values.owner_price_paise === null) missing.push('price');
  if (!draft.place) missing.push('place');
  if (!draft.point) missing.push('point');
  if (!draft.media.some((m) => m.kind === 'photo')) missing.push('photo');
  return missing;
}

export function isTooYoung(draft: Draft): boolean {
  const months = draftFields(draft).age_months;
  return typeof months === 'number' && months < 6;
}
