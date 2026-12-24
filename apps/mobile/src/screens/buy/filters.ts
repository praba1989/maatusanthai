export type PlaceLevel = 'taluk' | 'district';

export interface Filters {
  animalTypeId: number | null;
  maxPriceRupees: number | null;
  place: { level: PlaceLevel; villageId: number; talukId: number; districtId: number; label: string } | null;
  distance: { radiusKm: 10 | 25 | 50 | 100; latitude: number; longitude: number } | null;
}

export const NO_FILTERS: Filters = { animalTypeId: null, maxPriceRupees: null, place: null, distance: null };

/** Query values for GET /listings. Place and distance never go together (the API refuses both).
 * The buyer’s position is rounded to 2 decimals (about 1 km): enough for a 10 km radius, never exact. */
export function searchQuery(filters: Filters, cursor?: string): Record<string, string | number> {
  const query: Record<string, string | number> = {};
  if (filters.animalTypeId !== null) query.animal_type_id = filters.animalTypeId;
  if (filters.maxPriceRupees !== null) query.max_price_paise = filters.maxPriceRupees * 100;
  if (filters.distance) {
    query.latitude = Number(filters.distance.latitude.toFixed(2));
    query.longitude = Number(filters.distance.longitude.toFixed(2));
    query.radius_km = filters.distance.radiusKm;
  } else if (filters.place) {
    // Never by village: that would tell which village an animal is in before the buyer has the contact.
    const key = `${filters.place.level}_id`;
    query[key] = filters.place.level === 'taluk' ? filters.place.talukId : filters.place.districtId;
  }
  if (cursor) query.cursor = cursor;
  return query;
}
