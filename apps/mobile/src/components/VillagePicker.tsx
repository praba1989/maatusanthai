import { theme } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { DraftPlace } from '../drafts/types';
import { fill, useI18n } from '../i18n';
import { api, ApiFailure, unwrap, type Schemas } from '../lib/api';
import { placeText } from '../lib/place';
import { page, text } from '../styles';
import { ScreenHeader } from './ScreenHeader';
import { TextField } from './TextField';

type Match = Schemas['VillageMatch'];

/** Search a village by Tamil or English name, on its own page so the keyboard never covers the results. Choosing one fills in taluk, district and state. */
export function VillagePicker({ value, current, onChange, label }: { /** The saved place, shown until a new one is chosen. */ current?: string | null; value: DraftPlace | null; onChange: (place: DraftPlace) => void; label: string }) {
  const { app, t, language } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const shown = value?.label ?? current;
  const name = (p: { name_en: string; name_ta: string }) => (language === 'ta' ? p.name_ta : p.name_en);
  const results = useQuery({
    queryKey: ['village-search', term],
    queryFn: () => unwrap(api.GET('/locations/search', { params: { query: { q: term, limit: 50 } } })),
    enabled: term.length >= 2,
  });

  /** Two villages of one taluk can share a name. Then the government's village code tells them apart. */
  function villageName(match: Match) {
    const same = results.data?.filter((m) => m.taluk.id === match.taluk.id && name(m.village) === name(match.village)) ?? [];
    return same.length > 1 ? fill(app.location.withCode, { village: name(match.village), code: match.village.lgd_code }) : name(match.village);
  }

  function choose(match: Match) {
    onChange({
      stateId: match.state.id,
      districtId: match.district.id,
      talukId: match.taluk.id,
      villageId: match.village.id,
      label: placeText(villageName(match), name(match.taluk), name(match.district)),
    });
    close();
  }

  function close() {
    setOpen(false);
    setQuery('');
    setTerm('');
  }

  return (
    <View style={styles.wrap}>
      <Text style={text('label', 'semibold')}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: shown ?? '' }} onPress={() => setOpen(true)} style={styles.field} testID="village-open">
        <Text style={[text('body', shown ? 'semibold' : 'regular'), shown ? styles.chosen : styles.muted]}>{shown ?? app.location.searchVillage}</Text>
      </Pressable>
      <Modal visible={open} animationType="none" onRequestClose={close} supportedOrientations={['portrait', 'landscape']}>
        <View style={styles.sheet}>
          <ScreenHeader title={label} onBack={close} />
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <TextField label={app.location.searchVillage} value={query} onChangeText={setQuery} autoFocus testID="village-search" />
            {term.length >= 2 && results.isError && <Text style={[text('label'), styles.error]}>{results.error instanceof ApiFailure && results.error.code === 'offline' ? t.common.offline : t.common.error}</Text>}
            {term.length >= 2 && results.data?.length === 0 && <Text style={[text('label'), styles.muted]}>{app.location.noResults}</Text>}
            {term.length >= 2 &&
              results.data?.map((match) => (
                <Pressable key={match.village.id} accessibilityRole="button" onPress={() => choose(match)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <Text style={text('body', 'semibold')}>{villageName(match)}</Text>
                  <Text style={[text('label'), styles.muted]}>
                    {fill(app.location.inTaluk, { taluk: name(match.taluk), district: name(match.district) })}
                  </Text>
                </Pressable>
              ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1] },
  field: { minHeight: theme.touchTarget, justifyContent: 'center', borderWidth: 1, borderColor: theme.color.borderInput, borderRadius: theme.radius.tile, paddingHorizontal: theme.space[3], paddingVertical: theme.space[2], backgroundColor: theme.color.surface },
  sheet: { flex: 1, backgroundColor: theme.color.cream },
  body: { ...page, padding: theme.space[4], gap: theme.space[2] },
  chosen: { color: theme.color.primary },
  muted: { color: theme.color.textMuted },
  error: { color: theme.color.danger },
  pressed: { opacity: 0.8 },
  row: { minHeight: theme.touchTarget, justifyContent: 'center', paddingVertical: theme.space[2], borderBottomWidth: 1, borderBottomColor: theme.color.border },
});
