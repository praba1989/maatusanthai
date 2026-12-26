import AsyncStorage from '@react-native-async-storage/async-storage';
import { focusManager } from '@tanstack/react-query';
import React from 'react';
import { FlatList } from 'react-native';
import { act, type ReactTestRenderer } from 'react-test-renderer';

import { Gate } from '../src/App';
import { MapsContext } from '../src/lib/maps';
import { LoginScreen } from '../src/screens/auth/LoginScreen';
import { BuyHomeScreen } from '../src/screens/buy/BuyHomeScreen';
import { NO_FILTERS } from '../src/screens/buy/filters';
import { DetailScreen } from '../src/screens/buy/DetailScreen';
import { EnquiriesScreen } from '../src/screens/common/EnquiriesScreen';
import { MyListingsScreen } from '../src/screens/sell/MyListingsScreen';
import { allText, cleanup, MASTER, ME, mockApi, press, render, type } from '../test/helpers';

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
    await press(tree, 'தொடரவும்');
    expect(calls).toHaveLength(0);
    expect(allText(tree)).toContain('சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்');
  });

  test('says why a new code is refused, and lets the user type the one already sent', async () => {
    mockApi({ 'POST /auth/otp/request': { status: 429, body: { code: 'otp_rate_limited', message: '', details: { retry_after_seconds: 40 } } } });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    expect(allText(tree)).toContain('Please wait before asking for a new code');
    expect(allText(tree)).toContain('Enter the 6-digit code');
  });

  test('says when there were too many wrong codes', async () => {
    mockApi({
      'POST /auth/otp/request': { body: { login_with: 'code', resend_after_seconds: 60 } },
      'POST /auth/otp/verify': { status: 429, body: { code: 'otp_locked', message: '', details: null } },
    });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    await type(tree, 'code', '000000');
    await press(tree, 'Verify');
    expect(allText(tree)).toContain('Too many wrong codes');
  });

  test('sends the code and then asks for it', async () => {
    const calls = mockApi({ 'POST /auth/otp/request': { body: { login_with: 'code', resend_after_seconds: 60 } } });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '98765 43210');
    await press(tree, 'Continue');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/auth/otp/request', body: { phone: '9876543210', language: 'en', forgot_pin: false } });
    expect(allText(tree)).toContain('Enter the 6-digit code');
  });

  test.each([
    [400, 'no_whatsapp', 'This number has no WhatsApp'],
    [503, 'otp_not_sent', 'We could not send the code'],
  ])('says why no code was sent (%i %s)', async (status, code, message) => {
    mockApi({ 'POST /auth/otp/request': { status, body: { code, message: '', details: null } } });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    expect(allText(tree)).toContain(message);
    expect(allText(tree)).not.toContain('Enter the 6-digit code');
  });

  test('a registered number logs in with its PIN and no code is asked', async () => {
    const calls = mockApi({
      'POST /auth/otp/request': { body: { login_with: 'pin', resend_after_seconds: 0 } },
      'POST /auth/pin/login': { status: 400, body: { code: 'pin_invalid', message: '', details: null } },
    });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    expect(allText(tree)).toContain('Enter your PIN');
    expect(allText(tree)).not.toContain('Enter the 6-digit code');
    await type(tree, 'pin', '2580');
    await press(tree, 'Log in');
    expect(calls[1]).toMatchObject({ path: '/auth/pin/login', body: { phone: '9876543210', pin: '2580' } });
    expect(allText(tree)).toContain('The PIN is wrong');
  });

  test('a forgotten PIN asks the server for a code', async () => {
    const calls = mockApi({
      'POST /auth/otp/request': (body) => ({ body: { login_with: (body as { forgot_pin: boolean }).forgot_pin ? 'code' : 'pin', resend_after_seconds: 60 } }),
    });
    const tree = await render(<LoginScreen />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    await press(tree, 'Forgot PIN? Get a code');
    expect(calls[1]).toMatchObject({ path: '/auth/otp/request', body: { forgot_pin: true } });
    expect(allText(tree)).toContain('Enter the 6-digit code');
  });

  test('after the code, a PIN is chosen before anything else', async () => {
    const tokens = { access_token: 'a', refresh_token: 'r', expires_in: 900, token_type: 'Bearer' };
    const fresh = { ...ME, language: 'en', name: '', profile_complete: false, has_pin: false };
    const calls = mockApi({
      'POST /auth/otp/request': { body: { login_with: 'code', resend_after_seconds: 60 } },
      'POST /auth/otp/verify': { body: { tokens, user: fresh, new_account: true } },
      'POST /me/pin': (body) => ((body as { pin: string }).pin === '1234' ? { status: 400, body: { code: 'pin_too_easy', message: '', details: null } } : { body: { ...fresh, has_pin: true } }),
    });
    const tree = await render(<Gate />);
    await type(tree, 'phone', '9876543210');
    await press(tree, 'Continue');
    await type(tree, 'code', '123456');
    await press(tree, 'Verify');
    expect(allText(tree)).toContain('Choose a 4-digit PIN');

    await type(tree, 'new-pin', '2580');
    await type(tree, 'new-pin-again', '2581');
    await press(tree, 'Save PIN');
    expect(allText(tree)).toContain('The two PINs are not the same');
    expect(calls.some((c) => c.path === '/me/pin')).toBe(false);

    await type(tree, 'new-pin', '1234');
    await type(tree, 'new-pin-again', '1234');
    await press(tree, 'Save PIN');
    expect(allText(tree)).toContain('easy to guess');

    await type(tree, 'new-pin', '2580');
    await type(tree, 'new-pin-again', '2580');
    await press(tree, 'Save PIN');
    expect(allText(tree)).toContain('Your village');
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
    expect(calls.some((c) => c.path === '/sellers/20/unlock')).toBe(false);
    await press(tree, 'Yes');
    expect(calls.some((c) => c.path === '/sellers/20/unlock' && JSON.stringify(c.body) === '{"listing_id":7}')).toBe(true);
    expect(allText(tree)).toContain('Call seller');
  });

  test('opens the no-contacts screen when the buyer has none left', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /listings/7': { body: { ...DETAIL, contacts_left: 0 } },
      'POST /sellers/20/unlock': { status: 409, body: { code: 'not_enough_credits', message: '', details: { kind: 'contact' } } },
    });
    const onNoContacts = jest.fn();
    const tree = await render(<DetailScreen {...props} onNoContacts={onNoContacts} />);
    await press(tree, 'Show phone number');
    expect(onNoContacts).toHaveBeenCalled();
  });

  const LOCKED = { ...DETAIL, card: { ...CARD, village: null }, seller: { ...DETAIL.seller, name: null } };

  test('says why the name and village are hidden, and a visit uses the contact first', async () => {
    const calls = mockApi({
      'GET /master-data': { body: MASTER },
      'GET /listings/7': { body: LOCKED },
      'POST /sellers/20/unlock': { body: { seller_id: 20, name: 'Selvi', phone: SELLER_PHONE, alternate_phone: null, charged: true, contacts_left: 3 } },
      'POST /listings/7/enquiries': { body: { id: 1 } },
    });
    const tree = await render(<DetailScreen {...props} />);
    expect(allText(tree)).toContain('Perundurai, Erode');
    expect(allText(tree)).toContain('The seller’s name and village are shown together with the number.');
    await press(tree, 'Ask to visit');
    expect(allText(tree)).toContain('It uses 1 contact');
    await press(tree, 'Yes');
    const posts = calls.filter((c) => c.method === 'POST').map((c) => c.path);
    expect(posts).toEqual(['/sellers/20/unlock', '/listings/7/enquiries']);
  });

  test('a visit request with no contacts left opens the plans page and sends nothing', async () => {
    const calls = mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings/7': { body: { ...LOCKED, contacts_left: 0 } } });
    const onNoContacts = jest.fn();
    const tree = await render(<DetailScreen {...props} onNoContacts={onNoContacts} />);
    await press(tree, 'Ask to visit');
    expect(onNoContacts).toHaveBeenCalled();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  test('a visit request is free while payments are off', async () => {
    const calls = mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings/7': { body: { ...LOCKED, contacts_left: null, contact_cost: 0 } }, 'POST /listings/7/enquiries': { body: { id: 1 } } });
    const tree = await render(<DetailScreen {...props} />);
    await press(tree, 'Ask to visit');
    await press(tree, 'Yes');
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/listings/7/enquiries']);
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
      'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'draft', rejection_reason: 'blurry_photo', rejection_note: 'Take it in daylight' })] },
    });
    const tree = await render(<MyListingsScreen {...props} />, 'ta');
    expect(allText(tree)).toContain('புகைப்படம் தெளிவாக இல்லை');
    expect(allText(tree)).toContain('Take it in daylight');
  });

  test('activates a post waiting for a plan, and offers plans when none are left', async () => {
    const calls = mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: true, posts_paid: true, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'awaiting_plan' })] },
      'POST /listings/5/activate': { status: 409, body: { code: 'no_posts_left', message: '', details: null } },
    });
    const tree = await render(<MyListingsScreen {...props} />);
    expect(allText(tree)).toContain('Uses 1 post, 0 left');
    await press(tree, 'Activate for 30 days');
    expect(calls.some((c) => c.path === '/listings/5/activate')).toBe(false);
    await press(tree, 'Yes');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/listings/5/activate')).toBe(true);
    expect(allText(tree)).toContain('You have no posts left. Buy a plan to activate.');
    expect(allText(tree)).toContain('See plans');
  });

  test('asks before editing a live post', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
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

  test('deletes an unfinished post after asking, and says so when there is a problem', async () => {
    const routes: Parameters<typeof mockApi>[0] = {
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'draft' })] },
      'DELETE /listings/5': { status: 500, body: { code: 'server_error', message: '', details: null } },
    };
    const calls = mockApi(routes);
    const tree = await render(<MyListingsScreen {...props} />);
    await press(tree, 'Delete');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await press(tree, 'Yes');
    expect(allText(tree)).toContain('Something went wrong');

    routes['DELETE /listings/5'] = { status: 204, body: undefined };
    routes['GET /me/listings'] = { body: [] };
    await press(tree, 'Delete');
    await press(tree, 'Yes');
    expect(allText(tree)).toContain('You have not posted an animal yet.');
  });

  test('a live post cannot be deleted by the seller', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [own({ status: 'live', days_left: 12 })] },
    });
    expect(allText(await render(<MyListingsScreen {...props} />))).not.toContain('Delete');
  });

  test('empty state offers to post an animal', async () => {
    mockApi({
      'GET /master-data': { body: MASTER },
      'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
      'GET /me/listings': { body: [] },
    });
    const tree = await render(<MyListingsScreen {...props} />);
    expect(allText(tree)).toContain('You have not posted an animal yet.');
    expect(allText(tree)).toContain('Post animal');
  });
});

describe('the animal list', () => {
  const page = (...ids: number[]) => ({ body: { items: ids.map((id) => ({ ...CARD, id })), next_cursor: null } });

  function List() {
    return <BuyHomeScreen filters={NO_FILTERS} setFilters={jest.fn()} onFilters={jest.fn()} onOpen={jest.fn()} onPost={jest.fn()} />;
  }
  const backToTheApp = () =>
    act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    });
  const shown = (tree: ReactTestRenderer) => (tree.root.findByType(FlatList).props as { data: { id: number }[] }).data.map((c) => c.id);

  test('new animals appear at the top, but do not move a list the buyer has scrolled', async () => {
    const routes: Parameters<typeof mockApi>[0] = { 'GET /master-data': { body: MASTER }, 'GET /listings': page(1) };
    mockApi(routes);
    const tree = await render(<List />);
    expect(shown(tree)).toEqual([1]);

    routes['GET /listings'] = page(2, 1);
    await backToTheApp();
    expect(shown(tree)).toEqual([2, 1]);

    await act(async () => {
      (tree.root.findByType(FlatList).props as { onScroll: (e: unknown) => void }).onScroll({ nativeEvent: { contentOffset: { y: 900 } } });
      await Promise.resolve();
    });
    routes['GET /listings'] = page(3, 2, 1);
    await backToTheApp();
    expect(shown(tree)).toEqual([2, 1]);
    expect(allText(tree)).toContain('1 new');
  });

  test('the map is offered only in a build that has one', async () => {
    mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings': page(1) });
    const mapButton = (tree: ReactTestRenderer) => tree.root.findAll((n) => n.props.testID === 'map-or-list').length > 0;
    expect(mapButton(await render(<List />))).toBe(true);
    expect(mapButton(await render(<MapsContext.Provider value={false}><List /></MapsContext.Provider>))).toBe(false);
  });

  test('the heart changes the card without loading the list again', async () => {
    const calls = mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings': page(1), 'POST /listings/1/favourite': { status: 204, body: null } });
    const tree = await render(<List />);
    const before = calls.filter((c) => c.path === '/listings').length;
    await press(tree, 'Save Kangayam');
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Saved Kangayam').length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.path === '/listings')).toHaveLength(before);
  });
});

test('a post can be started without internet', async () => {
  await AsyncStorage.setItem('master-data', JSON.stringify(MASTER));
  mockApi({ 'GET /me/listings': { status: 503, body: { code: 'error', message: '', details: null } }, 'GET /master-data': { status: 503, body: { code: 'error', message: '', details: null } } });
  const open = jest.fn();
  const tree = await render(<MyListingsScreen onOpenDraft={open} onOpenPlans={jest.fn()} onOpenEnquiries={jest.fn()} />);
  await press(tree, 'Post animal');
  expect(open).toHaveBeenCalled();
  expect(allText(tree)).toContain('Draft');
});

test('accepting or declining a visit asks first', async () => {
  const visit = { id: 3, listing_id: 5, kind: 'visit', role: 'seller', visit_status: 'pending', other_name: 'Kumar', other_village: 'Bhavani', animal_type_id: 1, breed_id: null, price_paise: 6500000, created_at: '2026-12-20T10:00:00Z' };
  const calls = mockApi({
    'GET /master-data': { body: MASTER },
    'GET /me/enquiries': { body: { items: [visit], next_cursor: null } },
    'POST /enquiries/3/accept': { body: {} },
    'POST /enquiries/3/decline': { body: {} },
  });
  const sent = () => calls.filter((c) => c.method === 'POST').map((c) => c.path);
  const tree = await render(<EnquiriesScreen onBack={jest.fn()} onOpenListing={jest.fn()} />);
  await press(tree, 'Accept');
  expect(allText(tree)).toContain('The buyer will see the exact place');
  await press(tree, 'No');
  expect(sent()).toEqual([]);
  await press(tree, 'Accept');
  await press(tree, 'Yes');
  await press(tree, 'Decline');
  await press(tree, 'Yes');
  expect(sent()).toEqual(['/enquiries/3/accept', '/enquiries/3/decline']);
});
