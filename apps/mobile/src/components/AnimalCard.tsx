import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { fill, useI18n } from '../i18n';
import type { Schemas } from '../lib/api';
import { useFavourite } from '../lib/favourite';
import { useMasterData } from '../lib/masterData';
import { text } from '../styles';
import { AnimalIcon } from './AnimalIcon';
import { PriceTag } from './PriceTag';
import { StatusChip } from './StatusChip';

type Card = Schemas['CardOut'];

export function ageText(app: ReturnType<typeof useI18n>['app'], months: number | null): string | null {
  if (months === null) return null;
  if (months < 24) return fill(app.buy.ageMonthsShort, { months });
  return fill(app.buy.ageShort, { years: Math.floor(months / 12) });
}

/** Large 4:3 photo with a heart to save it, price on a turmeric tag, then at most two lines of details. */
export function AnimalCard({ card, onPress }: { card: Card; onPress: () => void }) {
  const { app } = useI18n();
  const favourite = useFavourite(card.id);
  const saved = favourite.isPending ? favourite.variables : card.is_favourite;
  const master = useMasterData();
  const type = master.typeById(card.animal_type_id);
  const breed = master.breedName(card.breed_id) ?? master.typeName(card.animal_type_id);
  const facts = [breed, ageText(app, card.age_months), card.milk_litres_per_day ? fill(app.buy.milkShort, { litres: card.milk_litres_per_day }) : null]
    .filter(Boolean)
    .join(' · ');
  const place = [card.village, card.distance_km !== null ? fill(app.buy.distance, { km: card.distance_km }) : null].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${breed} ${place}`} onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
      {card.photo ? (
        <Image source={{ uri: card.photo.medium }} style={styles.photo} resizeMode="cover" />
      ) : (
        <View style={[styles.photo, styles.noPhoto]}>
          <AnimalIcon code={type?.code ?? 'cow'} size={96} color={theme.color.textMuted} />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.row}>
          <PriceTag paise={card.price_paise} />
          {card.is_own && <StatusChip status="live" label={app.buy.yourAnimal} />}
        </View>
        <Text style={text('body', 'semibold')} numberOfLines={1}>
          {facts}
        </Text>
        <Text style={[text('label'), styles.muted]} numberOfLines={1}>
          {place}
        </Text>
      </View>
    </Pressable>
    {!card.is_own && (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: saved }}
        accessibilityLabel={`${saved ? app.detail.saved : app.detail.save} ${breed}`}
        onPress={() => favourite.mutate(!saved)}
        disabled={favourite.isPending}
        style={({ pressed }) => [styles.heart, pressed && styles.pressed]}
      >
        <Text style={[text('title'), { color: saved ? theme.color.danger : theme.color.text }]}>{saved ? '♥' : '♡'}</Text>
      </Pressable>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.card, borderWidth: 1, borderColor: theme.color.border, overflow: 'hidden' },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: theme.color.primaryTint },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  heart: { position: 'absolute', top: theme.space[1], right: theme.space[1], width: theme.touchTarget, height: theme.touchTarget, borderRadius: theme.radius.chip, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' },
  body: { padding: theme.space[3], gap: theme.space[1] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  muted: { color: theme.color.textMuted },
});
