import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Platform, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { text } from '../styles';

interface Props {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  hint?: string;
  error?: string | null;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  multiline?: boolean;
  placeholder?: string;
  testID?: string;
  autoFocus?: boolean;
  secure?: boolean;
}

export function TextField({ label, value, onChangeText, hint, error, keyboardType, maxLength, multiline, placeholder, testID, autoFocus, secure }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={text('label', 'semibold')}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType ?? 'default'}
        maxLength={maxLength}
        multiline={multiline ?? false}
        autoCorrect={multiline ?? false}
        placeholder={placeholder}
        placeholderTextColor={theme.color.textMuted}
        testID={testID}
        autoFocus={autoFocus ?? false}
        secureTextEntry={secure ?? false}
        style={[text('body'), styles.input, multiline ? styles.multiline : styles.singleLine, error ? styles.inputError : null]}
      />
      {error ? <Text style={[text('label'), styles.error]}>{error}</Text> : hint ? <Text style={[text('label'), styles.hint]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1] },
  input: { minHeight: theme.touchTarget, borderWidth: 1, borderColor: theme.color.borderInput, borderRadius: theme.radius.tile, paddingHorizontal: theme.space[3], backgroundColor: theme.color.surface },
  // iOS draws single-line text too low when a line height is set.
  singleLine: Platform.OS === 'ios' ? { lineHeight: undefined } : {},
  multiline: { minHeight: 96, textAlignVertical: 'top', paddingTop: theme.space[2] },
  inputError: { borderColor: theme.color.danger },
  error: { color: theme.color.danger },
  hint: { color: theme.color.textMuted },
});
