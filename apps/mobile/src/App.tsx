import { theme } from '@maatusanthai/shared';
import { createNavigationContainerRef, NavigationContainer, StackActions } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useCallback, useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from './auth';
import { BottomNav, type Tab } from './components/BottomNav';
import { Room } from './components/Room';
import { Loading } from './components/ScreenState';
import { DraftsProvider, useDrafts } from './drafts/DraftsProvider';
import { I18nProvider, useI18n } from './i18n';
import { MapsContext } from './lib/maps';
import { watchAppState } from './lib/refresh';
import type { Destination } from './lib/routing';
import { usePush } from './lib/usePush';
import { LanguageScreen } from './screens/auth/LanguageScreen';
import { LoginScreen } from './screens/auth/LoginScreen';
import { SetPinScreen } from './screens/auth/SetPinScreen';
import { DetailScreen } from './screens/buy/DetailScreen';
import { FavouritesScreen } from './screens/buy/FavouritesScreen';
import { FiltersProvider, useFilters } from './screens/buy/FiltersContext';
import { FiltersScreen } from './screens/buy/FiltersScreen';
import { NoContactsScreen } from './screens/buy/NoContactsScreen';
import { EnquiriesScreen } from './screens/common/EnquiriesScreen';
import { NotificationSettingsScreen } from './screens/common/NotificationSettingsScreen';
import { NotificationsScreen } from './screens/common/NotificationsScreen';
import { PlansScreen } from './screens/common/PlansScreen';
import { ProfileScreen } from './screens/common/ProfileScreen';
import { HomeScreen } from './screens/HomeScreen';
import { PreviewScreen } from './screens/PreviewScreen';
import { AddAnimalScreen } from './screens/sell/AddAnimalScreen';
import { SellersScreen } from './screens/sell/SellersScreen';
import { useViewMode, ViewModeProvider } from './viewMode';

export type RootStackParamList = {
  Home: undefined;
  Filters: undefined;
  Detail: { listingId: number };
  Favourites: undefined;
  NoContacts: undefined;
  AddAnimal: { localId: string };
  Enquiries: { role: 'buyer' | 'seller' };
  Notifications: undefined;
  NotificationSettings: undefined;
  Plans: undefined;
  Profile: undefined;
  Sellers: undefined;
  Preview: undefined;
};

type Props<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigation = createNavigationContainerRef<RootStackParamList>();
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } });

/** Starts a new post. Afterwards the seller sees it under "My animals". */
function usePost() {
  const { create } = useDrafts();
  const { setMode } = useViewMode();
  return () => {
    setMode('sell');
    navigation.navigate('AddAnimal', { localId: create().localId });
  };
}

/** These pages have the menu at the bottom, which leaves the room itself. */
const WITH_NAV: ReadonlySet<string> = new Set<keyof RootStackParamList>(['Home', 'Favourites', 'Enquiries', 'Profile']);

/** A main page with the menu below it. Home always stays underneath, so its list keeps its place. */
function WithNav({ tab, children }: { tab: Tab; children: ReactNode }) {
  const { mode } = useViewMode();
  const post = usePost();
  const { left, right } = useSafeAreaInsets();
  function open(next: Tab) {
    if (next === tab) return;
    if (next === 'home') return navigation.dispatch(StackActions.popToTop());
    const go = (name: string, params?: object) => navigation.dispatch(tab === 'home' ? StackActions.push(name, params) : StackActions.replace(name, params));
    if (next === 'enquiries') go('Enquiries', { role: mode === 'sell' ? 'seller' : 'buyer' });
    else go(next === 'saved' ? 'Favourites' : 'Profile');
  }
  return (
    <View style={[styles.page, { paddingLeft: left, paddingRight: right }]}>
      <View style={styles.page}>{children}</View>
      <BottomNav current={tab} onTab={open} onPost={post} />
    </View>
  );
}

function HomeRoute({ navigation: nav }: Props<'Home'>) {
  const postAnimal = usePost();
  return (
    <WithNav tab="home">
      <HomeScreen
        actions={{
          openListing: (listingId) => nav.navigate('Detail', { listingId }),
          openFilters: () => nav.navigate('Filters'),
          openDraft: (localId) => nav.navigate('AddAnimal', { localId }),
          openPlans: () => nav.navigate('Plans'),
          openEnquiries: (role) => nav.navigate('Enquiries', { role }),
          openNotifications: () => nav.navigate('Notifications'),
          postAnimal,
        }}
      />
    </WithNav>
  );
}

function FiltersRoute({ navigation: nav }: Props<'Filters'>) {
  const { filters, setFilters } = useFilters();
  return (
    <FiltersScreen
      value={filters}
      onBack={nav.goBack}
      onApply={(next) => {
        setFilters(next);
        nav.goBack();
      }}
    />
  );
}

function SignedIn() {
  const { user } = useAuth();
  const { mode, setMode } = useViewMode();
  const { app } = useI18n();
  const go = useCallback(
    (to: Destination) => {
      setMode(to.view);
      if (!navigation.isReady()) return;
      if (to.screen === 'detail') navigation.navigate('Detail', { listingId: to.listingId });
      else if (to.screen === 'enquiries') navigation.navigate('Enquiries', { role: to.view === 'sell' ? 'seller' : 'buyer' });
      else navigation.dispatch(StackActions.popToTop());
    },
    [setMode],
  );
  usePush(true, go);

  return (
    <NavigationContainer ref={navigation}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }} screenLayout={({ route, children }) => (WITH_NAV.has(route.name) ? children : <Room>{children}</Room>)}>
        <Stack.Screen name="Home" component={HomeRoute} />
        <Stack.Screen name="Filters" component={FiltersRoute} />
        <Stack.Screen name="Detail">
          {({ navigation: nav, route }) => (
            <DetailScreen listingId={route.params.listingId} onBack={nav.goBack} onNoContacts={() => nav.navigate('NoContacts')} onOpenEnquiries={() => nav.navigate('Enquiries', { role: 'buyer' })} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Favourites">{({ navigation: nav }) => <WithNav tab="saved"><FavouritesScreen onBack={nav.goBack} onOpen={(listingId) => nav.navigate('Detail', { listingId })} /></WithNav>}</Stack.Screen>
        <Stack.Screen name="NoContacts">{({ navigation: nav }) => <NoContactsScreen onBack={nav.goBack} onPlans={() => nav.navigate('Plans')} />}</Stack.Screen>
        <Stack.Screen name="AddAnimal">
          {({ navigation: nav, route }) => <AddAnimalScreen localId={route.params.localId} onBack={nav.goBack} onDone={() => nav.popToTop()} onProfile={() => nav.navigate('Profile')} />}
        </Stack.Screen>
        <Stack.Screen name="Enquiries">
          {({ navigation: nav, route }) => <WithNav tab="enquiries"><EnquiriesScreen initialRole={route.params.role} onBack={nav.goBack} onOpenListing={(listingId) => nav.navigate('Detail', { listingId })} /></WithNav>}
        </Stack.Screen>
        <Stack.Screen name="Notifications">{({ navigation: nav }) => <NotificationsScreen onBack={nav.goBack} onGo={go} onSettings={() => nav.navigate('NotificationSettings')} />}</Stack.Screen>
        <Stack.Screen name="NotificationSettings">{({ navigation: nav }) => <NotificationSettingsScreen onBack={nav.goBack} />}</Stack.Screen>
        <Stack.Screen name="Plans">{({ navigation: nav }) => <PlansScreen onBack={nav.goBack} />}</Stack.Screen>
        <Stack.Screen name="Profile">
          {({ navigation: nav }) => (
            <WithNav tab="me">
              <ProfileScreen
                onBack={nav.goBack}
                onPlans={() => nav.navigate('Plans')}
                links={[
                  {
                    label: app.sell.myListings,
                    icon: 'list',
                    onPress: () => {
                      setMode('sell');
                      nav.popToTop();
                    },
                  },
                  ...(user?.account_type === 'broker' ? [{ label: app.broker.title, icon: 'user' as const, onPress: () => nav.navigate('Sellers') }] : []),
                  { label: app.buy.favourites, icon: 'heart', onPress: () => nav.navigate('Favourites') },
                  { label: app.enquiries.title, icon: 'chat', onPress: () => nav.navigate('Enquiries', { role: mode === 'sell' ? 'seller' : 'buyer' }) },
                  { label: app.notifications.title, icon: 'bell', onPress: () => nav.navigate('Notifications') },
                  { label: app.notifications.settings, icon: 'settings', onPress: () => nav.navigate('NotificationSettings') },
                ]}
              />
            </WithNav>
          )}
        </Stack.Screen>
        <Stack.Screen name="Sellers">{({ navigation: nav }) => <SellersScreen onBack={nav.goBack} />}</Stack.Screen>
        <Stack.Screen name="Preview">{({ navigation: nav }) => <PreviewScreen onBack={nav.goBack} />}</Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** Language first, then login, then a PIN, then the user's details, then the app. */
export function Gate() {
  const { ready: languageReady, chosen } = useI18n();
  const { ready, user } = useAuth();
  if (!languageReady) return <Loading />;
  if (!chosen) return <LanguageScreen />;
  if (!ready) return <Loading />;
  if (!user) return <LoginScreen />;
  // Exactly false: details saved by an older version of the app do not say.
  if (user.has_pin === false) return <SetPinScreen />;
  if (!user.profile_complete) return <Room><ProfileScreen setup /></Room>;
  return <SignedIn />;
}

/** hasMap comes from MainActivity.kt; iOS does not send it, because Apple's map needs no key. */
export default function App({ hasMap = true }: { hasMap?: boolean }) {
  useEffect(watchAppState, []);
  return (
    <MapsContext.Provider value={hasMap}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <I18nProvider>
            <AuthProvider>
              <ViewModeProvider>
                <DraftsProvider>
                  <FiltersProvider>
                    <Gate />
                  </FiltersProvider>
                </DraftsProvider>
              </ViewModeProvider>
            </AuthProvider>
          </I18nProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </MapsContext.Provider>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: theme.color.cream } });
