import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { AnimalGrid } from '../../components/AnimalGrid';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { useI18n } from '../../i18n';
import { api, unwrap } from '../../lib/api';
import { usePull } from '../../lib/usePull';

export function FavouritesScreen({ onOpen, onBack }: { onOpen: (id: number) => void; onBack: () => void }) {
  const { app } = useI18n();
  const favourites = useQuery({ queryKey: ['favourites'], queryFn: () => unwrap(api.GET('/me/favourites')) });
  const pull = usePull(favourites.refetch);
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
        <AnimalGrid items={favourites.data} onOpen={onOpen} refreshControl={<RefreshControl {...pull} />} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
});
