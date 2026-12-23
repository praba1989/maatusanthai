import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ViewSwitch } from '../components/ViewSwitch';
import { useI18n } from '../i18n';
import { api, unwrap } from '../lib/api';
import { text } from '../styles';
import { useViewMode } from '../viewMode';
import { BuyHomeScreen } from './buy/BuyHomeScreen';
import { useFilters } from './buy/FiltersContext';
import { MyListingsScreen } from './sell/MyListingsScreen';

export interface HomeActions {
  openListing: (id: number) => void;
  openFilters: () => void;
  openFavourites: () => void;
  openDraft: (localId: string) => void;
  openPlans: () => void;
  openEnquiries: (role: 'buyer' | 'seller') => void;
  openNotifications: () => void;
  openProfile: () => void;
}

/** The main screen: a Buy or Sell view, chosen with the switch at the top. */
export function HomeScreen({ actions }: { actions: HomeActions }) {
  const { app } = useI18n();
  const { mode } = useViewMode();
  const { filters, setFilters } = useFilters();
  const insets = useSafeAreaInsets();
  const unread = useQuery({
    queryKey: ['notifications'],
    queryFn: () => unwrap(api.GET('/me/notifications', { params: { query: {} } })),
    select: (page) => page.items.filter((n) => !n.read).length,
  });
  const sell = mode === 'sell';
  const fg = sell ? theme.color.onAccent : theme.color.onPrimary;

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + theme.space[2], backgroundColor: sell ? theme.color.accent : theme.color.primary }]}>
        <StatusBar barStyle={sell ? 'dark-content' : 'light-content'} />
        <View style={styles.titleRow}>
          <Text style={[text('heading', 'semibold'), styles.flex, { color: fg }]} accessibilityRole="header">
            {sell ? app.sell.myListings : app.buy.home}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={app.notifications.title} onPress={actions.openNotifications} style={styles.icon}>
            <Text style={[text('heading'), { color: fg }]}>🔔{unread.data ? ` ${unread.data}` : ''}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={app.profile.title} onPress={actions.openProfile} style={styles.icon}>
            <Text style={[text('heading'), { color: fg }]}>☰</Text>
          </Pressable>
        </View>
        <ViewSwitch />
      </View>
      {sell ? (
        <MyListingsScreen onOpenDraft={actions.openDraft} onOpenPlans={actions.openPlans} onOpenEnquiries={() => actions.openEnquiries('seller')} />
      ) : (
        <BuyHomeScreen filters={filters} setFilters={setFilters} onFilters={actions.openFilters} onOpen={actions.openListing} onFavourites={actions.openFavourites} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  header: { paddingHorizontal: theme.space[3], paddingBottom: theme.space[3], gap: theme.space[2] },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1] },
  flex: { flex: 1 },
  icon: { minWidth: theme.touchTarget, minHeight: theme.touchTarget, alignItems: 'center', justifyContent: 'center' },
});
