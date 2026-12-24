import { theme } from '@maatusanthai/shared';
import React, { type ReactNode } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { RoundButton } from './RoundButton';

/** A round back button, the title in the middle, and room for one more round button. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const { app } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + theme.space[1] }]}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.side}>{onBack && <RoundButton icon="back" label={app.back} onPress={onBack} />}</View>
      <Text style={[text('heading', 'semibold'), styles.title]} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.side}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1], paddingHorizontal: theme.space[3], paddingBottom: theme.space[1], backgroundColor: theme.color.cream },
  side: { width: theme.touchTarget, minHeight: theme.touchTarget },
  title: { flex: 1, textAlign: 'center' },
});
