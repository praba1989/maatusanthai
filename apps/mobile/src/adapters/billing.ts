/**
 * Google Play Billing, behind a small interface.
 *
 * The real store needs the app uploaded to a Play Console account, so this build uses
 * `unavailableStore`. docs/mobile-billing-and-push.md lists the steps to plug in the
 * Play Billing library. The server checks every purchase with Google before it adds anything.
 */
export interface PurchaseRequest {
  playProductId: string;
  obfuscatedAccountId: string;
  obfuscatedProfileId: string; // our order id; the server checks it matches
}

export type PurchaseResult = { kind: 'purchased' | 'pending'; purchaseToken: string } | { kind: 'cancelled' } | { kind: 'unavailable' };

export interface Store {
  available: () => Promise<boolean>;
  buy: (request: PurchaseRequest) => Promise<PurchaseResult>;
}

export const unavailableStore: Store = {
  available: () => Promise.resolve(false),
  buy: () => Promise.resolve({ kind: 'unavailable' }),
};

let current: Store = unavailableStore;
export function setStore(store: Store): void {
  current = store;
}
export function getStore(): Store {
  return current;
}
