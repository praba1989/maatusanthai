import { formatRupees, theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { text } from '../styles';

/** Price on a turmeric tag, always with dark text. */
export function PriceTag({ paise, small = false }: { paise: number | null; small?: boolean }) {
  if (paise === null) return null;
  return (
    <View style={styles.tag}>
      <Text style={[text(small ? 'heading' : 'price', 'semibold'), styles.text]} numberOfLines={1} adjustsFontSizeToFit>
        {formatRupees(paise)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: theme.color.accent, borderRadius: 10, paddingHorizontal: theme.space[2] },
  text: { color: theme.color.onAccent },
});
