import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useCallback, useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from './auth';
import { Loading } from './components/ScreenState';
import { DraftsProvider } from './drafts/DraftsProvider';
import { I18nProvider, useI18n } from './i18n';
import { watchAppState } from './lib/refresh';
import type { Destination } from './lib/routing';
import { usePush } from './lib/usePush';
import { LanguageScreen } from './screens/auth/LanguageScreen';
import { LoginScreen } from './screens/auth/LoginScreen';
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
  Preview: undefined;
};

type Props<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigation = createNavigationContainerRef<RootStackParamList>();
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } });

function HomeRoute({ navigation: nav }: Props<'Home'>) {
  return (
    <HomeScreen
      actions={{
        openListing: (listingId) => nav.navigate('Detail', { listingId }),
        openFilters: () => nav.navigate('Filters'),
        openFavourites: () => nav.navigate('Favourites'),
        openDraft: (localId) => nav.navigate('AddAnimal', { localId }),
        openPlans: () => nav.navigate('Plans'),
        openEnquiries: (role) => nav.navigate('Enquiries', { role }),
        openNotifications: () => nav.navigate('Notifications'),
        openProfile: () => nav.navigate('Profile'),
      }}
    />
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
  const { mode, setMode } = useViewMode();
  const { app } = useI18n();
  const go = useCallback(
    (to: Destination) => {
      setMode(to.view);
      if (!navigation.isReady()) return;
      if (to.screen === 'detail') navigation.navigate('Detail', { listingId: to.listingId });
      else if (to.screen === 'enquiries') navigation.navigate('Enquiries', { role: to.view === 'sell' ? 'seller' : 'buyer' });
      else navigation.navigate('Home');
    },
    [setMode],
  );
  usePush(true, go);

  return (
    <NavigationContainer ref={navigation}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
        <Stack.Screen name="Home" component={HomeRoute} />
        <Stack.Screen name="Filters" component={FiltersRoute} />
        <Stack.Screen name="Detail">
          {({ navigation: nav, route }) => (
            <DetailScreen listingId={route.params.listingId} onBack={nav.goBack} onNoContacts={() => nav.navigate('NoContacts')} onOpenEnquiries={() => nav.navigate('Enquiries', { role: 'buyer' })} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Favourites">{({ navigation: nav }) => <FavouritesScreen onBack={nav.goBack} onOpen={(listingId) => nav.navigate('Detail', { listingId })} />}</Stack.Screen>
        <Stack.Screen name="NoContacts">{({ navigation: nav }) => <NoContactsScreen onBack={nav.goBack} onPlans={() => nav.navigate('Plans')} />}</Stack.Screen>
        <Stack.Screen name="AddAnimal">
          {({ navigation: nav, route }) => <AddAnimalScreen localId={route.params.localId} onBack={nav.goBack} onDone={() => nav.navigate('Home')} onProfile={() => nav.navigate('Profile')} />}
        </Stack.Screen>
        <Stack.Screen name="Enquiries">
          {({ navigation: nav, route }) => <EnquiriesScreen initialRole={route.params.role} onBack={nav.goBack} onOpenListing={(listingId) => nav.navigate('Detail', { listingId })} />}
        </Stack.Screen>
        <Stack.Screen name="Notifications">{({ navigation: nav }) => <NotificationsScreen onBack={nav.goBack} onGo={go} onSettings={() => nav.navigate('NotificationSettings')} />}</Stack.Screen>
        <Stack.Screen name="NotificationSettings">{({ navigation: nav }) => <NotificationSettingsScreen onBack={nav.goBack} />}</Stack.Screen>
        <Stack.Screen name="Plans">{({ navigation: nav }) => <PlansScreen onBack={nav.goBack} />}</Stack.Screen>
        <Stack.Screen name="Profile">
          {({ navigation: nav }) => (
            <ProfileScreen
              onBack={nav.goBack}
              onPlans={() => nav.navigate('Plans')}
              links={[
                {
                  label: app.sell.myListings,
                  onPress: () => {
                    setMode('sell');
                    nav.navigate('Home');
                  },
                },
                { label: app.buy.favourites, onPress: () => nav.navigate('Favourites') },
                { label: app.enquiries.title, onPress: () => nav.navigate('Enquiries', { role: mode === 'sell' ? 'seller' : 'buyer' }) },
                { label: app.notifications.title, onPress: () => nav.navigate('Notifications') },
                { label: app.notifications.settings, onPress: () => nav.navigate('NotificationSettings') },
              ]}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="Preview">{({ navigation: nav }) => <PreviewScreen onBack={nav.goBack} />}</Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** Language first, then login, then the user's details, then the app. */
export function Gate() {
  const { ready: languageReady, chosen } = useI18n();
  const { ready, user } = useAuth();
  if (!languageReady) return <Loading />;
  if (!chosen) return <LanguageScreen />;
  if (!ready) return <Loading />;
  if (!user) return <LoginScreen />;
  if (!user.profile_complete) return <ProfileScreen setup />;
  return <SignedIn />;
}

export default function App() {
  useEffect(watchAppState, []);
  return (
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
  );
}
