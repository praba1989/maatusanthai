import { theme } from '@maatusanthai/shared';
import React, { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { fill, useI18n } from '../i18n';
import { canListen, heardFor, listen } from '../lib/listen';
import { text } from '../styles';
import { RoundButton } from './RoundButton';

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
  /** Off for codes that nobody should say aloud. Secret fields never have the microphone. */
  voice?: boolean;
}

export function TextField({ label, value, onChangeText, hint, error, keyboardType, maxLength, multiline, placeholder, testID, autoFocus, secure, voice = true }: Props) {
  const { app, language } = useI18n();
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  async function speak() {
    setVoiceNote(null);
    try {
      const guesses = await listen(language, label);
      if (guesses.length === 0) return; // closed without speaking
      const heard = heardFor({ value, keyboardType, multiline, maxLength }, guesses);
      if (heard === null) setVoiceNote(app.voice.unclear);
      else onChangeText(heard);
    } catch {
      setVoiceNote(app.voice.unavailable);
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={text('label', 'semibold')}>{label}</Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={(next) => {
            setVoiceNote(null);
            onChangeText(next);
          }}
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
        {voice && !secure && canListen() && <RoundButton icon="mic" label={fill(app.voice.speak, { field: label })} onPress={() => void speak()} color={theme.color.primary} outline />}
      </View>
      {voiceNote && (
        <Text style={[text('label'), styles.error]} accessibilityRole="alert">
          {voiceNote}
        </Text>
      )}
      {error ? <Text style={[text('label'), styles.error]}>{error}</Text> : hint ? <Text style={[text('label'), styles.hint]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.space[1] },
  input: { flex: 1, minHeight: theme.touchTarget, borderWidth: 1, borderColor: theme.color.borderInput, borderRadius: theme.radius.tile, paddingHorizontal: theme.space[3], backgroundColor: theme.color.surface },
  // iOS draws single-line text too low when a line height is set.
  singleLine: Platform.OS === 'ios' ? { lineHeight: undefined } : {},
  multiline: { minHeight: 96, textAlignVertical: 'top', paddingTop: theme.space[2] },
  inputError: { borderColor: theme.color.danger },
  error: { color: theme.color.danger },
  hint: { color: theme.color.textMuted },
});
