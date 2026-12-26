import NetInfo from '@react-native-community/netinfo';

import { api, ApiFailure, patch, unwrap, type Schemas } from '../lib/api';
import { putFile } from '../lib/files';
import { changedFields, draftFields } from './fields';
import type { Draft, DraftMedia } from './types';

type Fields = Schemas['ListingFields'];

// The server treats null as "not sent", so unsent fields are null.
export const NO_LISTING_CHANGES: Fields = {
  age_months: null,
  animal_type_id: null,
  breed_id: null,
  broker_seller_id: null,
  description: null,
  district_id: null,
  is_private: null,
  latitude: null,
  longitude: null,
  margin_paise: null,
  milk_litres_per_day: null,
  owner_price_paise: null,
  price_paise: null,
  sex: null,
  state_id: null,
  taluk_id: null,
  village_id: null,
};

type Update = (localId: string, change: (draft: Draft) => Draft) => void;

/**
 * Creates or updates the post on the server, then uploads waiting files. Safe to call again at any time.
 * Failed files are sent again only when the seller asks, so the phone does not try forever.
 */
export async function syncDraft(draft: Draft, update: Update, retryFailed = false): Promise<void> {
  let serverId = draft.serverId;
  try {
    const changes = changedFields(draft);
    const body = patch(NO_LISTING_CHANGES, changes as Partial<Fields>);
    if (serverId === null) {
      if (draft.animalTypeId === null) return; // nothing to create yet
      const created = await unwrap(api.POST('/listings', { body }));
      serverId = created.id;
    } else if (Object.keys(changes).length > 0) {
      // On a live post the server applies a price change at once and keeps other changes for approval.
      await unwrap(api.PATCH('/listings/{listing_id}', { params: { path: { listing_id: serverId } }, body }));
    }
    const sent = draftFields(draft);
    const id = serverId;
    update(draft.localId, (d) => ({ ...d, serverId: id, synced: { ...d.synced, ...Object.fromEntries(Object.entries(sent).filter(([k]) => k in changes || d.serverId === null)) }, syncError: null }));
  } catch (error) {
    const code = error instanceof ApiFailure ? error.code : 'error';
    update(draft.localId, (d) => ({ ...d, syncError: code === 'offline' ? null : code }));
    return;
  }
  for (const media of draft.media) {
    if (media.state === 'waiting' || (retryFailed && media.state === 'failed')) {
      await uploadMedia(serverId, media, (change) => update(draft.localId, (d) => ({ ...d, media: d.media.map((m) => (m.localId === media.localId ? { ...m, ...change } : m)) })));
    }
  }
}

async function uploadMedia(listingId: number, media: DraftMedia, set: (change: Partial<DraftMedia>) => void): Promise<void> {
  set({ state: 'uploading', progress: 0, error: null });
  try {
    const link = await unwrap(
      api.POST('/media/upload-url', {
        body: { listing_id: listingId, kind: media.kind, content_type: media.contentType, size_bytes: media.size },
      }),
    );
    let status: number;
    try {
      status = await putFile(link.upload_url, link.headers, media.path, (progress) => set({ progress }));
    } catch {
      // Without internet it is sent later by itself. With internet the seller must know that it did not arrive.
      if ((await NetInfo.fetch()).isConnected) throw new ApiFailure(0, 'upload_failed');
      set({ state: 'waiting', progress: 0 });
      return;
    }
    if (status < 200 || status >= 300) throw new ApiFailure(status, 'upload_failed');
    await unwrap(api.POST('/media/complete', { body: { media_id: link.media_id } }));
    set({ state: 'uploaded', progress: 1, serverId: link.media_id });
  } catch (error) {
    const code = error instanceof ApiFailure ? error.code : 'upload_failed';
    if (code === 'offline') set({ state: 'waiting', progress: 0 });
    else set({ state: 'failed', error: code });
  }
}
