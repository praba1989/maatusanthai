import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import type { Schemas } from '../lib/api';
import { text } from '../styles';
import { AnimalIcon } from './AnimalIcon';
import { animalPhotos } from './animalPhotos';

type AnimalType = Schemas['AnimalTypeOut'];

export function AnimalTypePicker({ types, value, onChange }: { types: AnimalType[]; value: number | null; onChange: (id: number) => void }) {
  const { language } = useI18n();
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {types.map((type) => {
        const selected = type.id === value;
        const photo = animalPhotos[type.code];
        return (
          <Pressable
            key={type.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(type.id)}
            style={[styles.tile, selected && styles.selected]}
          >
            {photo ? <Image source={photo} style={styles.photo} accessibilityIgnoresInvertColors /> : <AnimalIcon code={type.code} color={selected ? theme.color.primary : theme.color.text} />}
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
    minHeight: 136,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    borderWidth: 2,
    borderColor: theme.color.surface,
    borderRadius: theme.radius.panel,
    backgroundColor: theme.color.surface,
    padding: theme.space[2],
  },
  photo: { width: 84, height: 84, borderRadius: 42 },
  selected: { borderColor: theme.color.primary, backgroundColor: theme.color.primaryTint },
  selectedText: { color: theme.color.primary },
});
