import { languages, theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth';
import { Button } from '../../components/Button';
import { ChipGroup } from '../../components/ChipGroup';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ScreenHeader } from '../../components/ScreenHeader';
import { OfflineBanner } from '../../components/ScreenState';
import { TextField } from '../../components/TextField';
import { VillagePicker } from '../../components/VillagePicker';
import type { DraftPlace } from '../../drafts/types';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, patch, unwrap, type Schemas } from '../../lib/api';
import { text } from '../../styles';

const NO_CHANGES: Schemas['MePatchIn'] = { account_type: null, alternate_phone: null, language: null, location: null, name: null };

/** First-time setup (setup = true) and later edits of the user's details. */
export function ProfileScreen({ setup = false, onBack }: { setup?: boolean; onBack?: () => void }) {
  const { app, t, language, setLanguage } = useI18n();
  const { user, setUser, signOut } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [accountType, setAccountType] = useState<'farmer' | 'trader' | null>(user?.account_type === 'trader' ? 'trader' : user?.account_type === 'farmer' ? 'farmer' : null);
  const [place, setPlace] = useState<DraftPlace | null>(null);
  const [alternate, setAlternate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const credits = useQuery({ queryKey: ['products'], queryFn: () => unwrap(api.GET('/products', { params: { query: {} } })), enabled: !setup });

  const currentPlace = user?.village ? (language === 'ta' ? user.village.name_ta : user.village.name_en) : null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const changes: Partial<Schemas['MePatchIn']> = { language };
      if (name.trim() && name.trim() !== user?.name) changes.name = name.trim();
      if (accountType) changes.account_type = accountType;
      if (place) changes.location = { state_id: place.stateId, district_id: place.districtId, taluk_id: place.talukId, village_id: place.villageId };
      if (alternate) changes.alternate_phone = alternate;
      setUser(await unwrap(api.PATCH('/me', { body: patch(NO_CHANGES, changes) })));
      setAlternate('');
      onBack?.();
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === 'alternate_phone_same') setError(app.profile.alternateSame);
      else if (failure instanceof ApiFailure && failure.code === 'invalid_alternate_phone') setError(app.login.errors.invalid_phone);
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
        {!setup && credits.data && (
          <Text style={text('body', 'semibold')}>
            {credits.data.payments_on ? fill(app.profile.credits, { posts: credits.data.posts_left, contacts: credits.data.contacts_left }) : app.profile.unlimited}
          </Text>
        )}
        <TextField label={app.profile.name} value={name} onChangeText={setName} maxLength={80} testID="name" />
        <Text style={text('label', 'semibold')}>{app.profile.accountType}</Text>
        <ChipGroup options={[{ value: 'farmer' as const, label: app.profile.farmer }, { value: 'trader' as const, label: app.profile.trader }]} value={accountType} onChange={setAccountType} />
        {currentPlace && !place && <Text style={text('body')}>{currentPlace}</Text>}
        <VillagePicker label={app.profile.village} value={place} onChange={setPlace} />
        <TextField
          label={app.profile.alternatePhone}
          hint={user?.alternate_phone_last4 ? `****${user.alternate_phone_last4}` : app.profile.alternateHint}
          value={alternate}
          onChangeText={(v) => setAlternate(v.replace(/\D/g, '').slice(-10))}
          keyboardType="phone-pad"
          maxLength={14}
        />
        <Text style={text('label', 'semibold')}>{app.profile.language}</Text>
        <ChipGroup options={languages.map((l) => ({ value: l, label: t.language[l] }))} value={language} onChange={setLanguage} />
        {error && (
          <Text style={[text('body'), styles.error]} accessibilityRole="alert">
            {error}
          </Text>
        )}
        <Button label={setup ? app.continue : app.save} onPress={() => void save()} loading={busy} disabled={!canSave} testID="save-profile" />
        {!setup && (
          <>
            <Button label={app.profile.logout} variant="secondary" onPress={() => void signOut()} />
            <Button label={app.profile.deleteAccount} variant="danger" onPress={() => setConfirmDelete(true)} />
          </>
        )}
      </ScrollView>
      <ConfirmDialog visible={confirmDelete} message={app.profile.deleteConfirm} onYes={() => void deleteAccount()} onNo={() => setConfirmDelete(false)} danger />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { padding: theme.space[4], gap: theme.space[3] },
  error: { color: theme.color.danger },
});
