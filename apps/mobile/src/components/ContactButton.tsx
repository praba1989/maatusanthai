import { theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fill, useI18n } from '../i18n';
import { text } from '../styles';
import { Button } from './Button';

/** Shows what a contact costs before the tap, such as "Uses 1 contact, 4 left". */
export function ContactButton({ cost, left, onPress, loading }: { cost: number; left: number | null; onPress: () => void; loading?: boolean }) {
  const { app } = useI18n();
  const note = cost === 0 ? app.detail.contactFree : fill(app.detail.contactCost, { left: left ?? 0 });
  return (
    <View style={styles.wrap}>
      <Button label={app.detail.showNumber} onPress={onPress} loading={loading ?? false} />
      <Text style={[text('label'), styles.note]}>{note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1], alignSelf: 'stretch' },
  note: { color: theme.color.textMuted, textAlign: 'center' },
});
