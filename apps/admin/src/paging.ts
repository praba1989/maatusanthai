import { useState } from 'react';

export const PAGE_SIZE = 20;

export interface PagerState {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  busy: boolean;
  previous: () => void;
  next: () => void;
}

/** The page number. It goes back to the first page when the filter (`key`) changes. */
function usePageIndex(key: string) {
  const [at, setAt] = useState({ key, index: 0 });
  const index = at.key === key ? at.index : 0;
  return [index, (next: number) => setAt({ key, index: next })] as const;
}

interface CursorQuery<T> {
  data: { pages: { items: T[] }[] } | undefined;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<{ data?: { pages: unknown[] } | undefined }>;
}

/** One page at a time from an API that only knows "what comes after this row". */
export function useCursorPages<T>(query: CursorQuery<T>, key: string): { rows: T[]; pager: PagerState } {
  const [wanted, setIndex] = usePageIndex(key);
  const loaded = query.data?.pages ?? [];
  const index = Math.max(0, Math.min(wanted, loaded.length - 1));
  async function next() {
    if (index + 1 >= loaded.length) {
      const result = await query.fetchNextPage();
      if ((result.data?.pages.length ?? 0) <= index + 1) return;
    }
    setIndex(index + 1);
  }
  return {
    rows: loaded[index]?.items ?? [],
    pager: {
      page: index + 1,
      hasPrevious: index > 0,
      hasNext: index + 1 < loaded.length || query.hasNextPage,
      busy: query.isFetchingNextPage,
      previous: () => setIndex(index - 1),
      next: () => void next(),
    },
  };
}

/** Pages for a list that the API sends in one piece. */
export function useListPages<T>(all: readonly T[] | undefined, key = ''): { rows: T[]; pager: PagerState } {
  const [wanted, setIndex] = usePageIndex(key);
  const total = all?.length ?? 0;
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const index = Math.min(wanted, last);
  return {
    rows: (all ?? []).slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE),
    pager: {
      page: index + 1,
      hasPrevious: index > 0,
      hasNext: index < last,
      busy: false,
      previous: () => setIndex(index - 1),
      next: () => setIndex(index + 1),
    },
  };
}
