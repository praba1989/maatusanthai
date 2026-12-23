import { theme } from '@maatusanthai/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { AnimalCard } from '../../components/AnimalCard';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { useI18n } from '../../i18n';
import { api, unwrap } from '../../lib/api';
import { useMasterData } from '../../lib/masterData';
import { searchQuery, type Filters } from './filters';

export function BuyHomeScreen({ filters, onFilters, onOpen, onFavourites, setFilters }: { filters: Filters; setFilters: (f: Filters) => void; onFilters: () => void; onOpen: (id: number) => void; onFavourites: () => void }) {
  const { app } = useI18n();
  const master = useMasterData();
  const [view, setView] = useState<'list' | 'map'>('list');
  const pages = useInfiniteQuery({
    queryKey: ['search', filters],
    initialPageParam: '',
    queryFn: ({ pageParam }) => unwrap(api.GET('/listings', { params: { query: searchQuery(filters, pageParam || undefined) } })),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const typeOptions = [{ value: 0, label: app.buy.allTypes }, ...master.types.map((t) => ({ value: t.id, label: master.typeName(t.id) }))];
  const withPoints = items.filter((i) => i.approx_point);

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      <View style={styles.bar}>
        <ChipGroup options={typeOptions} value={filters.animalTypeId ?? 0} onChange={(id) => setFilters({ ...filters, animalTypeId: id === 0 ? null : id })} />
        <View style={styles.row}>
          <Button label={app.buy.filters} variant="secondary" onPress={onFilters} style={styles.flex} />
          <Button label={view === 'list' ? app.buy.map : app.buy.list} variant="secondary" onPress={() => setView(view === 'list' ? 'map' : 'list')} style={styles.flex} />
          <Button label="♡" variant="secondary" onPress={onFavourites} />
        </View>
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
          initialRegion={{ latitude: withPoints[0]?.approx_point?.latitude ?? 11.1271, longitude: withPoints[0]?.approx_point?.longitude ?? 78.6569, latitudeDelta: 1, longitudeDelta: 1 }}
        >
          {withPoints.map((item) =>
            item.approx_point ? <Marker key={item.id} coordinate={item.approx_point} onCalloutPress={() => onOpen(item.id)} onPress={() => onOpen(item.id)} pinColor={theme.color.primary} /> : null,
          )}
        </MapView>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => <AnimalCard card={item} onPress={() => onOpen(item.id)} />}
          contentContainerStyle={styles.list}
          onEndReached={() => pages.hasNextPage && !pages.isFetchingNextPage && void pages.fetchNextPage()}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={pages.isRefetching} onRefresh={() => void pages.refetch()} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  bar: { padding: theme.space[3], gap: theme.space[2], backgroundColor: theme.color.surface, borderBottomWidth: 1, borderBottomColor: theme.color.border },
  row: { flexDirection: 'row', gap: theme.space[2] },
  flex: { flex: 1 },
  list: { padding: theme.space[3], gap: theme.space[3] },
});
