import React from 'react';

import { Gate } from '../src/App';
import { LoginScreen } from '../src/screens/auth/LoginScreen';
import { DetailScreen } from '../src/screens/buy/DetailScreen';
import { MyListingsScreen } from '../src/screens/sell/MyListingsScreen';
import { allText, cleanup, MASTER, mockApi, press, render, type } from '../test/helpers';

const CARD = {
  id: 7,
  age_months: 48,
  animal_type_id: 1,
  approx_point: { latitude: 11.1, longitude: 78.2 },
  breed_id: 11,
  distance_km: null,
  district: 'Erode',
  is_favourite: false,
  is_own: false,
  milk_litres_per_day: '9.0',
  photo: null,
  price_paise: 6500000,
  sex: 'female',
  taluk: 'Perundurai',
  village: 'Vijayamangalam',
};

const DETAIL = {
  card: CARD,
  contact_cost: 1,
  contacts_left: 4,
  description: 'Calm cow, second calving.',
  has_health_paper: true,
  live_since: '2026-12-01T05:00:00Z',
  my_visit: null,
  photos: [],
  seller: { id: 20, name: 'Selvi', account_type: 'farmer', member_since: '2026-01-10T00:00:00Z', unlocked: false },
  video: null,
};

const SELLER_PHONE = '+919876500001';

afterEach(cleanup);

describe('first open', () => {
  test('asks for the language before anything else', async () => {
    mockApi({});
    const tree = await render(<Gate />, null);
    expect(allText(tree)).toContain('Choose your language');
    await press(tree, 'English');
    expect(allText(tree)).toContain('Log in with your mobile number');
  });
});

describe('login', () => {
  test('shows Tamil text and refuses a number that is not a mobile number', async () => {
    const calls = mockApi({});
    const tree = await render(<LoginScreen />, 'ta');
    expect(allText(tree)).toContain('உங்கள் மொபைல் எண்ணுடன் உள்நுழையவும்');
    await type(tree, 'phone', '5123456789');
    await press(tree, 'குறியீட்டை அனுப்பு');
    expect(calls).toHaveLength(0);
    expect(allText(tree)).toContain('சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்');
  });

  test('sends the code and then asks for it', async () => {
    const calls = mockApi({ 'POST /auth/otp/request': { body: { resend_after_seconds: 60 } } });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '98765 43210');
    await press(tree, 'Send code');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/auth/otp/request', body: { phone: '9876543210', language: 'en' } });
    expect(allText(tree)).toContain('Enter the 6-digit code');
  });
});

describe('animal detail', () => {
  const props = { listingId: 7, onBack: jest.fn(), onNoContacts: jest.fn(), onOpenEnquiries: jest.fn() };

  test('never shows the seller’s phone before the buyer unlocks it', async () => {
    const calls = mockApi({
      'GET /master-data': { body: MASTER },
      'GET /listings/7': { body: DETAIL },
      'POST /sellers/20/unlock': { body: { seller_id: 20, name: 'Selvi', phone: SELLER_PHONE, alternate_phone: null, charged: true, contacts_left: 3 } },
      'POST /listings/7/enquiries': { body: { id: 1 } },
    });
    const tree = await render(<DetailScreen {...props} />);
    const before = allText(tree);
    expect(before).toContain('Kangayam');
    expect(before).toContain('Health paper available');
    expect(before).toContain('Uses 1 contact, 4 left');
    expect(before).not.toContain('9876500001');
    expect(before).not.toContain('Call seller');

    await press(tree, 'Show phone number');
    expect(calls.some((c) => c.path === '/sellers/20/unlock' && JSON.stringify(c.body) === '{"listing_id":7}')).toBe(true);
    expect(allText(tree)).toContain('Call seller');
  });

  test('opens the no-contacts screen when the buyer has none left', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /listings/7': { body: DETAIL },
      'POST /sellers/20/unlock': { status: 409, body: { code: 'not_enough_credits', message: '', details: { kind: 'contact' } } },
    });
    const onNoContacts = jest.fn();
    const tree = await render(<DetailScreen {...props} onNoContacts={onNoContacts} />);
    await press(tree, 'Show phone number');
    expect(onNoContacts).toHaveBeenCalled();
  });

  test('says when the animal is gone', async () => {
    mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings/7': { status: 404, body: { code: 'not_found', message: '', details: null } } });
    const tree = await render(<DetailScreen {...props} />);
    expect(allText(tree)).toContain('This animal is no longer available.');
  });

  test('shows an offline message with a retry button', async () => {
    mockApi({ 'GET /master-data': { body: MASTER } });
    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed')) as typeof fetch;
    const tree = await render(<DetailScreen {...props} />);
    expect(allText(tree)).toContain('No internet connection');
    expect(allText(tree)).toContain('Try again');
  });
});

describe('my animals', () => {
  const own = (change: object) => ({
    id: 5,
    age_months: 30,
    animal_type_id: 1,
    breed_id: null,
    days_left: null,
    description: '',
    district_id: 2,
    edit: null,
    expires_at: null,
    latitude: '11.1',
    longitude: '78.2',
    media: [],
    milk_litres_per_day: null,
    price_paise: 4000000,
    rejection_note: '',
    rejection_reason: null,
    sex: 'female',
    state_id: 1,
    status: 'live',
    taluk_id: 3,
    village_id: 4,
    ...change,
  });
  const props = { onOpenDraft: jest.fn(), onOpenPlans: jest.fn(), onOpenEnquiries: jest.fn() };

  test('shows the rejection reason in the seller’s language', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'draft', rejection_reason: 'blurry_photo', rejection_note: 'Take it in daylight' })] },
    });
    const tree = await render(<MyListingsScreen {...props} />, 'ta');
    expect(allText(tree)).toContain('புகைப்படம் தெளிவாக இல்லை');
    expect(allText(tree)).toContain('Take it in daylight');
  });

  test('activates a post waiting for a plan, and offers plans when none are left', async () => {
    const calls = mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: true, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'awaiting_plan' })] },
      'POST /listings/5/activate': { status: 409, body: { code: 'no_posts_left', message: '', details: null } },
    });
    const tree = await render(<MyListingsScreen {...props} />);
    expect(allText(tree)).toContain('Uses 1 post, 0 left');
    await press(tree, 'Activate for 30 days');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/listings/5/activate')).toBe(true);
    expect(allText(tree)).toContain('You have no posts left. Buy a plan to activate.');
    expect(allText(tree)).toContain('See plans');
  });

  test('asks before editing a live post', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'live', days_left: 12 })] },
    });
    const onOpenDraft = jest.fn();
    const tree = await render(<MyListingsScreen {...props} onOpenDraft={onOpenDraft} />);
    expect(allText(tree)).toContain('12 days left');
    await press(tree, 'Edit');
    expect(allText(tree)).toContain('Buyers will keep seeing your current post');
    expect(onOpenDraft).not.toHaveBeenCalled();
    await press(tree, 'Yes');
    expect(onOpenDraft).toHaveBeenCalled();
  });

  test('empty state offers to post an animal', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [] },
    });
    const tree = await render(<MyListingsScreen {...props} />);
    expect(allText(tree)).toContain('You have not posted an animal yet.');
    expect(allText(tree)).toContain('Post animal');
  });
});
