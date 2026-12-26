import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { act } from 'react-test-renderer';

import { useDrafts } from '../src/drafts/DraftsProvider';
import { changedFields, draftFields, missingFields } from '../src/drafts/fields';
import { draftFromListing } from '../src/drafts/fromListing';
import { emptyDraft } from '../src/drafts/types';
import { setRefreshToken } from '../src/lib/tokens';
import { ProfileScreen } from '../src/screens/common/ProfileScreen';
import { AddAnimalScreen } from '../src/screens/sell/AddAnimalScreen';
import { MyListingsScreen } from '../src/screens/sell/MyListingsScreen';
import { SellersScreen } from '../src/screens/sell/SellersScreen';
import { allText, cleanup, flush, MASTER, ME, mockApi, press, render, type, type Routes } from '../test/helpers';

const BROKER = { ...ME, account_type: 'broker', broker_rejected: false };
const SELLER = { id: 8, name: 'Kandasamy', phone: '+919812300045', state_id: 1, district_id: 2, taluk_id: 3, village_id: 4, place: 'Bhavani, Erode', open_posts: 1 };
const LISTING = {
  id: 5, status: 'live', animal_type_id: 1, breed_id: null, sex: 'female', age_months: 30, milk_litres_per_day: null, price_paise: 6500000, description: '',
  state_id: 1, district_id: 2, taluk_id: 3, village_id: 4, place: 'Bhavani', latitude: '11.1', longitude: '78.2', expires_at: null, days_left: 12, rejection_reason: null, rejection_note: '',
  media: [], edit: null, broker_seller: { id: 8, name: 'Kandasamy' }, owner_price_paise: 6000000, margin_paise: 500000, is_private: false, sale_question: null,
};

/** Logged in as a broker. */
async function asBroker(routes: Routes, me: object = BROKER) {
  await setRefreshToken('a-refresh-token-for-tests');
  await AsyncStorage.setItem('me', JSON.stringify(me));
  return mockApi({
    'POST /auth/refresh': { body: { access_token: 'a', refresh_token: 'b' } },
    'GET /me': { body: me },
    'GET /master-data': { body: MASTER },
    'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
    ...routes,
  });
}

afterEach(cleanup);

test('the two amounts are sent instead of the price, and only when they change', () => {
  const draft = { ...emptyDraft('d'), animalTypeId: 1, price: '65000', ownerPrice: '60000', margin: '5000', seller: { id: 8, name: 'K' } };
  expect(draftFields(draft)).toMatchObject({ price_paise: null, owner_price_paise: 6000000, margin_paise: 500000, broker_seller_id: 8 });
  expect(missingFields(draft)).not.toContain('price');
  expect(changedFields({ ...draft, synced: draftFields(draft), margin: '6000' })).toEqual({ margin_paise: 600000 });
  expect(draftFields({ ...draft, seller: null }).broker_seller_id).toBe(0);
  // A farmer's draft sends nothing about brokers.
  expect(draftFields({ ...emptyDraft('f'), price: '100' })).toMatchObject({ price_paise: 10000, owner_price_paise: null, margin_paise: null, broker_seller_id: null });
});

test('a post opened again keeps its amounts and seller, and sends nothing until something changes', () => {
  const draft = draftFromListing('d', LISTING);
  expect(draft).toMatchObject({ price: '65000', ownerPrice: '60000', margin: '5000', seller: { id: 8 }, sellerFixed: true });
  expect(changedFields(draft)).toEqual({});
});

test('adds a seller only after the broker confirms the consent', async () => {
  const calls = await asBroker({
    'GET /me/sellers': { body: [SELLER] },
    'POST /me/sellers': { status: 409, body: { code: 'seller_exists', message: '', details: null } },
    'GET /locations/search': { body: [{ village: { id: 4, name_en: 'Bhavani', name_ta: 'பவானி' }, taluk: { id: 3, name_en: 'Bhavani', name_ta: 'பவானி' }, district: { id: 2, name_en: 'Erode', name_ta: 'ஈரோடு' }, state: { id: 1, name_en: 'Tamil Nadu', name_ta: 'தமிழ்நாடு' } }] },
  });
  const tree = await render(<SellersScreen onBack={jest.fn()} />);
  expect(allText(tree)).toContain('Kandasamy');
  await press(tree, 'Add a seller');
  await type(tree, 'seller-name', 'Raman');
  await type(tree, 'seller-phone', '98123 00046');
  await press(tree, 'Seller’s village');
  await type(tree, 'village-search', 'Bha');
  await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 350)); });
  await flush();
  const match = tree.root.findAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function' && n.findAll((c) => c.props.children === 'Bhavani').length > 0)[0];
  await act(async () => match?.props.onPress());
  const save = () => tree.root.findAll((n) => n.props.testID === 'save-seller')[0];
  expect(save()?.props.disabled).toBe(true);
  await act(async () => tree.root.findAll((n) => n.props.testID === 'seller-consent' && typeof n.props.onValueChange === 'function')[0]?.props.onValueChange(true));
  expect(save()?.props.disabled).toBe(false);
  await press(tree, 'Save');
  expect(calls.find((c) => c.method === 'POST' && c.path === '/me/sellers')?.body).toEqual({ name: 'Raman', phone: '9812300046', village_id: 4, consent: true });
  expect(allText(tree)).toContain('This number is already in your list');
});

test('villages with the same name show their taluk, and a code when the taluk is the same too', async () => {
  const place = (id: number, name: string) => ({ id, lgd_code: `6000${id}`, name_en: name, name_ta: name });
  const match = (id: number, taluk: { id: number }) => ({ village: place(id, 'Nallur'), taluk, district: place(2, 'Erode'), state: place(1, 'Tamil Nadu') });
  const [bhavani, gobi] = [place(3, 'Bhavani'), place(4, 'Gobi')];
  await asBroker({ 'GET /me/sellers': { body: [] }, 'GET /locations/search': { body: [match(5, bhavani), match(6, bhavani), match(7, gobi)] } });
  const tree = await render(<SellersScreen onBack={jest.fn()} />);
  await press(tree, 'Add a seller');
  await press(tree, 'Seller’s village');
  await type(tree, 'village-search', 'Nal');
  await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 350)); });
  await flush();
  const shown = allText(tree);
  expect(shown).toContain('Nallur (village code 60005)');
  expect(shown).toContain('Nallur (village code 60006)');
  expect(shown).not.toContain('60007');
  expect(shown).toContain('Gobi taluk, Erode district');
});

test('asks before removing a seller', async () => {
  const calls = await asBroker({ 'GET /me/sellers': { body: [SELLER] }, 'DELETE /me/sellers/8': { status: 409, body: { code: 'seller_has_posts', message: '', details: null } } });
  const tree = await render(<SellersScreen onBack={jest.fn()} />);
  await press(tree, 'Remove');
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await press(tree, 'Yes');
  expect(allText(tree)).toContain('This seller still has open posts');
});

function NewPost() {
  const { drafts, create } = useDrafts();
  const first = drafts[0];
  React.useEffect(() => { if (!first) create(); }, [first, create]);
  return first ? <AddAnimalScreen localId={first.localId} onDone={jest.fn()} onBack={jest.fn()} onProfile={jest.fn()} /> : null;
}

test('a broker says whose animal it is, and sees the total buyers will see', async () => {
  await asBroker({ 'GET /me/sellers': { body: [SELLER] } });
  const tree = await render(<NewPost />);
  await press(tree, 'Cow');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Please fill in: Whose animal is it?');
  await press(tree, 'Whose animal is it?');
  await press(tree, 'Kandasamy');
  await press(tree, 'Next');
  await type(tree, 'owner-price', '60000');
  await type(tree, 'margin', '5000');
  expect(allText(tree)).toContain('Buyers see: ₹65,000');
});

test('a farmer sees one price and no broker questions', async () => {
  await asBroker({}, { ...ME, broker_rejected: false });
  const tree = await render(<NewPost />);
  expect(allText(tree)).not.toContain('Whose animal is it?');
  await press(tree, 'Cow');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Price (₹)');
  expect(allText(tree)).not.toContain('Your margin');
});

const list = { onOpenDraft: jest.fn(), onOpenPlans: jest.fn(), onOpenEnquiries: jest.fn() };

test('hides a live post from buyers after a question', async () => {
  const calls = await asBroker({ 'GET /me/listings': { body: [LISTING] }, 'PATCH /listings/5': { body: { ...LISTING, is_private: true } } });
  const tree = await render(<MyListingsScreen {...list} />);
  expect(allText(tree)).toContain('For Kandasamy');
  expect(allText(tree)).toContain('Seller ₹60,000 + margin ₹5,000');
  await press(tree, 'Hide from buyers');
  expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  await press(tree, 'Yes');
  expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ is_private: true, price_paise: null });
});

test('a private record can be sold, and a stopped broker is told', async () => {
  await asBroker({ 'GET /me/listings': { body: [{ ...LISTING, status: 'draft', is_private: true, days_left: null }] } }, { ...BROKER, broker_rejected: true });
  const tree = await render(<MyListingsScreen {...list} />);
  expect(allText(tree)).toContain('Only you see this');
  expect(allText(tree)).toContain('Mark as sold');
  expect(allText(tree)).toContain('Our team has stopped your broker account');
});

test('Broker can be chosen in the profile, and is refused back while posts are open', async () => {
  const calls = await asBroker({ 'PATCH /me': { status: 409, body: { code: 'broker_has_posts', message: '', details: null } } });
  const tree = await render(<ProfileScreen />);
  expect(allText(tree)).toContain('Broker');
  await press(tree, 'Farmer');
  await press(tree, 'Save');
  expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ account_type: 'farmer' });
  expect(allText(tree)).toContain('First finish the posts you made for other sellers');
});

test('asks if the animal is still for sale; Yes shows a hidden post again, Sold asks first', async () => {
  const calls = await asBroker({ 'GET /me/listings': { body: [{ ...LISTING, sale_question: 'hidden' }] }, 'POST /listings/5/still-for-sale': { body: LISTING } });
  const tree = await render(<MyListingsScreen {...list} />);
  expect(allText(tree)).toContain('Buyers cannot see this post now');
  await press(tree, 'Sold');
  expect(allText(tree)).toContain('Mark this animal as sold?');
  await press(tree, 'No');
  expect(calls.some((c) => c.path.endsWith('/sold'))).toBe(false);
  await press(tree, 'Yes, still for sale');
  expect(calls.some((c) => c.path === '/listings/5/still-for-sale')).toBe(true);
});
