import type { TypeCode } from './animals.ts';
import { getAnimals, getDistricts, getGroups, getTypes, type AnimalType, type Group, type Page, type Place } from './api.ts';

export interface ListData {
  code: TypeCode | undefined;
  district: Place | undefined;
  cursor: string | undefined;
  found: Page;
  types: AnimalType[];
  districts: Place[];
  groups: Group[];
}

/** Loads everything a list page needs. Pages call this before they start to answer, so a failure can still give 503. */
export async function loadList(url: URL, code?: TypeCode, district?: Place): Promise<ListData> {
  const cursor = url.searchParams.get('after') ?? undefined;
  const [types, districts, groups] = await Promise.all([getTypes(), getDistricts(), getGroups()]);
  const typeId = types.find((x) => x.code === code)?.id;
  // A type that is turned off in the admin panel has no animals to show.
  const found = code && !typeId ? null : await getAnimals({ typeId, districtId: district?.id, cursor });
  return { code, district, cursor, found: found ?? { items: [], next_cursor: null }, types, districts, groups };
}
