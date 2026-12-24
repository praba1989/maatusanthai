import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { text } from '../styles';

const TONE: Record<string, keyof typeof theme.status> = {
  live: 'live',
  pending: 'pending',
  awaiting_plan: 'pending',
  on_hold: 'onHold',
  closed: 'onHold',
  sold: 'sold',
  draft: 'onHold', // simply not finished; a rejected post is shown with its own label, in red
  removed: 'rejected',
};

/** Coloured background with a word: never colour alone. */
export function StatusChip({ status, label }: { status: string; label?: string }) {
  const { app } = useI18n();
  const tone = theme.status[status === 'draft' && label ? 'rejected' : (TONE[status] ?? 'onHold')];
  const word = label ?? (app.status as Record<string, string>)[status] ?? status;
  return (
    <View style={[styles.chip, { backgroundColor: tone.bg }]} accessibilityRole="text">
      <Text style={[text('label', 'semibold'), { color: tone.text }]}>{word}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderRadius: theme.radius.chip, paddingHorizontal: theme.space[2], paddingVertical: 2 },
});
