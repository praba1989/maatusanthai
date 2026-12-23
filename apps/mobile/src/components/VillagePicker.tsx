import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { DraftPlace } from '../drafts/types';
import { fill, useI18n } from '../i18n';
import { api, unwrap, type Schemas } from '../lib/api';
import { text } from '../styles';
import { TextField } from './TextField';

type Match = Schemas['VillageMatch'];

/** Search a village by Tamil or English name. Choosing one fills in taluk, district and state. */
export function VillagePicker({ value, onChange, label }: { value: DraftPlace | null; onChange: (place: DraftPlace) => void; label: string }) {
  const { app, language } = useI18n();
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const name = (p: { name_en: string; name_ta: string }) => (language === 'ta' ? p.name_ta : p.name_en);
  const results = useQuery({
    queryKey: ['village-search', term],
    queryFn: () => unwrap(api.GET('/locations/search', { params: { query: { q: term } } })),
    enabled: term.length >= 2,
  });

  function choose(match: Match) {
    onChange({
      stateId: match.state.id,
      districtId: match.district.id,
      talukId: match.taluk.id,
      villageId: match.village.id,
      label: fill(app.location.chosen, { village: name(match.village), taluk: name(match.taluk), district: name(match.district) }),
    });
    setQuery('');
    setTerm('');
  }

  return (
    <View style={styles.wrap}>
      <TextField label={label} value={query} onChangeText={setQuery} placeholder={app.location.searchVillage} testID="village-search" />
      {value && !term && <Text style={[text('body', 'semibold'), styles.chosen]}>{value.label}</Text>}
      {term.length >= 2 && results.data?.length === 0 && <Text style={[text('label'), styles.muted]}>{app.location.noResults}</Text>}
      {term.length >= 2 &&
        results.data?.map((match) => (
          <Pressable key={match.village.id} accessibilityRole="button" onPress={() => choose(match)} style={styles.row}>
            <Text style={text('body', 'semibold')}>{name(match.village)}</Text>
            <Text style={[text('label'), styles.muted]}>
              {name(match.taluk)}, {name(match.district)}
            </Text>
          </Pressable>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[2] },
  chosen: { color: theme.color.primary },
  muted: { color: theme.color.textMuted },
  row: { minHeight: theme.touchTarget, justifyContent: 'center', paddingVertical: theme.space[2], borderBottomWidth: 1, borderBottomColor: theme.color.border },
});
