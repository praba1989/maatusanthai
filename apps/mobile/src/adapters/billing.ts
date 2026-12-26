/**
 * Google Play Billing, behind a small interface.
 *
 * The app only opens Google's payment window and passes the purchase token on. The server checks every
 * purchase with Google before it adds anything, and it also consumes the purchase.
 */
import NativeBilling, { type Spec } from '../specs/NativeBilling';

export interface PurchaseRequest {
  playProductId: string;
  obfuscatedAccountId: string;
  obfuscatedProfileId: string; // our order id; the server checks it matches
}

export type PurchaseResult =
  | { kind: 'purchased' | 'pending'; purchaseToken: string }
  | { kind: 'cancelled' }
  | { kind: 'unavailable' }
  | { kind: 'owned' }; // an earlier purchase of this plan is paid but not finished yet

export interface UnfinishedPurchase {
  orderId: number;
  purchaseToken: string;
}

export interface Store {
  /** What Google charges, by product id. A plan that is missing cannot be bought. Null: no store on this phone. */
  prices: (playProductIds: string[]) => Promise<Map<string, string> | null>;
  buy: (request: PurchaseRequest) => Promise<PurchaseResult>;
  unfinished: () => Promise<UnfinishedPurchase[]>;
}

export const unavailableStore: Store = {
  prices: () => Promise.resolve(null),
  buy: () => Promise.resolve({ kind: 'unavailable' }),
  unfinished: () => Promise.resolve([]),
};

const isUnavailable = (failure: unknown) => failure instanceof Error && 'code' in failure && failure.code === 'unavailable';

export function createPlayStore(native: Pick<Spec, 'products' | 'buy' | 'unfinished'>): Store {
  return {
    async prices(playProductIds) {
      try {
        const found = await native.products(playProductIds.filter(Boolean));
        return new Map(found.map((p) => [p.id, p.price]));
      } catch (failure) {
        if (isUnavailable(failure)) return null; // for example a phone without the Play Store
        throw failure;
      }
    },
    async buy(request) {
      const { kind, token } = await native.buy(request.playProductId, request.obfuscatedAccountId, request.obfuscatedProfileId);
      if ((kind === 'purchased' || kind === 'pending') && token) return { kind, purchaseToken: token };
      if (kind === 'cancelled' || kind === 'owned' || kind === 'unavailable') return { kind };
      throw new Error('unknown answer from the store');
    },
    async unfinished() {
      const rows = await native.unfinished();
      return rows.filter((r) => /^\d+$/.test(r.profileId)).map((r) => ({ orderId: Number(r.profileId), purchaseToken: r.token }));
    },
  };
}

let current: Store = NativeBilling ? createPlayStore(NativeBilling) : unavailableStore;
export function setStore(store: Store): void {
  current = store;
}
export function getStore(): Store {
  return current;
}
