import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from './Button';

export function ChipGroup<T extends string | number>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | null; onChange: (value: T) => void }) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {options.map((option) => (
        <Button key={String(option.value)} variant="chip" label={option.label} selected={option.value === value} onPress={() => onChange(option.value)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] } });
