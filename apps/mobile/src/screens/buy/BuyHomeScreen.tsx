import { theme } from '@maatusanthai/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View, type FlatList } from 'react-native';
import MapView, { Circle, Marker } from 'react-native-maps';

import { AnimalGrid } from '../../components/AnimalGrid';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { SellBanner } from '../../components/SellBanner';
import { TypeBar } from '../../components/TypeBar';
import { fill, useI18n } from '../../i18n';
import { api, unwrap, type Schemas } from '../../lib/api';
import { useHasMap } from '../../lib/maps';
import { useMasterData } from '../../lib/masterData';
import { regionFor } from '../../lib/region';
import { REFRESH_MS } from '../../lib/refresh';
import { text } from '../../styles';
import { searchQuery, type Filters } from './filters';

const NEAR_TOP = 120;
/** The animal is somewhere inside this circle around the approximate point the server sends. */
const AREA_METRES = 1600;

interface Props {
  filters: Filters;
  setFilters: (f: Filters) => void;
  onFilters: () => void;
  onOpen: (id: number) => void;
  onPost: () => void;
  /** Greeting and switch; it slides away with the list. The short one stands above the map. */
  top?: ReactNode;
  shortTop?: ReactNode;
}

export function BuyHomeScreen({ filters, setFilters, onFilters, onOpen, onPost, top, shortTop }: Props) {
  const { app } = useI18n();
  const master = useMasterData();
  const hasMap = useHasMap();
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
  const [barAt, setBarAt] = useState(Infinity); // where the line of animal types is in the list
  const [passed, setPassed] = useState(false);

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
    list.current?.scrollToOffset({ offset: 0, animated: false });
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
  const withPoints = items.filter((i) => i.approx_point);
  const typeBar = <TypeBar value={filters.animalTypeId} onChange={(id) => setFilters({ ...filters, animalTypeId: id })} onFilters={onFilters} activeFilters={active} />;
  const sectionTitle = (
    <View style={styles.section}>
      <Text style={[text('heading', 'semibold'), styles.flex]} accessibilityRole="header">
        {filters.distance ? app.buy.nearMe : (filters.place?.label ?? app.home.newest)}
      </Text>
      {hasMap && items.length > 0 && (
        <Pressable accessibilityRole="button" onPress={() => { setPassed(false); setView(view === 'list' ? 'map' : 'list'); }} style={styles.mapLink} testID="map-or-list">
          <Icon name={view === 'list' ? 'map' : 'list'} size={20} color={theme.color.primary} />
          <Text style={[text('label', 'semibold'), styles.green]}>{view === 'list' ? app.buy.map : app.buy.list}</Text>
        </Pressable>
      )}
    </View>
  );

  if (view === 'map' && items.length > 0) {
    return (
      <View style={styles.screen}>
        <OfflineBanner />
        <View style={styles.mapTop}>
          {shortTop}
          {typeBar}
          {sectionTitle}
        </View>
        <View style={styles.mapBox}>
          <MapView style={styles.flex} initialRegion={regionFor(withPoints.flatMap((i) => (i.approx_point ? [i.approx_point] : [])))}>
            {withPoints.map((item) =>
              item.approx_point ? (
                <React.Fragment key={item.id}>
                  <Circle center={item.approx_point} radius={AREA_METRES} strokeColor={theme.color.primary} fillColor={theme.color.mapArea} strokeWidth={2} />
                  {/* A round dot, not a pin: a pin looks like the exact house. */}
                  <Marker coordinate={item.approx_point} anchor={{ x: 0.5, y: 0.5 }} onPress={() => onOpen(item.id)} tracksViewChanges={false} accessibilityLabel={`${master.typeName(item.animal_type_id)} ${item.taluk}`}>
                    <View style={styles.dot} />
                  </Marker>
                </React.Fragment>
              ) : null,
            )}
          </MapView>
        </View>
        <Text style={[text('label'), styles.mapHint]}>{app.home.mapHint}</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <OfflineBanner />
      <View style={styles.flex}>
        <AnimalGrid
          listRef={list}
          items={items}
          onOpen={onOpen}
          onScroll={(event) => {
            const y = event.nativeEvent.contentOffset.y;
            atTop.current = y < NEAR_TOP;
            setPassed(y > barAt);
          }}
          scrollEventThrottle={50}
          onEndReached={() => pages.hasNextPage && !pages.isFetchingNextPage && void pages.fetchNextPage()}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
          ListHeaderComponent={
            <View style={styles.header}>
              {top}
              <SellBanner onPress={onPost} />
              <Text style={text('heading', 'semibold')} accessibilityRole="header">
                {app.home.types}
              </Text>
              <View onLayout={(event) => setBarAt(event.nativeEvent.layout.y)}>{typeBar}</View>
              {sectionTitle}
            </View>
          }
          ListEmptyComponent={
            pages.isPending ? <Loading /> : pages.isError ? <ErrorState error={pages.error} onRetry={() => void pages.refetch()} /> : <Empty message={app.buy.empty} action={app.buy.filters} onAction={onFilters} />
          }
        />
        {/* Further down the list only this line stays, so there is more room for the animals. */}
        {passed && items.length > 0 && <View style={styles.sticky}>{typeBar}</View>}
        {fresh > 0 && <Button label={`↑ ${fill(app.buy.newOnes, { count: fresh })}`} onPress={() => void showNew()} style={styles.newOnes} testID="new-animals" />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  flex: { flex: 1 },
  header: { gap: theme.space[2] },
  section: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  mapLink: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1], minHeight: theme.touchTarget, paddingLeft: theme.space[2] },
  green: { color: theme.color.primary },
  sticky: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: theme.space[3], paddingVertical: theme.space[1], backgroundColor: theme.color.cream },
  mapTop: { paddingHorizontal: theme.space[3], paddingTop: theme.space[1], gap: theme.space[1] },
  mapBox: { flex: 1, marginHorizontal: theme.space[2], borderRadius: theme.radius.panel, overflow: 'hidden' },
  mapHint: { color: theme.color.textMuted, paddingHorizontal: theme.space[3], paddingTop: theme.space[1] },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: theme.color.surface, backgroundColor: theme.color.primary, opacity: 0.85 },
  newOnes: { position: 'absolute', top: 64, alignSelf: 'center', paddingHorizontal: theme.space[4] },
});
