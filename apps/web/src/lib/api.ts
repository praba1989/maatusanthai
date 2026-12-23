/** Reads live animals from the API. Answers are kept for a short time, so a busy page asks the API only once. */
import type { ApiComponents } from '@maatusanthai/shared';
import { showLiveAnimals } from '../config.ts';

type Schemas = ApiComponents['schemas'];
export type Card = Schemas['PublicCard'];
export type Detail = Schemas['PublicDetail'];
export type Page = Schemas['PublicPage'];
export type Group = Schemas['PublicGroup'];
export type SitemapItem = Schemas['PublicSitemapItem'];
export type MasterData = Schemas['MasterDataOut'];
export type AnimalType = MasterData['animal_types'][number];
export type Place = Schemas['PlaceOut'];

export class ApiUnavailable extends Error {}

const MINUTE = 60_000;
const STALE_LIMIT = 10 * MINUTE; // when the API is down, show an answer up to this old
const MAX_ENTRIES = 1000;

interface Entry {
  at: number;
  value: unknown;
}

export interface Client {
  get<T>(path: string, keepMs?: number): Promise<T | null>;
}

/** `null` means the API said 404 (or refused the page link). Throws ApiUnavailable when it cannot answer. */
export function createClient(baseUrl: string, fetcher: typeof fetch = fetch, now: () => number = Date.now): Client {
  const kept = new Map<string, Entry>();
  const running = new Map<string, Promise<unknown>>();

  async function load(path: string): Promise<unknown> {
    const old = kept.get(path);
    try {
      const response = await fetcher(baseUrl + path, { signal: AbortSignal.timeout(5000) });
      let value: unknown = null;
      if (response.ok) value = await response.json();
      else if (![400, 404, 422].includes(response.status)) throw new Error(`status ${response.status}`);
      kept.delete(path);
      kept.set(path, { at: now(), value });
      if (kept.size > MAX_ENTRIES) kept.delete(kept.keys().next().value ?? '');
      return value;
    } catch (error) {
      if (old && now() - old.at < STALE_LIMIT) return old.value;
      throw new ApiUnavailable(`API request failed: ${path.split('?')[0]}`, { cause: error });
    }
  }

  return {
    async get<T>(path: string, keepMs = MINUTE): Promise<T | null> {
      const entry = kept.get(path);
      if (entry && now() - entry.at < keepMs) return entry.value as T | null;
      let request = running.get(path);
      if (!request) {
        request = load(path).finally(() => running.delete(path));
        running.set(path, request);
      }
      return (await request) as T | null;
    },
  };
}

const nothing: Client = { get: () => Promise.resolve(null) };
const client = showLiveAnimals ? createClient(process.env.WEB_API_URL || 'http://localhost:3000') : nothing;

export interface AnimalQuery {
  typeId?: number | undefined;
  districtId?: number | undefined;
  cursor?: string | undefined;
}

export function getAnimals({ typeId, districtId, cursor }: AnimalQuery = {}): Promise<Page | null> {
  const query = new URLSearchParams();
  if (typeId) query.set('animal_type_id', String(typeId));
  if (districtId) query.set('district_id', String(districtId));
  if (cursor) query.set('cursor', cursor.slice(0, 300));
  const text = query.toString();
  return client.get<Page>(`/public/animals${text ? `?${text}` : ''}`);
}

export const getAnimal = (id: number): Promise<Detail | null> => client.get<Detail>(`/public/animals/${id}`);
export const getGroups = async (): Promise<Group[]> => (await client.get<Group[]>('/public/groups')) ?? [];
export const getSitemap = async (): Promise<SitemapItem[]> =>
  (await client.get<SitemapItem[]>('/public/sitemap', 10 * MINUTE)) ?? [];
export const getTypes = async (): Promise<AnimalType[]> =>
  (await client.get<MasterData>('/master-data', 10 * MINUTE))?.animal_types ?? [];

export async function getDistricts(): Promise<Place[]> {
  const states = (await client.get<Place[]>('/locations?level=state', 60 * MINUTE)) ?? [];
  const lists = await Promise.all(
    states.map((s) => client.get<Place[]>(`/locations?level=district&parent_id=${s.id}`, 60 * MINUTE)),
  );
  return lists.flatMap((list) => list ?? []);
}
