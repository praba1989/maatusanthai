import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { fill, useI18n } from '../i18n';
import type { Schemas } from '../lib/api';
import { placeText } from '../lib/place';
import { useFavourite } from '../lib/favourite';
import { useMasterData } from '../lib/masterData';
import { text } from '../styles';
import { AnimalIcon } from './AnimalIcon';
import { Icon } from './Icon';
import { PriceTag } from './PriceTag';
import { StatusChip } from './StatusChip';

type Card = Schemas['CardOut'];

export function ageText(app: ReturnType<typeof useI18n>['app'], months: number | null): string | null {
  if (months === null) return null;
  if (months < 24) return fill(app.buy.ageMonthsShort, { months });
  return fill(app.buy.ageShort, { years: Math.floor(months / 12) });
}

/** A white card: photo with a heart to save it, breed, at most two lines of details, and the price on a turmeric tag. */
export function AnimalCard({ card, onPress }: { card: Card; onPress: () => void }) {
  const { app } = useI18n();
  const favourite = useFavourite(card.id);
  const saved = favourite.isPending ? favourite.variables : card.is_favourite;
  const master = useMasterData();
  const type = master.typeById(card.animal_type_id);
  const breed = master.breedName(card.breed_id) ?? master.typeName(card.animal_type_id);
  const facts = [ageText(app, card.age_months), card.milk_litres_per_day ? fill(app.buy.milkShort, { litres: card.milk_litres_per_day }) : null]
    .filter(Boolean)
    .join(' · ');
  const place = [placeText(card.village, card.taluk), card.distance_km !== null ? fill(app.buy.distance, { km: card.distance_km }) : null].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${breed} ${place}`} onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
      <View>
        {card.photo ? (
          <Image source={{ uri: card.photo.medium }} style={styles.photo} resizeMode="cover" />
        ) : (
          <View style={[styles.photo, styles.noPhoto]}>
            <AnimalIcon code={type?.code ?? 'cow'} size={72} color={theme.color.textMuted} />
          </View>
        )}
        {(card.is_own || card.by_broker) && (
          <View style={styles.own}>
            <StatusChip status={card.is_own ? 'live' : 'sold'} label={card.is_own ? app.buy.yourAnimal : app.broker.label} />
          </View>
        )}
      </View>
      <View style={styles.body}>
        <Text style={text('body', 'semibold')} numberOfLines={1}>
          {breed}
        </Text>
        <Text style={[text('label'), styles.muted]} numberOfLines={1}>
          {facts}
        </Text>
        <View style={styles.place}>
          <Icon name="pin" size={14} color={theme.color.textMuted} />
          <Text style={[text('label'), styles.muted, styles.flex]} numberOfLines={card.village ? 2 : 1}>
            {place}
          </Text>
        </View>
        <PriceTag paise={card.price_paise} small />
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
        <View style={styles.heartRound}>
          <Icon name="heart" size={20} color={saved ? theme.color.danger : theme.color.text} filled={saved ?? false} />
        </View>
      </Pressable>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[1], paddingBottom: theme.space[2] },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: theme.radius.tile, backgroundColor: theme.color.primaryTint },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  heart: { position: 'absolute', top: theme.space[1], right: theme.space[1], width: theme.touchTarget, height: theme.touchTarget, alignItems: 'center', justifyContent: 'center' },
  heartRound: { width: 36, height: 36, borderRadius: 18, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' },
  own: { position: 'absolute', bottom: theme.space[1], left: theme.space[1] },
  body: { paddingHorizontal: theme.space[0], paddingTop: theme.space[1], gap: 2 },
  place: { flexDirection: 'row', alignItems: 'center', gap: theme.space[0], marginBottom: theme.space[0] },
  flex: { flex: 1 },
  muted: { color: theme.color.textMuted },
});
