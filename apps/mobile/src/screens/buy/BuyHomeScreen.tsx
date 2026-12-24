import { theme } from '@maatusanthai/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import React, { useEffect, useRef, useState } from 'react';
import { type FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimalGrid } from '../../components/AnimalGrid';
import { Button } from '../../components/Button';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { fill, useI18n } from '../../i18n';
import { api, unwrap, type Schemas } from '../../lib/api';
import { regionFor } from '../../lib/region';
import { useMasterData } from '../../lib/masterData';
import { REFRESH_MS } from '../../lib/refresh';
import { searchQuery, type Filters } from './filters';

const NEAR_TOP = 120;

export function BuyHomeScreen({ filters, onFilters, onOpen, onFavourites, setFilters }: { filters: Filters; setFilters: (f: Filters) => void; onFilters: () => void; onOpen: (id: number) => void; onFavourites: () => void }) {
  const { app } = useI18n();
  const insets = useSafeAreaInsets();
  const master = useMasterData();
  const [view, setView] = useState<'list' | 'map'>('list');
  const list = useRef<FlatList<Schemas['CardOut']>>(null);
  const atTop = useRef(true);
  const pages = useInfiniteQuery({
    queryKey: ['search', filters],
    initialPageParam: '',
    queryFn: ({ pageParam }) => unwrap(api.GET('/listings', { params: { query: searchQuery(filters, pageParam || undefined) } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    // Coming back to the app, or the internet coming back, must not move the list either.
    refetchOnWindowFocus: () => atTop.current,
    refetchOnReconnect: () => atTop.current,
  });
  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const [pulling, setPulling] = useState(false);

  // Asks for the newest page every half minute. At the top of the list new animals appear by themselves.
  // Further down the list must not jump under the buyer's finger, so a button says how many there are.
  const latest = useQuery({
    queryKey: ['search-latest', filters],
    queryFn: () => unwrap(api.GET('/listings', { params: { query: searchQuery(filters) } })),
    refetchInterval: REFRESH_MS,
    enabled: pages.isSuccess,
    staleTime: 0,
  });
  const known = new Set(items.map((i) => i.id));
  const fresh = latest.data?.items.filter((i) => !known.has(i.id)).length ?? 0;
  const { refetch } = pages;
  // A new list (other filters, or back from the map) starts at the top.
  useEffect(() => {
    atTop.current = true;
  }, [filters, view]);
  useEffect(() => {
    if (fresh > 0 && atTop.current) void refetch();
  }, [fresh, refetch]);

  async function pull() {
    setPulling(true);
    await refetch();
    setPulling(false);
  }
  async function showNew() {
    await refetch();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  }

  // How many choices were made on the filters page.
  const active = [filters.place, filters.distance, filters.maxPriceRupees].filter((f) => f !== null).length;
  const typeOptions = [{ value: 0, label: app.buy.allTypes }, ...master.types.map((t) => ({ value: t.id, label: master.typeName(t.id) }))];
  const withPoints = items.filter((i) => i.approx_point);

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      <View style={styles.bar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.barContent}>
          <Button variant="chip" label={active > 0 ? `${app.buy.filters} (${active})` : app.buy.filters} selected={active > 0} onPress={onFilters} testID="filters" />
          <Button variant="chip" label="♡" accessibilityLabel={app.buy.favourites} onPress={onFavourites} />
          <View style={styles.divider} />
          {typeOptions.map((type) => (
            <Button key={type.value} variant="chip" label={type.label} selected={type.value === (filters.animalTypeId ?? 0)} onPress={() => setFilters({ ...filters, animalTypeId: type.value === 0 ? null : type.value })} />
          ))}
        </ScrollView>
      </View>
      {pages.isPending ? (
        <Loading />
      ) : pages.isError ? (
        <ErrorState error={pages.error} onRetry={() => void pages.refetch()} />
      ) : items.length === 0 ? (
        <Empty message={app.buy.empty} action={app.buy.filters} onAction={onFilters} />
      ) : view === 'map' ? (
        <MapView
          style={styles.flex}
          initialRegion={regionFor(withPoints.flatMap((i) => (i.approx_point ? [i.approx_point] : [])))}
        >
          {withPoints.map((item) =>
            item.approx_point ? <Marker key={item.id} coordinate={item.approx_point} onCalloutPress={() => onOpen(item.id)} onPress={() => onOpen(item.id)} pinColor={theme.color.primary} /> : null,
          )}
        </MapView>
      ) : (
        <View style={styles.flex}>
          <AnimalGrid
            listRef={list}
            items={items}
            onOpen={onOpen}
            onScroll={(event) => {
              atTop.current = event.nativeEvent.contentOffset.y < NEAR_TOP;
            }}
            scrollEventThrottle={100}
            onEndReached={() => pages.hasNextPage && !pages.isFetchingNextPage && void pages.fetchNextPage()}
            onEndReachedThreshold={0.5}
            refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
          />
          {fresh > 0 && <Button label={`↑ ${fill(app.buy.newOnes, { count: fresh })}`} onPress={() => void showNew()} style={styles.newOnes} testID="new-animals" />}
        </View>
      )}
      {items.length > 0 && <Button label={view === 'list' ? app.buy.map : app.buy.list} onPress={() => setView(view === 'list' ? 'map' : 'list')} style={[styles.viewButton, { bottom: insets.bottom + theme.space[3] }]} testID="map-or-list" />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  bar: { backgroundColor: theme.color.surface, borderBottomWidth: 1, borderBottomColor: theme.color.border },
  barContent: { paddingHorizontal: theme.space[3], paddingVertical: theme.space[1], gap: theme.space[1], alignItems: 'center' },
  divider: { width: 1, height: 28, backgroundColor: theme.color.border, marginHorizontal: theme.space[0] },
  viewButton: { position: 'absolute', alignSelf: 'center', borderRadius: theme.radius.chip, minHeight: theme.touchTarget, paddingHorizontal: theme.space[4] },
  flex: { flex: 1 },
  newOnes: { position: 'absolute', top: theme.space[2], alignSelf: 'center', borderRadius: theme.radius.chip, paddingHorizontal: theme.space[4] },
});
