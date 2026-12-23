import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { AnimalCard } from '../../components/AnimalCard';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { useI18n } from '../../i18n';
import { api, unwrap } from '../../lib/api';

export function FavouritesScreen({ onOpen, onBack }: { onOpen: (id: number) => void; onBack: () => void }) {
  const { app } = useI18n();
  const favourites = useQuery({ queryKey: ['favourites'], queryFn: () => unwrap(api.GET('/me/favourites')) });
  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.buy.favourites} onBack={onBack} />
      <OfflineBanner />
      {favourites.isPending ? (
        <Loading />
      ) : favourites.isError ? (
        <ErrorState error={favourites.error} onRetry={() => void favourites.refetch()} />
      ) : favourites.data.length === 0 ? (
        <Empty message={app.buy.favouritesEmpty} />
      ) : (
        <FlatList
          data={favourites.data}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => <AnimalCard card={item} onPress={() => onOpen(item.id)} />}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={favourites.isRefetching} onRefresh={() => void favourites.refetch()} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  list: { padding: theme.space[3], gap: theme.space[3] },
});
