import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { text } from '../styles';
import { Icon, type IconName } from './Icon';

interface Props {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  filled?: boolean;
  selected?: boolean;
  disabled?: boolean;
  /** A small number on the edge, such as unread messages. */
  count?: number;
  outline?: boolean;
}

/** A round white button with a sign. The label is read aloud by a screen reader. */
export function RoundButton({ icon, label, onPress, color, filled, selected, disabled, count = 0, outline }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? `${label} ${count}` : label}
      accessibilityState={{ ...(selected === undefined ? {} : { selected }), disabled: disabled ?? false }}
      disabled={disabled ?? false}
      onPress={onPress}
      style={({ pressed }) => [styles.round, outline && styles.outline, pressed && styles.pressed]}
    >
      <Icon name={icon} color={color ?? theme.color.text} filled={filled ?? false} />
      {count > 0 && (
        <View style={styles.badge}>
          <Text style={[text('tab', 'semibold'), styles.badgeText]} maxFontSizeMultiplier={1.2}>
            {count > 9 ? '9+' : count}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: { width: theme.touchTarget, height: theme.touchTarget, borderRadius: theme.radius.chip, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: 1, borderColor: theme.color.primary },
  pressed: { opacity: 0.7 },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: theme.color.onAccent },
});
