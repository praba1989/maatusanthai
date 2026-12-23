import NetInfo from '@react-native-community/netinfo';
import { theme } from '@maatusanthai/shared';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { ApiFailure } from '../lib/api';
import { text } from '../styles';
import { Button } from './Button';

export function Loading() {
  const { t } = useI18n();
  return (
    <View style={styles.center} accessibilityLabel={t.common.loading}>
      <ActivityIndicator size="large" color={theme.color.primary} />
    </View>
  );
}

/** One line saying what to do next, and a button. */
export function Empty({ message, action, onAction }: { message: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.center}>
      <Text style={[text('body'), styles.message]}>{message}</Text>
      {action && onAction && <Button label={action} onPress={onAction} />}
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  const offline = error instanceof ApiFailure && error.code === 'offline';
  return (
    <View style={styles.center} accessibilityRole="alert">
      <Text style={[text('body'), styles.message]}>{offline ? t.common.offline : t.common.error}</Text>
      <Button label={t.common.retry} onPress={onRetry} variant="secondary" />
    </View>
  );
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => NetInfo.addEventListener((state) => setOnline(state.isConnected !== false)), []);
  return online;
}

export function OfflineBanner({ message }: { message?: string }) {
  const { t } = useI18n();
  const online = useOnline();
  if (online) return null;
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={[text('label', 'semibold'), styles.bannerText]}>{message ?? t.common.offline}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: theme.space[4], gap: theme.space[3] },
  message: { textAlign: 'center' },
  banner: { backgroundColor: theme.color.text, paddingHorizontal: theme.space[3], paddingVertical: theme.space[2] },
  bannerText: { color: theme.color.surface },
});
