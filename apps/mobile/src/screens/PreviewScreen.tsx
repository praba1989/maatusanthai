import { theme } from '@maatusanthai/shared';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AnimalIcon } from '../components/AnimalIcon';
import { Button } from '../components/Button';
import { ChipGroup } from '../components/ChipGroup';
import { PriceTag } from '../components/PriceTag';
import { ScreenHeader } from '../components/ScreenHeader';
import { Empty } from '../components/ScreenState';
import { StatusChip } from '../components/StatusChip';
import { StepHeader } from '../components/StepHeader';
import { TextField } from '../components/TextField';
import { ViewSwitch } from '../components/ViewSwitch';
import { useI18n } from '../i18n';
import { text } from '../styles';

const STATUSES = ['draft', 'pending', 'live', 'awaiting_plan', 'on_hold', 'sold', 'removed', 'closed'] as const;
const ANIMALS = ['cow', 'buffalo', 'bull', 'calf', 'goat', 'sheep'];

/** Every shared component in the current language, to check sizes and Tamil text on a small phone. */
export function PreviewScreen({ onBack }: { onBack: () => void }) {
  const { app, t, language, setLanguage } = useI18n();
  const [value, setValue] = useState('');
  return (
    <View style={styles.screen}>
      <ScreenHeader title={app.preview.title} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <ChipGroup options={[{ value: 'ta' as const, label: t.language.ta }, { value: 'en' as const, label: t.language.en }]} value={language} onChange={setLanguage} />
        <ViewSwitch />
        <Button label={app.sell.addAnimal} onPress={() => undefined} />
        <Button label={app.detail.whatsapp} variant="secondary" onPress={() => undefined} />
        <Button label={app.sell.markSold} variant="danger" onPress={() => undefined} />
        <Button label={app.save} onPress={() => undefined} loading />
        <Button label={app.save} onPress={() => undefined} disabled />
        <View style={styles.wrap}>
          {STATUSES.map((s) => (
            <StatusChip key={s} status={s} />
          ))}
        </View>
        <PriceTag paise={8500000} />
        <View style={styles.wrap}>
          {ANIMALS.map((code) => (
            <AnimalIcon key={code} code={code} size={56} />
          ))}
        </View>
        <StepHeader step={2} title={app.add.stepTitles.details} />
        <TextField label={app.add.price} hint={app.add.priceNegotiable} value={value} onChangeText={setValue} keyboardType="number-pad" />
        <TextField label={app.profile.alternatePhone} error={app.profile.alternateSame} value="" onChangeText={() => undefined} />
        <Text style={text('body')}>{app.location.pinHint}</Text>
        <Empty message={app.buy.empty} action={app.buy.filters} onAction={() => undefined} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { padding: theme.space[4], gap: theme.space[3] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
});
