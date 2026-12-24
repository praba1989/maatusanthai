import { theme } from '@maatusanthai/shared';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../auth';
import { Button } from '../../components/Button';
import { Logo } from '../../components/Logo';
import { OfflineBanner } from '../../components/ScreenState';
import { TextField } from '../../components/TextField';
import { fill, useI18n } from '../../i18n';
import { api, ApiFailure, NO_ME_CHANGES, patch, unwrap } from '../../lib/api';
import { page, text } from '../../styles';

const RESEND_SECONDS = 60;

export function isValidMobile(value: string): boolean {
  return /^[6-9]\d{9}$/.test(value);
}

function waitSeconds(failure: ApiFailure): number {
  const details = failure.details;
  return typeof details === 'object' && details !== null && 'retry_after_seconds' in details && typeof details.retry_after_seconds === 'number' ? details.retry_after_seconds : Infinity;
}

/** Phone number, then the 6-digit code. */
export function LoginScreen() {
  const { app, language, t } = useI18n();
  const { signIn, setUser } = useAuth();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  function message(failure: unknown): string {
    if (failure instanceof ApiFailure) {
      if (failure.code === 'offline') return t.common.offline;
      if (failure.code === 'otp_rate_limited') return waitSeconds(failure) <= RESEND_SECONDS ? app.login.errors.otp_too_soon : app.login.errors.otp_limit;
      const known = (app.login.errors as Record<string, string>)[failure.code];
      if (known) return known;
    }
    return t.common.error;
  }

  async function requestCode() {
    if (!isValidMobile(phone)) {
      setError(app.login.errors.invalid_phone);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.POST('/auth/otp/request', { body: { phone, language } }));
      setSent(true);
      setCode('');
      setWait(RESEND_SECONDS);
    } catch (failure) {
      // A code was sent to this number a moment ago: let the user type that one.
      if (failure instanceof ApiFailure && failure.code === 'otp_rate_limited' && waitSeconds(failure) <= RESEND_SECONDS) {
        setSent(true);
        setWait(waitSeconds(failure));
      }
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError(null);
    try {
      const login = await unwrap(api.POST('/auth/otp/verify', { body: { phone, code } }));
      await signIn(login);
      // Messages and place names follow the language chosen on this phone.
      if (login.user.language !== language) setUser(await unwrap(api.PATCH('/me', { body: patch(NO_ME_CHANGES, { language }) })).catch(() => login.user));
    } catch (failure) {
      setError(message(failure));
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
            {!sent ? (
              <>
                <Text style={text('title', 'semibold')}>{app.login.title}</Text>
                <TextField label={app.login.phone} hint={app.login.phoneHint} error={error} value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(-10))} keyboardType="phone-pad" maxLength={14} testID="phone" autoFocus />
                <Button label={app.login.sendCode} onPress={() => void requestCode()} loading={busy} disabled={phone.length !== 10} testID="send-code" />
              </>
            ) : (
              <>
                <Text style={text('title', 'semibold')}>{app.login.codeTitle}</Text>
                <Text style={text('body')}>{fill(app.login.codeSentTo, { phone: `+91 ${phone}` })}</Text>
                <TextField label={app.login.code} error={error} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} testID="code" autoFocus />
                <Button label={app.login.verify} onPress={() => void verify()} loading={busy} disabled={code.length !== 6} testID="verify" />
                {wait > 0 ? (
                  <Text style={[text('label'), styles.muted]}>{fill(app.login.resendIn, { seconds: wait })}</Text>
                ) : (
                  <Button label={app.login.resend} variant="secondary" onPress={() => void requestCode()} disabled={busy} />
                )}
                <Button label={app.login.wrongNumber} variant="secondary" onPress={() => { setSent(false); setError(null); }} />
              </>
            )}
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
  muted: { color: theme.color.textMuted, textAlign: 'center' },
});
