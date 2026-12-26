import { formatRupees, theme } from '@maatusanthai/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { getStore } from '../../adapters/billing';
import { Button } from '../../components/Button';
import { MessageBar } from '../../components/MessageBar';
import { ScreenHeader } from '../../components/ScreenHeader';
import { ErrorState, Loading, OfflineBanner } from '../../components/ScreenState';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, unwrap, type Schemas } from '../../lib/api';
import { finishPurchases } from '../../lib/unfinishedPurchases';
import { page, text } from '../../styles';

type Product = Schemas['ProductOut'];

export function PlansScreen({ onBack }: { onBack: () => void }) {
  const { app, t, language } = useI18n();
  const client = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const plans = useQuery({ queryKey: ['products'], queryFn: () => unwrap(api.GET('/products', { params: { query: {} } })) });

  // Google's own price is the one that is charged, so the button shows that one.
  const ids = plans.data?.payments_on ? plans.data.products.filter((p) => !p.is_free).map((p) => p.play_product_id) : [];
  const prices = useQuery({ queryKey: ['store-prices', ids], queryFn: () => getStore().prices(ids), enabled: ids.length > 0 });

  async function buy(product: Product) {
    setBusy(product.id);
    setMessage(null);
    let bought = false;
    try {
      const store = getStore();
      const known = prices.data ?? (await store.prices(ids));
      if (!known?.has(product.play_product_id)) return setMessage(app.plans.notAvailable);
      const order = await unwrap(api.POST('/orders', { body: { product_id: product.id } }));
      const result = await store.buy({ playProductId: order.play_product_id, obfuscatedAccountId: order.obfuscated_account_id, obfuscatedProfileId: order.obfuscated_profile_id });
      if (result.kind === 'cancelled') return setMessage(app.plans.cancelled);
      if (result.kind === 'unavailable') return setMessage(app.plans.notAvailable);
      bought = true;
      if (result.kind === 'owned') return setMessage((await finishPurchases()) > 0 ? app.plans.added : app.plans.pending);
      const verified = await unwrap(api.POST('/orders/{order_id}/verify', { params: { path: { order_id: order.id } }, body: { purchase_token: result.purchaseToken } }));
      setMessage(verified.status === 'paid' ? app.plans.added : verified.status === 'pending' ? app.plans.pending : app.plans.failed);
    } catch (failure) {
      // After the store took the money, never say that nothing was charged: Google also tells the server.
      if (bought) setMessage(app.plans.pending);
      else if (failure instanceof ApiFailure && failure.code === 'payments_not_ready') setMessage(app.plans.notAvailable);
      else setMessage(failure instanceof ApiFailure && failure.code === 'offline' ? t.common.offline : app.plans.failed);
    } finally {
      setBusy(null);
      void client.invalidateQueries({ queryKey: ['products'] });
    }
  }

  if (!plans.data) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title={app.plans.title} onBack={onBack} />
        {plans.isError ? <ErrorState error={plans.error} onRetry={() => void plans.refetch()} /> : <Loading />}
      </View>
    );
  }
  const data = plans.data;
  const paid = data.products.filter((p) => !p.is_free);
  const groups = [
    { title: app.plans.sellerPlans, audience: 'seller', unit: app.plans.posts },
    { title: app.plans.buyerPlans, audience: 'buyer', unit: app.plans.contacts },
  ].filter((group) => paid.some((p) => p.audience === group.audience)); // no seller plans while posting is free

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.plans.title} onBack={onBack} />
      <OfflineBanner />
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[text('heading', 'semibold'), styles.balance]}>{fill(data.payments_on && !data.posts_paid ? app.plans.contactBalance : app.plans.balance, { posts: data.posts_left, contacts: data.contacts_left })}</Text>
        {!data.payments_on ? (
          <Text style={text('body')}>{app.plans.freeNow}</Text>
        ) : (
          groups.map((group) => (
            <View key={group.audience} style={styles.group}>
              <Text style={text('heading', 'semibold')}>{group.title}</Text>
              {paid
                .filter((p) => p.audience === group.audience)
                .map((product) => (
                  <View key={product.id} style={[styles.card, product.popular && styles.popular]}>
                    {product.popular && <Text style={[text('label', 'semibold'), styles.badge]}>{app.plans.popular}</Text>}
                    <Text style={text('body', 'semibold')}>{language === 'ta' ? product.name_ta : product.name_en}</Text>
                    <Text style={[text('title', 'semibold'), styles.green]}>{fill(group.unit, { count: product.quantity })}</Text>
                    <Button label={fill(app.plans.buy, { price: (prices.data?.get(product.play_product_id) ?? formatRupees(product.price_paise)).replace('₹', '').replace(/\.00$/, '') })} onPress={() => void buy(product)} loading={busy === product.id} disabled={busy !== null} />
                  </View>
                ))}
            </View>
          ))
        )}
      </ScrollView>
      <MessageBar message={message} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[4], gap: theme.space[4] },
  balance: { color: theme.color.onPrimary, backgroundColor: theme.color.primary, borderRadius: theme.radius.panel, overflow: 'hidden', padding: theme.space[3] },
  green: { color: theme.color.primary },
  group: { gap: theme.space[2] },
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[2] },
  popular: { borderColor: theme.color.accent, borderWidth: 2 },
  badge: { color: theme.color.onAccent, backgroundColor: theme.color.accent, alignSelf: 'flex-start', paddingHorizontal: theme.space[2], borderRadius: theme.radius.chip },
});
