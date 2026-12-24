import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { useViewMode } from '../viewMode';

/** வாங்க / Buy (green) and விற்க / Sell (turmeric), in words as well as colour. */
export function ViewSwitch() {
  const { mode, setMode } = useViewMode();
  const { t } = useI18n();
  const options = [
    { key: 'buy' as const, label: `${t.view.buyBoth}` },
    { key: 'sell' as const, label: `${t.view.sellBoth}` },
  ];
  return (
    <View style={styles.wrap} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.key === mode;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => setMode(option.key)}
            style={[styles.option, selected && styles[option.key]]}
          >
            <Text style={[text('label', 'semibold'), selected && option.key === 'buy' && styles.onBuy]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 480, flexDirection: 'row', backgroundColor: theme.color.surface, borderRadius: theme.radius.chip, padding: theme.space[0] },
  option: { minHeight: theme.touchTarget, paddingHorizontal: theme.space[2], borderRadius: theme.radius.chip, flex: 1, alignItems: 'center', justifyContent: 'center' },
  buy: { backgroundColor: theme.color.primary },
  sell: { backgroundColor: theme.color.accent },
  onBuy: { color: theme.color.onPrimary },
});
