import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { text } from '../styles';

/** The first letter of a name in a circle. A Tamil letter keeps its vowel sign. */
export function Avatar({ name, accent = false }: { name: string; accent?: boolean }) {
  const letter = /^\P{M}\p{M}*/u.exec(name.trim())?.[0] ?? '?';
  return (
    <View style={[styles.circle, accent && styles.accent]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[text('heading', 'semibold'), { color: accent ? theme.color.onAccent : theme.color.primary }]} maxFontSizeMultiplier={1.2}>
        {letter}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { width: 48, height: 48, borderRadius: 24, backgroundColor: theme.color.primaryTint, alignItems: 'center', justifyContent: 'center' },
  accent: { backgroundColor: theme.color.accent },
});
