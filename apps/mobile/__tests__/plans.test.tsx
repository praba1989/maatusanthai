import React from 'react';

import { setStore, type Store } from '../src/adapters/billing';
import { PlansScreen } from '../src/screens/common/PlansScreen';
import { allText, cleanup, mockApi, press, render, type Routes } from '../test/helpers';

const PRODUCT = { id: 2, code: 'basic_seller', audience: 'seller', name_en: 'Basic', name_ta: 'அடிப்படை', price_paise: 9900, quantity: 1, is_free: false, popular: false, play_product_id: 'basic_seller' };
const ORDER = { id: 5, status: 'created', play_product_id: 'basic_seller', obfuscated_account_id: 'a', obfuscated_profile_id: '5' };

const store = (result: Awaited<ReturnType<Store['buy']>>, available = true): Store => ({ available: () => Promise.resolve(available), buy: () => Promise.resolve(result) });
const bought = store({ kind: 'purchased', purchaseToken: 'token' });

async function buy(use: Store, routes: Routes = {}): Promise<string> {
  setStore(use);
  mockApi({
    'GET /products': { body: { payments_on: true, posts_left: 1, contacts_left: 5, products: [PRODUCT] } },
    'POST /orders': { body: ORDER },
    ...routes,
  });
  const tree = await render(<PlansScreen onBack={jest.fn()} />);
  await press(tree, 'Buy for ₹99');
  return allText(tree);
}

afterEach(cleanup);

test('says what happened to the payment', async () => {
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'paid' } } })).toContain('Added to your balance');
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'pending' } } })).toContain('Payment is pending');
  expect(await buy(bought, { 'POST /orders/5/verify': { body: { ...ORDER, status: 'failed' } } })).toContain('did not go through');
  expect(await buy(store({ kind: 'cancelled' }))).toContain('Cancelled. Nothing was charged.');
  expect(await buy(store({ kind: 'unavailable' }, false))).toContain('Buying is not possible on this phone yet.');
});

test('never says "nothing was charged" after the store took the money', async () => {
  const text = await buy(bought, { 'POST /orders/5/verify': { status: 500, body: { code: 'server_error', message: '', details: null } } });
  expect(text).toContain('Payment is pending');
  expect(text).not.toContain('Nothing was charged');
});
