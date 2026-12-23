import { theme } from '@maatusanthai/shared';
import React, { type ReactNode } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { useViewMode } from '../viewMode';

/** Buy: neem green header with white text. Sell: turmeric header with dark text. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const { mode } = useViewMode();
  const { app } = useI18n();
  const insets = useSafeAreaInsets();
  const sell = mode === 'sell';
  const fg = sell ? theme.color.onAccent : theme.color.onPrimary;
  return (
    <View style={[styles.bar, { paddingTop: insets.top + theme.space[2], backgroundColor: sell ? theme.color.accent : theme.color.primary }]}>
      <StatusBar barStyle={sell ? 'dark-content' : 'light-content'} />
      {onBack && (
        <Pressable accessibilityRole="button" accessibilityLabel={app.back} onPress={onBack} style={styles.back}>
          <Text style={[text('title', 'semibold'), { color: fg }]}>‹</Text>
        </Pressable>
      )}
      <Text style={[text('heading', 'semibold'), styles.title, { color: fg }]} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], paddingHorizontal: theme.space[3], paddingBottom: theme.space[2] },
  back: { minWidth: theme.touchTarget, minHeight: theme.touchTarget, justifyContent: 'center' },
  title: { flex: 1 },
});
