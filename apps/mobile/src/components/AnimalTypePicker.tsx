import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import type { Schemas } from '../lib/api';
import { text } from '../styles';
import { AnimalIcon } from './AnimalIcon';

type AnimalType = Schemas['AnimalTypeOut'];

export function AnimalTypePicker({ types, value, onChange }: { types: AnimalType[]; value: number | null; onChange: (id: number) => void }) {
  const { language } = useI18n();
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {types.map((type) => {
        const selected = type.id === value;
        return (
          <Pressable
            key={type.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(type.id)}
            style={[styles.tile, selected && styles.selected]}
          >
            <AnimalIcon code={type.code} color={selected ? theme.color.primary : theme.color.text} />
            <Text style={[text('body', 'semibold'), selected && styles.selectedText]}>{language === 'ta' ? type.name_ta : type.name_en}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  tile: {
    width: '47%',
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    borderWidth: 1,
    borderColor: theme.color.border,
    borderRadius: theme.radius.card,
    backgroundColor: theme.color.surface,
    padding: theme.space[2],
  },
  selected: { borderColor: theme.color.primary, borderWidth: 2, backgroundColor: theme.color.primaryTint },
  selectedText: { color: theme.color.primary },
});
