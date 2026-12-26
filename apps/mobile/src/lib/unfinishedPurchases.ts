import { useQuery, useQueryClient } from '@tanstack/react-query';

import { getStore } from '../adapters/billing';
import { api, unwrap } from './api';

/**
 * Sends paid purchases to the server that it did not hear about, for example because the internet dropped or the app
 * closed right after paying. The server checks each one with Google and adds it once. Gives how many are now added.
 */
export async function finishPurchases(): Promise<number> {
  let added = 0;
  for (const { orderId, purchaseToken } of await getStore().unfinished()) {
    try {
      const order = await unwrap(api.POST('/orders/{order_id}/verify', { params: { path: { order_id: orderId } }, body: { purchase_token: purchaseToken } }));
      if (order.status === 'paid') added += 1;
    } catch {
      // Another account's purchase, or no internet: the next check tries again, and Google tells the server too.
    }
  }
  return added;
}

/** Checks when the home screen opens and each time the app comes back to the front. */
export function useUnfinishedPurchases(): void {
  const client = useQueryClient();
  useQuery({
    queryKey: ['unfinished-purchases'],
    queryFn: async () => {
      const added = await finishPurchases();
      if (added > 0) void client.invalidateQueries({ queryKey: ['products'] });
      return added;
    },
    staleTime: 0,
    retry: false,
  });
}
