import { theme } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Empty, ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { SELLERS_KEY, SellerForm, useBrokerError, type Seller } from '../../components/SellerForm';
import { fill, useI18n } from '../../i18n';
import { api, unwrap } from '../../lib/api';
import { usePull } from '../../lib/usePull';
import { page, text } from '../../styles';

/** A broker's private list of the people they sell for. */
export function SellersScreen({ onBack }: { onBack: () => void }) {
  const { app } = useI18n();
  const client = useQueryClient();
  const errorText = useBrokerError();
  const [form, setForm] = useState<Seller | 'new' | null>(null);
  const [removing, setRemoving] = useState<Seller | null>(null);
  const sellers = useQuery({ queryKey: SELLERS_KEY, queryFn: () => unwrap(api.GET('/me/sellers')) });
  const pull = usePull(sellers.refetch);
  const remove = useMutation({
    mutationFn: (id: number) => unwrap(api.DELETE('/me/sellers/{seller_id}', { params: { path: { seller_id: id } } })),
    onSettled: () => void client.invalidateQueries({ queryKey: SELLERS_KEY }),
  });

  if (form !== null) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title={form === 'new' ? app.broker.add : app.broker.editTitle} onBack={() => setForm(null)} />
        <OfflineBanner />
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <SellerForm {...(form === 'new' ? {} : { seller: form })} onSaved={() => setForm(null)} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.broker.title} onBack={onBack} />
      <OfflineBanner />
      {sellers.isPending ? (
        <Loading />
      ) : sellers.isError ? (
        <ErrorState error={sellers.error} onRetry={() => void sellers.refetch()} />
      ) : sellers.data.length === 0 ? (
        <Empty message={app.broker.empty} action={app.broker.add} onAction={() => setForm('new')} />
      ) : (
        <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl {...pull} />}>
          <Button label={app.broker.add} onPress={() => setForm('new')} testID="add-seller" />
          {remove.isError && (
            <Text style={[text('body'), styles.error]} accessibilityRole="alert">
              {errorText(remove.error)}
            </Text>
          )}
          {sellers.data.map((seller) => (
            <View key={seller.id} style={styles.card}>
              <Text style={text('heading', 'semibold')}>{seller.name}</Text>
              <Text style={text('body')}>{seller.phone}</Text>
              <Text style={[text('label'), styles.muted]}>{seller.place}</Text>
              <Text style={[text('label'), styles.muted]}>{fill(app.broker.openPosts, { count: seller.open_posts })}</Text>
              <View style={styles.actions}>
                <Button label={app.broker.remove} variant="danger" onPress={() => setRemoving(seller)} style={styles.action} />
                <Button label={app.sell.edit} variant="secondary" onPress={() => setForm(seller)} style={styles.action} />
              </View>
            </View>
          ))}
        </ScrollView>
      )}
      <ConfirmDialog
        visible={removing !== null}
        message={fill(app.broker.removeConfirm, { name: removing?.name ?? '' })}
        onYes={() => {
          if (removing) remove.mutate(removing.id);
          setRemoving(null);
        }}
        onNo={() => setRemoving(null)}
        danger
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[4], gap: theme.space[2] },
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[1] },
  actions: { flexDirection: 'row', gap: theme.space[1] },
  action: { flex: 1, alignSelf: 'auto' },
  muted: { color: theme.color.textMuted },
  error: { color: theme.color.danger },
});
