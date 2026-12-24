import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useI18n } from '../../i18n';
import { api, unwrap } from '../../lib/api';
import { page, text } from '../../styles';

/** Shown when a buyer has used all contacts. Offers plans only when payments are on. */
export function NoContactsScreen({ onBack, onPlans }: { onBack: () => void; onPlans: () => void }) {
  const { app } = useI18n();
  const plans = useQuery({ queryKey: ['products'], queryFn: () => unwrap(api.GET('/products', { params: { query: {} } })) });
  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.detail.noContactsTitle} onBack={onBack} />
      <View style={styles.body}>
        <Text style={text('heading', 'semibold')}>{app.detail.noContactsTitle}</Text>
        <Text style={text('body')}>{app.detail.noContactsBody}</Text>
        {plans.data?.payments_on && <Button label={app.plans.title} onPress={onPlans} />}
        <Button label={app.back} variant="secondary" onPress={onBack} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
});
