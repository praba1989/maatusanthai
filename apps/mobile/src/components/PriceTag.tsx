import { formatRupees, theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { text } from '../styles';

/** Price on a turmeric tag, always with dark text. */
export function PriceTag({ paise }: { paise: number | null }) {
  if (paise === null) return null;
  return (
    <View style={styles.tag}>
      <Text style={[text('price', 'semibold'), styles.text]}>{formatRupees(paise)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', backgroundColor: theme.color.accent, borderRadius: theme.radius.field, paddingHorizontal: theme.space[2] },
  text: { color: theme.color.onAccent },
});
