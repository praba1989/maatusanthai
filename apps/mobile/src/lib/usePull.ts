import { useState } from 'react';

/** The pull-down spinner. It turns only when the user pulls, not when the screen checks for news by itself. */
export function usePull(refetch: () => Promise<unknown>): { refreshing: boolean; onRefresh: () => void } {
  const [refreshing, setRefreshing] = useState(false);
  async function pull() {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }
  return { refreshing, onRefresh: () => void pull() };
}
