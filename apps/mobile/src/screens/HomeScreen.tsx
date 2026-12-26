import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { Image, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logo from '../assets/logo.png';
import { useAuth } from '../auth';
import { RoundButton } from '../components/RoundButton';
import { ViewSwitch } from '../components/ViewSwitch';
import { fill, useI18n } from '../i18n';
import { api, unwrap } from '../lib/api';
import { REFRESH_MS } from '../lib/refresh';
import { useUnfinishedPurchases } from '../lib/unfinishedPurchases';
import { text } from '../styles';
import { useViewMode } from '../viewMode';
import { BuyHomeScreen } from './buy/BuyHomeScreen';
import { useFilters } from './buy/FiltersContext';
import { MyListingsScreen } from './sell/MyListingsScreen';

export interface HomeActions {
  openListing: (id: number) => void;
  openFilters: () => void;
  openDraft: (localId: string) => void;
  openPlans: () => void;
  openEnquiries: (role: 'buyer' | 'seller') => void;
  openNotifications: () => void;
  postAnimal: () => void;
}

/** The main screen: a Buy or Sell view, chosen with the switch. The greeting is part of the list and slides away with it. */
export function HomeScreen({ actions }: { actions: HomeActions }) {
  const { mode } = useViewMode();
  const { filters, setFilters } = useFilters();
  const insets = useSafeAreaInsets();
  useUnfinishedPurchases();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      {mode === 'sell' ? (
        <MyListingsScreen top={<HomeTop onNotifications={actions.openNotifications} />} onOpenDraft={actions.openDraft} onOpenPlans={actions.openPlans} onOpenEnquiries={() => actions.openEnquiries('seller')} />
      ) : (
        <BuyHomeScreen
          top={<HomeTop onNotifications={actions.openNotifications} />}
          shortTop={<HomeTop onNotifications={actions.openNotifications} short />}
          filters={filters}
          setFilters={setFilters}
          onFilters={actions.openFilters}
          onOpen={actions.openListing}
          onPost={actions.postAnimal}
        />
      )}
    </View>
  );
}

/** Logo, messages, greeting and the Buy / Sell switch. The short one leaves out the greeting. */
function HomeTop({ onNotifications, short = false }: { onNotifications: () => void; short?: boolean }) {
  const { app, t } = useI18n();
  const { user } = useAuth();
  const { mode } = useViewMode();
  const unread = useQuery({
    queryKey: ['notifications'],
    queryFn: () => unwrap(api.GET('/me/notifications', { params: { query: {} } })),
    refetchInterval: REFRESH_MS,
    select: (page) => page.items.filter((n) => !n.read).length,
  });
  return (
    <View style={styles.top}>
      <View style={styles.row}>
        <Image source={logo} style={styles.logo} resizeMode="contain" accessibilityLabel={t.appName} />
        <RoundButton icon="bell" label={app.notifications.title} onPress={onNotifications} count={unread.data ?? 0} />
      </View>
      {!short && (
        <View>
          <Text style={text('title', 'semibold')} accessibilityRole="header" numberOfLines={2}>
            {mode === 'sell' ? app.sell.myListings : fill(app.home.hello, { name: user?.name ?? '' }).trim()}
          </Text>
          {mode === 'buy' && <Text style={[text('label'), styles.muted]}>{app.home.intro}</Text>}
        </View>
      )}
      <ViewSwitch />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  top: { gap: theme.space[1] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 112, height: 54 },
  muted: { color: theme.color.textMuted },
});
