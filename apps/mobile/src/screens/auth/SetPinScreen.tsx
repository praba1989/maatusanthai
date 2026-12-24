import { theme } from '@maatusanthai/shared';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../auth';
import { Button } from '../../components/Button';
import { Logo } from '../../components/Logo';
import { OfflineBanner } from '../../components/ScreenState';
import { TextField } from '../../components/TextField';
import { useI18n } from '../../i18n';
import { api, ApiFailure, unwrap } from '../../lib/api';
import { page, text } from '../../styles';

const digits = (value: string) => value.replace(/\D/g, '').slice(0, 4);

/** After a login with a code: choose the PIN for every later login. */
export function SetPinScreen() {
  const { app, t } = useI18n();
  const { setUser, signOut } = useAuth();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (pin !== again) {
      setError(app.login.errors.pin_different);
      setAgain('');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setUser(await unwrap(api.POST('/me/pin', { body: { pin } })));
    } catch (failure) {
      const code = failure instanceof ApiFailure ? failure.code : '';
      if (code === 'pin_already_set') {
        // The first answer was lost on the way: the PIN is saved, so load the details again.
        try {
          setUser(await unwrap(api.GET('/me')));
          return;
        } catch {
          /* shown below */
        }
      }
      if (code === 'pin_too_easy') {
        setPin('');
        setAgain('');
        setError(app.login.errors.pin_too_easy);
      } else setError(code === 'offline' ? t.common.offline : t.common.error);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <OfflineBanner />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Logo small />
          <View style={styles.card}>
            <Text style={text('title', 'semibold')}>{app.login.newPinTitle}</Text>
            <Text style={text('body')}>{app.login.newPinHint}</Text>
            <TextField label={app.login.pin} value={pin} onChangeText={(v) => setPin(digits(v))} keyboardType="number-pad" maxLength={4} testID="new-pin" autoFocus secure />
            <TextField label={app.login.pinAgain} error={error} value={again} onChangeText={(v) => setAgain(digits(v))} keyboardType="number-pad" maxLength={4} testID="new-pin-again" secure />
            <Button label={app.login.savePin} onPress={() => void save()} loading={busy} disabled={pin.length !== 4 || again.length !== 4} testID="save-pin" />
            <Button label={app.profile.logout} variant="secondary" onPress={() => void signOut()} disabled={busy} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  flex: { flex: 1 },
  body: { ...page, padding: theme.space[3], paddingTop: theme.space[1], gap: theme.space[2] },
  card: { backgroundColor: theme.color.surface, borderRadius: theme.radius.panel, padding: theme.space[3], gap: theme.space[3] },
});
