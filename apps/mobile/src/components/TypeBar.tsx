import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import { useMasterData } from '../lib/masterData';
import { text } from '../styles';
import { animalPhotos } from './animalPhotos';
import { Icon } from './Icon';

/** One line to choose what to see: filters first, then the animal types with a small photo. */
export function TypeBar({ value, onChange, onFilters, activeFilters }: { value: number | null; onChange: (id: number | null) => void; onFilters: () => void; activeFilters: number }) {
  const { app } = useI18n();
  const master = useMasterData();
  const chip = (key: string, label: string, selected: boolean, onPress: () => void, sign: React.ReactNode, testID?: string) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} testID={testID} style={({ pressed }) => [styles.chip, !sign && styles.noSign, selected && styles.selected, pressed && styles.pressed]}>
      {sign}
      <Text style={text('label', 'semibold')}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.bar}>
      {chip('filters', activeFilters > 0 ? `${app.buy.filters} (${activeFilters})` : app.buy.filters, activeFilters > 0, onFilters, <Icon name="filter" size={20} />, 'filters')}
      {chip('all', app.buy.allTypes, value === null, () => onChange(null), null)}
      {master.types.map((type) => {
        const photo = animalPhotos[type.code];
        return chip(type.code, master.typeName(type.id), type.id === value, () => onChange(type.id), photo ? <Image source={photo} style={styles.photo} accessibilityIgnoresInvertColors /> : null);
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginHorizontal: -theme.space[3] },
  bar: { paddingHorizontal: theme.space[3], gap: theme.space[1], alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1], minHeight: theme.touchTarget, minWidth: theme.touchTarget, borderRadius: theme.radius.chip, backgroundColor: theme.color.surface, paddingLeft: theme.space[2], paddingRight: theme.space[3] },
  noSign: { paddingLeft: theme.space[3] },
  selected: { backgroundColor: theme.color.accent },
  pressed: { opacity: 0.8 },
  photo: { width: 38, height: 38, borderRadius: 19, marginLeft: -theme.space[1] },
});
