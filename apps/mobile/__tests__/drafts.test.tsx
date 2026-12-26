import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect } from 'react';
import { Text } from 'react-native';

import { useDrafts } from '../src/drafts/DraftsProvider';
import { missingFields } from '../src/drafts/fields';
import { draftFromListing, withServerFiles } from '../src/drafts/fromListing';
import { syncDraft } from '../src/drafts/sync';
import { emptyDraft } from '../src/drafts/types';
import { columnsFor } from '../src/lib/layout';
import { regionFor } from '../src/lib/region';
import { allText, cleanup, ME, mockApi, render } from '../test/helpers';

jest.mock('../src/lib/tokens', () => ({
  getAccessToken: () => 'access',
  setAccessToken: () => undefined,
  getRefreshToken: () => Promise.resolve('refresh'),
  setRefreshToken: () => Promise.resolve(),
}));

afterEach(cleanup);

function Ids() {
  return <Text>{useDrafts().drafts.map((d) => d.localId).join(',') || 'none'}</Text>;
}

async function openAs(id: number): Promise<string> {
  const me = { ...ME, id };
  await AsyncStorage.setItem('me', JSON.stringify(me));
  mockApi({ 'POST /auth/refresh': { body: { access_token: 'a', refresh_token: 'r' } }, 'GET /me': { body: me } });
  return allText(await render(<Ids />));
}

test('another account on the same phone does not see saved drafts', async () => {
  await AsyncStorage.setItem('drafts:1', JSON.stringify([{ ...emptyDraft('mine'), animalTypeId: 1 }]));
  expect(await openAs(2)).toBe('none');
});

test('the owner of a draft sees it again', async () => {
  await AsyncStorage.setItem('drafts:1', JSON.stringify([{ ...emptyDraft('mine'), animalTypeId: 1 }]));
  expect(await openAs(1)).toBe('mine');
});

test('two cards per row on phones, more on tablets, fewer with very large text', () => {
  expect([320, 360, 430, 599].map((w) => columnsFor(w))).toEqual([1, 2, 2, 2]);
  expect([744, 834, 1024, 1366].map((w) => columnsFor(w))).toEqual([3, 3, 4, 4]);
  expect([360, 834].map((w) => columnsFor(w, 1.5))).toEqual([1, 2]);
});

test('the map opens wide enough for every animal', () => {
  const r = regionFor([{ latitude: 11, longitude: 77 }, { latitude: 13, longitude: 80 }]);
  expect([r.latitude, r.longitude]).toEqual([12, 78.5]);
  expect(r.latitudeDelta).toBeGreaterThan(2);
  expect(r.longitudeDelta).toBeGreaterThan(3);
});

test('a file that failed is not sent again until the seller asks', async () => {
  const calls = mockApi({ 'POST /media/upload-url': { status: 400, body: { code: 'file_type_not_allowed', message: '', details: null } }, 'PATCH /listings/9': { body: {} } });
  const uploads = () => calls.filter((c) => c.path === '/media/upload-url').length;
  const photo = { localId: 'p', kind: 'photo' as const, path: 'p.jpg', contentType: 'image/jpeg', size: 1, serverId: null, state: 'failed' as const, progress: 0, error: 'x' };
  const draft = { ...emptyDraft('d'), serverId: 9, media: [photo] };
  await syncDraft(draft, () => undefined);
  expect(uploads()).toBe(0);
  await syncDraft(draft, () => undefined, true);
  expect(uploads()).toBe(1);
});

test('correcting a post shows the files it already has, so a bad photo can be replaced', () => {
  const photo = { id: 5, kind: 'photo', status: 'ready', url: 'https://files.test/old', pending_change: false };
  const listing = {
    id: 14, status: 'draft', animal_type_id: 1, breed_id: null, sex: 'male', age_months: 36, milk_litres_per_day: null, price_paise: 6000000, description: '',
    state_id: 1, district_id: 1, taluk_id: 1, village_id: 1, place: 'Bhavani', latitude: '11.2', longitude: '77.5', expires_at: null, days_left: null, rejection_reason: 'unclear_photos', rejection_note: '',
    media: [photo], edit: null, broker_seller: null, owner_price_paise: null, margin_paise: null, is_private: false, sale_question: null,
  };
  const draft = draftFromListing('d', listing);
  expect(draft.media).toMatchObject([{ kind: 'photo', serverId: 5, remoteUrl: 'https://files.test/old', state: 'uploaded' }]);
  expect(missingFields(draft)).not.toContain('photo');
  expect(draft.place?.label).toBe('Bhavani');
  expect(missingFields({ ...draft, media: [] })).toContain('photo');
  const again = withServerFiles(draft, { ...listing, media: [{ ...photo, url: 'https://files.test/new' }] });
  expect(again.media.map((m) => m.remoteUrl)).toEqual(['https://files.test/new']);
  expect(withServerFiles({ ...draft, media: [] }, listing).media).toHaveLength(1);
  const removed = { ...listing, edit: { status: 'draft', data: { remove_media_ids: [5] as unknown as Record<string, never> }, rejection_reason: null, rejection_note: '' } };
  expect(withServerFiles({ ...draft, media: [] }, removed).media).toHaveLength(0);
});

/** Starts a post at once, before the saved ones have been read. */
function StartAtOnce() {
  const { drafts, create } = useDrafts();
  useEffect(() => void create(), [create]);
  return <Text>{`${drafts.length} posts${drafts.some((d) => d.localId === 'saved') ? ', saved kept' : ''}`}</Text>;
}

test('a post started while the saved ones are still loading is kept, and so are they', async () => {
  mockApi({});
  await AsyncStorage.setItem('drafts:0', JSON.stringify([{ ...emptyDraft('saved'), animalTypeId: 1 }]));
  expect(allText(await render(<StartAtOnce />))).toBe('2 posts, saved kept');
  expect(JSON.parse((await AsyncStorage.getItem('drafts:0')) ?? '[]')).toHaveLength(2);
});
