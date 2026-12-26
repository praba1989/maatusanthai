import React from 'react';

import { createPlayStore, setStore, unavailableStore, type Store } from '../src/adapters/billing';
import { finishPurchases } from '../src/lib/unfinishedPurchases';
import { PlansScreen } from '../src/screens/common/PlansScreen';
import { allText, cleanup, mockApi, press, render, type Routes } from '../test/helpers';

const PRODUCT = { id: 2, code: 'basic_seller', audience: 'seller', name_en: 'Basic', name_ta: 'அடிப்படை', price_paise: 9900, quantity: 1, is_free: false, popular: false, play_product_id: 'basic_seller' };
const ORDER = { id: 5, status: 'created', play_product_id: 'basic_seller', obfuscated_account_id: 'a', obfuscated_profile_id: '5' };

const store = (result: Awaited<ReturnType<Store['buy']>>, price = '₹99.00'): Store => ({
  prices: () => Promise.resolve(new Map([['basic_seller', price]])),
  buy: () => Promise.resolve(result),
  unfinished: () => Promise.resolve([{ orderId: 4, purchaseToken: 'earlier-token' }]),
});
const bought = store({ kind: 'purchased', purchaseToken: 'token' });

async function buy(use: Store, routes: Routes = {}, label = 'Buy for ₹99'): Promise<string> {
  setStore(use);
  mockApi({
    'GET /products': { body: { payments_on: true, posts_paid: true, posts_left: 1, contacts_left: 5, products: [PRODUCT] } },
    'POST /orders': { body: ORDER },
    ...routes,
  });
  const tree = await render(<PlansScreen onBack={jest.fn()} />);
  await press(tree, label);
  return allText(tree);
}

afterEach(cleanup);

test('says what happened to the payment', async () => {
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'paid' } } })).toContain('Added to your balance');
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'pending' } } })).toContain('Payment is pending');
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'failed' } } })).toContain('did not go through');
  expect(await buy(store({ kind: 'cancelled' }))).toContain('Cancelled. Nothing was charged.');
  expect(await buy(unavailableStore)).toContain('Buying is not possible on this phone yet.');
});

test('never says "nothing was charged" after the store took the money', async () => {
  const text = await buy(bought, { 'POST /orders/5/verify': { status: 500, body: { code: 'server_error', message: '', details: null } } });
  expect(text).toContain('Payment is pending');
  expect(text).not.toContain('Nothing was charged');
});

test('the button shows the price Google charges, and a plan Google does not know cannot be bought', async () => {
  expect(await buy(store({ kind: 'cancelled' }, '₹1,049.00'), {}, 'Buy for ₹1,049')).toContain('Nothing was charged');
  const empty: Store = { ...bought, prices: () => Promise.resolve(new Map()) };
  expect(await buy(empty)).toContain('Buying is not possible');
});

test('says so when the server is not connected to Google yet', async () => {
  expect(await buy(bought, { 'POST /orders': { status: 503, body: { code: 'payments_not_ready', message: '', details: null } } })).toContain('Buying is not possible');
});

test('an earlier payment that was not finished is added instead of paying again', async () => {
  expect(await buy(store({ kind: 'owned' }), { 'POST /orders/4/verify': { body: { ...ORDER, id: 4, status: 'paid' } } })).toContain('Added to your balance');
  expect(await buy(store({ kind: 'owned' }), { 'POST /orders/4/verify': { status: 503, body: { code: 'x', message: '', details: null } } })).toContain('Payment is pending');
});

test('one purchase that fails does not stop the others from being finished', async () => {
  setStore({ ...bought, unfinished: () => Promise.resolve([{ orderId: 1, purchaseToken: 'someone-else' }, { orderId: 2, purchaseToken: 'mine-token' }]) });
  const calls = mockApi({ 'POST /orders/1/verify': { status: 404, body: { code: 'not_found', message: '', details: null } }, 'POST /orders/2/verify': { body: { ...ORDER, id: 2, status: 'paid' } } });
  expect(await finishPurchases()).toBe(1);
  expect(calls.map((c) => c.body)).toEqual([{ purchase_token: 'someone-else' }, { purchase_token: 'mine-token' }]);
});

test('reads the answers of the Android part', async () => {
  const native = {
    products: jest.fn(() => Promise.resolve([{ id: 'basic_seller', price: '₹99.00' }])),
    buy: jest.fn(() => Promise.resolve({ kind: 'purchased', token: 'token' })),
    unfinished: jest.fn(() => Promise.resolve([{ token: 't1', profileId: '12' }, { token: 't2', profileId: '' }])),
  };
  const play = createPlayStore(native);
  const request = { playProductId: 'basic_seller', obfuscatedAccountId: 'a', obfuscatedProfileId: '5' };
  expect((await play.prices(['basic_seller', '']))?.get('basic_seller')).toBe('₹99.00');
  expect(native.products).toHaveBeenCalledWith(['basic_seller']);
  expect(await play.buy(request)).toEqual({ kind: 'purchased', purchaseToken: 'token' });
  expect(native.buy).toHaveBeenCalledWith('basic_seller', 'a', '5');
  expect(await play.unfinished()).toEqual([{ orderId: 12, purchaseToken: 't1' }]);
  native.buy.mockResolvedValueOnce({ kind: 'purchased', token: '' });
  await expect(play.buy(request)).rejects.toThrow();
  native.products.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'unavailable' }));
  expect(await play.prices(['basic_seller'])).toBeNull();
});

test('while posting is free, only the plans for contacts are shown', async () => {
  const contacts = { ...PRODUCT, id: 3, code: 'basic_buyer', audience: 'buyer', quantity: 5, play_product_id: 'basic_buyer' };
  mockApi({ 'GET /products': { body: { payments_on: true, posts_paid: false, posts_left: 1, contacts_left: 5, products: [contacts] } } });
  const text = allText(await render(<PlansScreen onBack={jest.fn()} />));
  expect(text).toContain('Posting is free. Contacts left: 5');
  expect(text).toContain('Plans for contacts');
  expect(text).not.toContain('Plans for posting');
});
