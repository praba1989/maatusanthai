import { languages, theme, type Language } from '@maatusanthai/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon, type IconName } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { OfflineBanner } from '../../components/ScreenState';
import { TextField } from '../../components/TextField';
import { VillagePicker } from '../../components/VillagePicker';
import type { DraftPlace } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, NO_ME_CHANGES, patch, unwrap, type Schemas } from '../../lib/api';
import { placeText } from '../../lib/place';
import { page, text } from '../../styles';

export interface ProfileLink {
  label: string;
  icon: IconName;
  onPress: () => void;
}

const ACCOUNT_TYPES = ['farmer', 'trader', 'broker'] as const;
type AccountType = (typeof ACCOUNT_TYPES)[number];

/** First-time setup (setup = true) and later edits of the user's details. */
export function ProfileScreen({ setup = false, onBack, onPlans, links = [] }: { setup?: boolean; onBack?: () => void; onPlans?: () => void; links?: ProfileLink[] }) {
  const { app, t, language, setLanguage } = useI18n();
  const { user, setUser, signOut } = useAuth();
  const client = useQueryClient();
  const [name, setName] = useState(user?.name ?? '');
  const [accountType, setAccountType] = useState<AccountType | null>(ACCOUNT_TYPES.find((type) => type === user?.account_type) ?? null);
  const [place, setPlace] = useState<DraftPlace | null>(null);
  const [alternate, setAlternate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const credits = useQuery({ queryKey: ['products'], queryFn: () => unwrap(api.GET('/products', { params: { query: {} } })), enabled: !setup });

  const typeName: Record<AccountType, string> = { farmer: app.profile.farmer, trader: app.profile.trader, broker: app.broker.label };
  const savedType = ACCOUNT_TYPES.find((type) => type === user?.account_type) ?? 'farmer';
  const currentPlace = user?.village ? placeText(...[user.village, user.taluk, user.district].map((p) => (language === 'ta' ? p?.name_ta : p?.name_en))) : null;

  /** The words change at once. The server is told too, because it writes messages and place names in this language. */
  async function changeLanguage(next: Language) {
    setLanguage(next);
    if (setup) return;
    try {
      setUser(await unwrap(api.PATCH('/me', { body: patch(NO_ME_CHANGES, { language: next }) })));
      void client.invalidateQueries();
    } catch {
      /* offline: sent with the next save */
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const changes: Partial<Schemas['MePatchIn']> = { language };
      if (name.trim() && name.trim() !== user?.name) changes.name = name.trim();
      if (accountType) changes.account_type = accountType;
      if (place) changes.location = { state_id: place.stateId, district_id: place.districtId, taluk_id: place.talukId, village_id: place.villageId };
      if (alternate) changes.alternate_phone = alternate;
      setUser(await unwrap(api.PATCH('/me', { body: patch(NO_ME_CHANGES, changes) })));
      setAlternate('');
      onBack?.();
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === 'alternate_phone_same') setError(app.profile.alternateSame);
      else if (failure instanceof ApiFailure && failure.code === 'invalid_alternate_phone') setError(app.login.errors.invalid_phone);
      else if (failure instanceof ApiFailure && failure.code === 'broker_has_posts') setError(app.broker.errors.broker_has_posts);
      else setError(failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : t.common.error);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    setConfirmDelete(false);
    try {
      await unwrap(api.DELETE('/me'));
      await signOut();
    } catch {
      setError(t.common.error);
    }
  }

  const canSave = setup ? name.trim().length > 0 && accountType !== null && (place !== null || user?.village) : true;

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.profile.title} {...(onBack ? { onBack } : {})} />
      <OfflineBanner />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!setup && user && (
          <>
            <View style={styles.card}>
              <View style={styles.person}>
                <Avatar name={user.name} accent />
                <View style={styles.flex}>
                  <Text style={[text('heading', 'semibold'), styles.white]}>{user.name}</Text>
                  <Text style={[text('label'), styles.white]}>{fill(app.profile.loginNumber, { last4: user.phone_last4 })}</Text>
                  <Text style={[text('label'), styles.white]}>{[typeName[savedType], currentPlace].filter(Boolean).join(' · ')}</Text>
                </View>
              </View>
              {credits.data && (
                <Text style={[text('body', 'semibold'), styles.white]}>
                  {credits.data.payments_on ? fill(credits.data.posts_paid ? app.profile.credits : app.profile.contactCredits, { posts: credits.data.posts_left, contacts: credits.data.contacts_left }) : app.profile.unlimited}
                </Text>
              )}
              {credits.data?.payments_on && onPlans && <Button label={app.sell.buyPlan} onPress={onPlans} />}
            </View>
            <View style={styles.links}>
              {links.map((link) => (
                <Pressable key={link.label} accessibilityRole="button" onPress={link.onPress} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
                  <Icon name={link.icon} color={theme.color.primary} />
                  <Text style={[text('body', 'semibold'), styles.flex]}>{link.label}</Text>
                  <Icon name="next" size={20} color={theme.color.textMuted} />
                </Pressable>
              ))}
            </View>
            <Text style={text('heading', 'semibold')}>{app.profile.edit}</Text>
          </>
        )}
        <TextField label={app.profile.name} value={name} onChangeText={setName} maxLength={80} testID="name" />
        <Text style={text('label', 'semibold')}>{app.profile.accountType}</Text>
        <ChipGroup options={ACCOUNT_TYPES.map((value) => ({ value, label: typeName[value] }))} value={accountType} onChange={setAccountType} />
        <VillagePicker label={app.profile.village} value={place} current={currentPlace} onChange={setPlace} />
        <TextField
          label={app.profile.alternatePhone}
          hint={user?.alternate_phone_last4 ? `****${user.alternate_phone_last4}` : app.profile.alternateHint}
          value={alternate}
          onChangeText={(v) => setAlternate(v.replace(/\D/g, '').slice(-10))}
          keyboardType="phone-pad"
          maxLength={14}
        />
        <Text style={text('label', 'semibold')}>{app.profile.language}</Text>
        <ChipGroup options={languages.map((l) => ({ value: l, label: t.language[l] }))} value={language} onChange={(next) => void changeLanguage(next)} />
        {error && (
          <Text style={[text('body'), styles.error]} accessibilityRole="alert">
            {error}
          </Text>
        )}
        <Button label={setup ? app.continue : app.save} onPress={() => void save()} loading={busy} disabled={!canSave} testID="save-profile" />
        <Button label={app.profile.logout} variant="secondary" onPress={() => setConfirmLogout(true)} />
        {!setup && <Button label={app.profile.deleteAccount} variant="danger" onPress={() => setConfirmDelete(true)} />}
      </ScrollView>
      <ConfirmDialog visible={confirmLogout} message={app.profile.logoutConfirm} onYes={() => void signOut()} onNo={() => setConfirmLogout(false)} />
      <ConfirmDialog visible={confirmDelete} message={app.profile.deleteConfirm} onYes={() => void deleteAccount()} onNo={() => setConfirmDelete(false)} danger />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  card: { backgroundColor: theme.color.primary, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[2] },
  person: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  flex: { flex: 1 },
  white: { color: theme.color.onPrimary },
  links: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, paddingHorizontal: theme.space[3], paddingVertical: theme.space[0] },
  link: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], minHeight: 52 },
  pressed: { opacity: 0.8 },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
  error: { color: theme.color.danger },
});
