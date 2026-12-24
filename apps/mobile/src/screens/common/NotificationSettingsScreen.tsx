import { theme } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { ScreenHeader } from '../../components/ScreenHeader';
import { ErrorState, Loading } from '../../components/ScreenState';
import { useI18n } from '../../i18n';
import { api, patch, unwrap, type Schemas } from '../../lib/api';
import { useMasterData } from '../../lib/masterData';
import { page, text } from '../../styles';

type Settings = Schemas['notifications.api.SettingsIn'];
const NO_CHANGES: Settings = { animal_type_codes: null, enquiries: null, new_animals: null };

export function NotificationSettingsScreen({ onBack }: { onBack: () => void }) {
  const { app, t } = useI18n();
  const master = useMasterData();
  const client = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const settings = useQuery({ queryKey: ['notification-settings'], queryFn: () => unwrap(api.GET('/me/notification-settings')) });
  const save = useMutation({
    mutationFn: (changes: Partial<Settings>) => unwrap(api.PATCH('/me/notification-settings', { body: patch(NO_CHANGES, changes) })),
    onSuccess: (data) => {
      client.setQueryData(['notification-settings'], data);
      setNotice(app.notifications.saved);
    },
    onError: () => setNotice(t.common.error),
  });

  if (!settings.data) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title={app.notifications.settings} onBack={onBack} />
        {settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} /> : <Loading />}
      </View>
    );
  }
  const s = settings.data;

  function toggleType(code: string) {
    const codes = s.animal_type_codes.includes(code) ? s.animal_type_codes.filter((c) => c !== code) : [...s.animal_type_codes, code];
    save.mutate({ animal_type_codes: codes });
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.notifications.settings} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <Row label={app.notifications.newAnimals} value={s.new_animals} onChange={(on) => save.mutate({ new_animals: on })} />
        <Row label={app.notifications.enquiries} value={s.enquiries} onChange={(on) => save.mutate({ enquiries: on })} />
        {s.new_animals && (
          <>
            <Text style={text('heading', 'semibold')}>{app.notifications.types}</Text>
            <View style={styles.chips}>
              {master.types.map((type) => (
                <Button key={type.code} variant="chip" label={master.typeName(type.id)} selected={s.animal_type_codes.includes(type.code)} onPress={() => toggleType(type.code)} />
              ))}
            </View>
          </>
        )}
        {notice && <Text style={[text('label'), styles.muted]}>{notice}</Text>}
      </ScrollView>
    </View>
  );
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Text style={[text('body'), styles.flex]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: theme.color.primary, false: theme.color.border }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { ...page, padding: theme.space[4], gap: theme.space[3] },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: theme.touchTarget, gap: theme.space[2] },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  muted: { color: theme.color.textMuted },
});
