import { useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';

import { api, unwrap, type Schemas } from './api';

type Pages = InfiniteData<{ items: Schemas['CardOut'][] }>;

/**
 * Saves or removes one animal. The open list is changed in place, not loaded again, so it does not jump.
 * It stays "pending" until every list shows the new state, so the heart does not flicker.
 */
export function useFavourite(listingId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => {
      const params = { params: { path: { listing_id: listingId } } };
      return on ? unwrap(api.POST('/listings/{listing_id}/favourite', params)) : unwrap(api.DELETE('/listings/{listing_id}/favourite', params));
    },
    onSuccess: (_data, on) => {
      const mark = (card: Schemas['CardOut']) => (card.id === listingId ? { ...card, is_favourite: on } : card);
      client.setQueriesData<Pages>({ queryKey: ['search'] }, (old) => old && { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.map(mark) })) });
    },
    onSettled: () => Promise.all([['listing', listingId], ['favourites']].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
