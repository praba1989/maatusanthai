import { placeText } from '../src/lib/place';
import { changedFields, draftFields, isTooYoung, missingFields } from '../src/drafts/fields';
import { emptyDraft, type Draft } from '../src/drafts/types';
import { destinationFor } from '../src/lib/routing';
import { NO_FILTERS, searchQuery } from '../src/screens/buy/filters';
import { dialable } from '../src/screens/buy/DetailScreen';
import { mapsUrl } from '../src/screens/common/EnquiriesScreen';
import { isValidMobile } from '../src/screens/auth/LoginScreen';

function draft(change: Partial<Draft>): Draft {
  return { ...emptyDraft('d1'), ...change };
}

describe('push and message routing', () => {
  test('a new animal opens its page in Buy', () => {
    expect(destinationFor({ screen: 'listing', listing_id: '42', view: 'buy' })).toEqual({ view: 'buy', screen: 'detail', listingId: 42 });
  });
  test('a visit enquiry opens the seller’s enquiries in Sell', () => {
    expect(destinationFor({ screen: 'enquiries', listing_id: '3', view: 'sell' })).toEqual({ view: 'sell', screen: 'enquiries' });
  });
  test('a visit decision opens the buyer’s requests', () => {
    expect(destinationFor({ screen: 'enquiry', enquiry_id: '9', view: 'buy' })).toEqual({ view: 'buy', screen: 'enquiries' });
  });
  test('a post status message opens My animals', () => {
    expect(destinationFor({ screen: 'my_listing', listing_id: '3', view: 'sell' })).toEqual({ view: 'sell', screen: 'myListings' });
  });
  test('combined and unknown pushes open home', () => {
    expect(destinationFor({ screen: 'home', view: 'buy' })).toEqual({ view: 'buy', screen: 'home' });
    expect(destinationFor({ screen: 'listing', listing_id: 'abc' })).toEqual({ view: 'buy', screen: 'home' });
    expect(destinationFor(undefined)).toEqual({ view: 'buy', screen: 'home' });
  });
});

describe('draft fields', () => {
  test('converts to the API units', () => {
    const values = draftFields(draft({ animalTypeId: 1, ageYears: '3', ageMonths: '4', milk: '8,5', price: '45,000', sex: 'female' }));
    expect(values).toMatchObject({ animal_type_id: 1, age_months: 40, milk_litres_per_day: 8.5, price_paise: 4500000, sex: 'female' });
  });
  test('sends only what changed, and place fields together', () => {
    const base = draft({ animalTypeId: 1, price: '1000', place: { stateId: 1, districtId: 2, talukId: 3, villageId: 4, label: '' } });
    const synced = draftFields(base);
    expect(changedFields({ ...base, synced })).toEqual({});
    const moved = { ...base, synced, place: { stateId: 1, districtId: 2, talukId: 3, villageId: 5, label: '' } };
    expect(changedFields(moved)).toEqual({ state_id: 1, district_id: 2, taluk_id: 3, village_id: 5 });
  });
  test('lists what is missing before sending', () => {
    expect(missingFields(draft({}))).toEqual(['type', 'age', 'price', 'place', 'point', 'photo']);
  });
  test('flags animals under six months', () => {
    expect(isTooYoung(draft({ ageMonths: '5' }))).toBe(true);
    expect(isTooYoung(draft({ ageMonths: '6' }))).toBe(false);
  });
});

describe('search query', () => {
  test('distance wins over place, never both, and the position is rounded to about 1 km', () => {
    const query = searchQuery({
      ...NO_FILTERS,
      maxPriceRupees: 50000,
      place: { level: 'taluk', villageId: 4, talukId: 3, districtId: 2, label: '' },
      distance: { radiusKm: 25, latitude: 11.123456, longitude: 78.654321 },
    });
    expect(query).toEqual({ max_price_paise: 5000000, latitude: 11.12, longitude: 78.65, radius_km: 25 });
  });
  test('place level picks the matching id', () => {
    expect(searchQuery({ ...NO_FILTERS, place: { level: 'district', villageId: 4, talukId: 3, districtId: 2, label: '' } })).toEqual({ district_id: 2 });
  });
});

test('a taluk with the name of its district is written once', () => {
  expect(placeText('Kandili', 'Tirupathur', 'Tirupathur')).toBe('Kandili, Tirupathur');
  expect(placeText('Nallur', 'Bhavani', 'Erode')).toBe('Nallur, Bhavani, Erode');
  expect(placeText(null, 'Tirupathur', 'Tirupathur')).toBe('Tirupathur');
});

test('phone helpers', () => {
  expect(isValidMobile('9876543210')).toBe(true);
  expect(isValidMobile('5876543210')).toBe(false);
  expect(dialable('+91 98765 43210')).toBe('919876543210');
  expect(dialable('9876543210')).toBe('919876543210');
  expect(mapsUrl('11.100000', '78.200000')).toBe('https://www.google.com/maps/search/?api=1&query=11.100000,78.200000');
});
