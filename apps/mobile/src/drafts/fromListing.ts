import type { Schemas } from '../lib/api';
import { draftFields } from './fields';
import { emptyDraft, type Draft, type DraftMedia } from './types';

/** A file the post already has, so the seller can see and remove it. */
function serverFile(media: Schemas['MediaOut']): DraftMedia[] {
  const { kind } = media;
  if (kind !== 'photo' && kind !== 'video' && kind !== 'document') return [];
  return [{ localId: `server-${media.id}`, kind, path: '', remoteUrl: media.url, contentType: '', size: 0, serverId: media.id, state: 'uploaded', progress: 1, error: null }];
}

/** The post's files, without those the seller already asked to remove. */
function serverFiles(listing: Schemas['OwnListingOut']): DraftMedia[] {
  const removed = listing.edit?.data.remove_media_ids;
  return listing.media.filter((m) => !(Array.isArray(removed) && removed.includes(m.id))).flatMap(serverFile);
}

/** For a draft that is opened again: new links (they are short-lived), and files added from another phone. */
export function withServerFiles(draft: Draft, listing: Schemas['OwnListingOut']): Draft {
  const files = serverFiles(listing);
  const media = draft.media.map((m) => (m.path === '' ? (files.find((f) => f.serverId === m.serverId) ?? m) : m));
  const known = new Set(media.map((m) => m.serverId));
  return { ...draft, media: [...media, ...files.filter((f) => !known.has(f.serverId))] };
}

/** A local draft for correcting or editing a post that is already on the server. */
export function draftFromListing(localId: string, listing: Schemas['OwnListingOut']): Draft {
  const months = listing.age_months ?? 0;
  const draft: Draft = {
    ...emptyDraft(localId),
    serverId: listing.id,
    animalTypeId: listing.animal_type_id,
    breedId: listing.breed_id,
    sex: listing.sex === 'female' || listing.sex === 'male' ? listing.sex : '',
    ageYears: listing.age_months === null ? '' : String(Math.floor(months / 12)),
    ageMonths: listing.age_months === null ? '' : String(months % 12),
    milk: listing.milk_litres_per_day ?? '',
    price: listing.price_paise === null ? '' : String(Math.round(listing.price_paise / 100)),
    ...(listing.owner_price_paise === null ? {} : { ownerPrice: String(Math.round(listing.owner_price_paise / 100)), margin: String(Math.round((listing.margin_paise ?? 0) / 100)) }),
    seller: listing.broker_seller,
    sellerFixed: listing.status !== 'draft',
    description: listing.description,
    place:
      listing.state_id && listing.district_id && listing.taluk_id && listing.village_id
        ? { stateId: listing.state_id, districtId: listing.district_id, talukId: listing.taluk_id, villageId: listing.village_id, label: listing.place }
        : null,
    point: listing.latitude && listing.longitude ? { latitude: Number(listing.latitude), longitude: Number(listing.longitude) } : null,
    media: serverFiles(listing),
    step: 2,
  };
  return { ...draft, synced: draftFields(draft) };
}
