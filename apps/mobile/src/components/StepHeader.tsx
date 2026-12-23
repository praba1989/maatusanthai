import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fill, useI18n } from '../i18n';
import { text } from '../styles';

export function StepHeader({ step, title }: { step: number; title: string }) {
  const { app } = useI18n();
  return (
    <View style={styles.wrap}>
      <Text style={[text('label'), styles.muted]}>{fill(app.add.step, { step })}</Text>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 5, now: step }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <View key={n} style={[styles.segment, n <= step && styles.done]} />
        ))}
      </View>
      <Text style={text('title', 'semibold')}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1], marginBottom: theme.space[3] },
  muted: { color: theme.color.textMuted },
  track: { flexDirection: 'row', gap: theme.space[1] },
  segment: { flex: 1, height: 6, borderRadius: 3, backgroundColor: theme.color.border },
  done: { backgroundColor: theme.color.primary },
});
