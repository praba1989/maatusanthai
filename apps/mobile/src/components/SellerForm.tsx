import { theme } from '@maatusanthai/shared';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import type { DraftPlace } from '../drafts/types';
import { useI18n } from '../i18n';
import { api, ApiFailure, patch, unwrap, type Schemas } from '../lib/api';
import { text } from '../styles';
import { Button } from './Button';
import { TextField } from './TextField';
import { VillagePicker } from './VillagePicker';

export type Seller = Schemas['BrokerSellerOut'];
export const SELLERS_KEY = ['my-sellers'];
const NO_CHANGES: Schemas['BrokerSellerPatchIn'] = { name: null, phone: null, village_id: null };

/** Why the server refused, in the broker's words. */
export function useBrokerError(): (failure: unknown) => string {
  const { app, t } = useI18n();
  return (failure) => {
    if (!(failure instanceof ApiFailure)) return t.common.error;
    if (failure.code === 'offline') return t.common.offline;
    return (app.broker.errors as Record<string, string>)[failure.code] ?? t.common.error;
  };
}

/** Name, number and village of a person the broker sells for. */
export function SellerForm({ seller, onSaved }: { seller?: Seller; onSaved: (seller: Seller) => void }) {
  const { app } = useI18n();
  const client = useQueryClient();
  const errorText = useBrokerError();
  const [name, setName] = useState(seller?.name ?? '');
  const [phone, setPhone] = useState(seller?.phone.slice(-10) ?? '');
  const [place, setPlace] = useState<DraftPlace | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = name.trim() !== '' && phone.length === 10 && (seller !== undefined || (place !== null && consent));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const saved = seller
        ? await unwrap(api.PATCH('/me/sellers/{seller_id}', { params: { path: { seller_id: seller.id } }, body: patch(NO_CHANGES, { name: name.trim(), phone, ...(place ? { village_id: place.villageId } : {}) }) }))
        : await unwrap(api.POST('/me/sellers', { body: { name: name.trim(), phone, village_id: place?.villageId ?? 0, consent } }));
      void client.invalidateQueries({ queryKey: SELLERS_KEY });
      onSaved(saved);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      <TextField label={app.broker.name} value={name} onChangeText={setName} maxLength={80} testID="seller-name" />
      <TextField label={app.broker.phone} hint={app.broker.phoneHint} value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(-10))} keyboardType="phone-pad" maxLength={14} testID="seller-phone" />
      <VillagePicker label={app.broker.village} value={place} current={seller?.place ?? null} onChange={setPlace} />
      {!seller && (
        <View style={styles.consent}>
          <Switch value={consent} onValueChange={setConsent} accessibilityLabel={app.broker.consent} testID="seller-consent" trackColor={{ true: theme.color.primary, false: theme.color.border }} />
          <Text style={[text('body'), styles.flex]}>{app.broker.consent}</Text>
        </View>
      )}
      {error && (
        <Text style={[text('body'), styles.error]} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <Button label={app.save} onPress={() => void save()} loading={busy} disabled={!ready} testID="save-seller" />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: theme.space[3] },
  consent: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], minHeight: theme.touchTarget },
  flex: { flex: 1 },
  error: { color: theme.color.danger },
});
