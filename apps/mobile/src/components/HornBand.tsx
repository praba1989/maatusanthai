import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';

/** The painted horn band. Only on the splash, login and plan cards (PLAN.md section 9). */
export function HornBand() {
  return (
    <View style={styles.band} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <StatusBar barStyle="dark-content" />
      <View style={[styles.part, { backgroundColor: theme.color.primary }]} />
      <View style={[styles.part, { backgroundColor: theme.color.accent }]} />
      <View style={[styles.part, { backgroundColor: theme.color.danger }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: 'row', height: 4 },
  part: { flex: 1 },
});
