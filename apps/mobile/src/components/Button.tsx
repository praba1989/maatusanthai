import { theme } from '@maatusanthai/shared';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { text } from '../styles';

interface Props {
  label: string;
  onPress: () => void;
  /** main: turmeric, full width, one per screen. strong: green, for the main action of a card. secondary: outline. danger: red outline. chip: small choice. */
  variant?: 'main' | 'strong' | 'secondary' | 'danger' | 'chip';
  /** A short second line, such as what it costs. */
  note?: string;
  selected?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** What a screen reader says, when the label is only a sign. */
  accessibilityLabel?: string;
}

export function Button({ label, onPress, variant = 'main', note, selected = false, disabled = false, loading = false, style, testID, accessibilityLabel }: Props) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.base, styles[variant], variant === 'chip' && selected && styles.chipSelected, inactive && styles.inactive, pressed && styles.pressed, style]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'strong' ? theme.color.onPrimary : theme.color.primary} />
      ) : (
        <>
          <Text style={[text(variant === 'chip' ? 'label' : 'body', 'semibold'), labelStyle[variant], variant === 'chip' && selected && styles.chipTextSelected]}>
            {label}
          </Text>
          {note && <Text style={[text('label'), labelStyle[variant]]}>{note}</Text>}
        </>
      )}
    </Pressable>
  );
}

const labelStyle = StyleSheet.create({
  main: { color: theme.color.onAccent, textAlign: 'center' },
  strong: { color: theme.color.onPrimary, textAlign: 'center' },
  secondary: { color: theme.color.primary, textAlign: 'center' },
  danger: { color: theme.color.danger, textAlign: 'center' },
  chip: { color: theme.color.text, textAlign: 'center' },
});

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: theme.space[3] },
  main: { minHeight: 54, borderRadius: 27, backgroundColor: theme.color.accent, alignSelf: 'stretch', paddingVertical: theme.space[0] },
  strong: { minHeight: theme.touchTarget, borderRadius: 24, backgroundColor: theme.color.primary },
  secondary: { minHeight: theme.touchTarget, borderRadius: 24, borderWidth: 1, borderColor: theme.color.primary, backgroundColor: theme.color.surface },
  danger: { minHeight: theme.touchTarget, borderRadius: 24, borderWidth: 1, borderColor: theme.color.danger, backgroundColor: theme.color.surface },
  chip: { minHeight: theme.touchTarget, minWidth: theme.touchTarget, borderRadius: theme.radius.chip, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface },
  chipSelected: { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
  chipTextSelected: { color: theme.color.onAccent },
  inactive: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
});
