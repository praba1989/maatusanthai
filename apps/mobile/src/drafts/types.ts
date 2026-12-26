export type MediaKind = 'photo' | 'video' | 'document';
export type MediaState = 'waiting' | 'uploading' | 'uploaded' | 'failed';

export interface DraftMedia {
  localId: string;
  kind: MediaKind;
  path: string; // in the app's own folder; empty for a file that is only on the server
  remoteUrl?: string | null; // short-lived link to a file that is only on the server
  contentType: string;
  size: number;
  serverId: number | null;
  state: MediaState;
  progress: number; // 0 to 1
  error: string | null;
}

export interface DraftPlace {
  stateId: number;
  districtId: number;
  talukId: number;
  villageId: number;
  label: string;
}

export interface DraftSeller {
  id: number;
  name: string;
}

export interface Draft {
  localId: string;
  serverId: number | null;
  animalTypeId: number | null;
  breedId: number | null;
  sex: 'female' | 'male' | '';
  ageYears: string;
  ageMonths: string;
  milk: string;
  price: string; // what buyers see; for a broker the total of the two below
  /** Only for brokers. Drafts saved by an older version of the app do not have these. */
  ownerPrice?: string;
  margin?: string;
  /** null: the broker's own animal. Not set: not chosen yet, or not a broker. */
  seller?: DraftSeller | null;
  /** The server no longer allows another seller, because the post was already approved or sent. */
  sellerFixed?: boolean;
  description: string;
  place: DraftPlace | null;
  point: { latitude: number; longitude: number } | null;
  media: DraftMedia[];
  step: number;
  /** The values the server already has, so only changes are sent. */
  synced: Record<string, string | number | null>;
  syncError: string | null;
  updatedAt: string;
}

export function emptyDraft(localId: string): Draft {
  return {
    localId,
    serverId: null,
    animalTypeId: null,
    breedId: null,
    sex: '',
    ageYears: '',
    ageMonths: '',
    milk: '',
    price: '',
    description: '',
    place: null,
    point: null,
    media: [],
    step: 1,
    synced: {},
    syncError: null,
    updatedAt: new Date().toISOString(),
  };
}

/** Nothing was chosen yet, so there is no post to keep. */
export const isUntouched = (draft: Draft) => draft.serverId === null && draft.animalTypeId === null;

export function isDraftList(value: unknown): value is Draft[] {
  return (
    Array.isArray(value) &&
    value.every(
      (d: unknown) =>
        typeof d === 'object' && d !== null && 'localId' in d && typeof d.localId === 'string' && 'media' in d && Array.isArray(d.media),
    )
  );
}
