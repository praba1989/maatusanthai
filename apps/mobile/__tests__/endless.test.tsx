import React from 'react';
import { FlatList } from 'react-native';
import { act, type ReactTestRenderer } from 'react-test-renderer';

import type { Schemas } from '../src/lib/api';
import { NO_FILTERS } from '../src/screens/buy/filters';
import { BuyHomeScreen } from '../src/screens/buy/BuyHomeScreen';
import { EnquiriesScreen } from '../src/screens/common/EnquiriesScreen';
import { NotificationsScreen } from '../src/screens/common/NotificationsScreen';
import { MyListingsScreen } from '../src/screens/sell/MyListingsScreen';
import { allText, cleanup, flush, MASTER, mockApi, press, render } from '../test/helpers';

afterEach(cleanup);

const count = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
const rows = (tree: ReactTestRenderer) => (tree.root.findByType(FlatList).props.data as unknown[]).length;
async function scrollToEnd(tree: ReactTestRenderer) {
  await act(async () => {
    (tree.root.findByType(FlatList).props as { onEndReached: () => void }).onEndReached();
    await Promise.resolve();
  });
  await flush();
}

const card = (id: number): Schemas['CardOut'] => ({
  id, animal_type_id: 1, breed_id: null, sex: 'female', age_months: 36, milk_litres_per_day: null, price_paise: 4500000, district: 'Erode', taluk: 'Bhavani',
  approx_point: null, distance_km: null, photo: null, is_favourite: false, is_own: false, by_broker: false,
} as unknown as Schemas['CardOut']);

const home = <BuyHomeScreen filters={NO_FILTERS} setFilters={jest.fn()} onFilters={jest.fn()} onOpen={jest.fn()} onPost={jest.fn()} />;

test('45 posts come 20 at a time while scrolling, and a broken connection can be tried again', async () => {
  let online = true;
  const calls = mockApi({
    'GET /master-data': { body: MASTER },
    'GET /listings': (_body, url) => {
      const start = Number(url.searchParams.get('cursor') ?? 0);
      if (start > 0 && !online) return { status: 503, body: { code: 'error', message: '', details: null } };
      return { body: { items: count(start, Math.min(45, start + 20)).map((i) => card(i + 1)), next_cursor: start + 20 < 45 ? String(start + 20) : null } };
    },
  });
  const tree = await render(home);
  expect(rows(tree)).toBe(20);
  await scrollToEnd(tree);
  expect(rows(tree)).toBe(40);

  online = false;
  await scrollToEnd(tree);
  expect(rows(tree)).toBe(40); // what was loaded stays
  const asked = calls.length;
  await scrollToEnd(tree);
  expect(calls).toHaveLength(asked); // not again and again by itself
  online = true;
  await press(tree, 'Try again');
  expect(rows(tree)).toBe(45);

  const end = calls.length;
  await scrollToEnd(tree);
  expect(calls).toHaveLength(end); // nothing more to ask for
});

test('a sign turns at the bottom while the next posts load', async () => {
  mockApi({ 'GET /master-data': { body: MASTER }, 'GET /listings': { body: { items: count(0, 20).map((i) => card(i + 1)), next_cursor: '20' } } });
  const tree = await render(home);
  const signs = () => tree.root.findAll((n) => n.props.testID === 'loading-more').length;
  expect(signs()).toBe(0);
  const answer = globalThis.fetch;
  globalThis.fetch = jest.fn(() => new Promise<Response>(() => undefined)) as typeof fetch;
  await scrollToEnd(tree);
  expect(signs()).toBeGreaterThan(0);
  globalThis.fetch = answer;
});

test('older enquiries and notifications load too, and all are marked as read', async () => {
  const enquiry = (id: number) => ({ id, listing_id: 1, role: 'seller', kind: 'call', visit_status: '', other_name: 'Mani', other_village: null, animal_type_id: 1, breed_id: null, price_paise: null, created_at: '2026-12-20T10:00:00Z' });
  const note = (id: number) => ({ id, kind: 'staff', title: `t${id}`, body: 'b', data: {}, read: false, created_at: '2026-12-20T10:00:00Z' });
  const paged = (make: (id: number) => object, more: object = {}) => (_body: unknown, url: URL) => {
    const last = Number(url.searchParams.get('cursor') ?? 71);
    return { body: { items: count(0, Math.min(50, last - 1)).map((i) => make(last - 1 - i)), next_cursor: last > 51 ? last - 50 : null, ...more } };
  };
  const calls = mockApi({ 'GET /master-data': { body: MASTER }, 'GET /me/enquiries': paged(enquiry), 'GET /me/notifications': paged(note, { unread: 70 }), 'POST /me/notifications/read': { status: 204, body: null } });
  const enquiries = await render(<EnquiriesScreen onBack={jest.fn()} onOpenListing={jest.fn()} />);
  expect(rows(enquiries)).toBe(50);
  await scrollToEnd(enquiries);
  expect(rows(enquiries)).toBe(70);
  await cleanup();
  const notes = await render(<NotificationsScreen onBack={jest.fn()} onGo={jest.fn()} onSettings={jest.fn()} />);
  await scrollToEnd(notes);
  expect(rows(notes)).toBe(70);
  await press(notes, 'Mark all as read');
  expect(calls.find((c) => c.path === '/me/notifications/read')?.body).toEqual({ ids: null });
});

test('a broker reaches every own post, and the count says when there are more', async () => {
  const own = (id: number) => ({
    id, status: 'live', animal_type_id: 1, breed_id: null, sex: 'male', age_months: 36, milk_litres_per_day: null, price_paise: 6000000, description: '', state_id: 1, district_id: 1, taluk_id: 1, village_id: 1,
    place: 'Bhavani', latitude: '11.2', longitude: '77.5', expires_at: null, days_left: null, rejection_reason: null, rejection_note: '', media: [], edit: null, broker_seller: null, owner_price_paise: null, margin_paise: null, is_private: false, sale_question: null,
  });
  mockApi({
    'GET /master-data': { body: MASTER },
    'GET /products': { body: { payments_on: false, posts_paid: false, posts_left: 0, contacts_left: 0, products: [] } },
    'GET /me/enquiries': { body: { items: [], next_cursor: null } },
    'GET /me/listings': (_body, url) => ({ body: count(Number(url.searchParams.get('offset')), Math.min(42, Number(url.searchParams.get('offset')) + Number(url.searchParams.get('limit')))).map((i) => own(i + 1)) }),
  });
  const tree = await render(<MyListingsScreen onOpenDraft={jest.fn()} onOpenPlans={jest.fn()} onOpenEnquiries={jest.fn()} />);
  expect(rows(tree)).toBe(30);
  expect(allText(tree)).toContain('30+');
  await scrollToEnd(tree);
  expect(rows(tree)).toBe(42);
  expect(allText(tree)).not.toContain('42+');
});
