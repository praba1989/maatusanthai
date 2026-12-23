import type { Schemas } from '../lib/api';
import { draftFields } from './fields';
import { emptyDraft, type Draft } from './types';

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
    description: listing.description,
    place:
      listing.state_id && listing.district_id && listing.taluk_id && listing.village_id
        ? { stateId: listing.state_id, districtId: listing.district_id, talukId: listing.taluk_id, villageId: listing.village_id, label: '' }
        : null,
    point: listing.latitude && listing.longitude ? { latitude: Number(listing.latitude), longitude: Number(listing.longitude) } : null,
    step: 2,
  };
  return { ...draft, synced: draftFields(draft) };
}
