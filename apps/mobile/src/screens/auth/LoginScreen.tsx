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
import { api, ApiFailure, NO_ME_CHANGES, patch, unwrap, type Schemas } from '../../lib/api';
import { page, text } from '../../styles';

const RESEND_SECONDS = 60;

export function isValidMobile(value: string): boolean {
  return /^[6-9]\d{9}$/.test(value);
}

function waitSeconds(failure: ApiFailure): number {
  const details = failure.details;
  return typeof details === 'object' && details !== null && 'retry_after_seconds' in details && typeof details.retry_after_seconds === 'number' ? details.retry_after_seconds : Infinity;
}

/** Phone number, then the PIN. A new number, or a forgotten PIN, gets a 6-digit code instead. */
export function LoginScreen() {
  const { app, language, t } = useI18n();
  const { signIn, setUser } = useAuth();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [step, setStep] = useState<'phone' | 'pin' | 'code'>('phone');
  const [forgot, setForgot] = useState(false);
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

  /** The server answers whether this number has a PIN. If it has none, or it was forgotten, a code is sent. */
  async function start(forgotPin: boolean) {
    if (!isValidMobile(phone)) {
      setError(app.login.errors.invalid_phone);
      return;
    }
    setForgot(forgotPin);
    setBusy(true);
    setError(null);
    try {
      const answer = await unwrap(api.POST('/auth/otp/request', { body: { phone, language, forgot_pin: forgotPin } }));
      setPin('');
      setCode('');
      setStep(answer.login_with);
      if (answer.login_with === 'code') setWait(RESEND_SECONDS);
    } catch (failure) {
      // A code was sent to this number a moment ago: let the user type that one.
      if (failure instanceof ApiFailure && failure.code === 'otp_rate_limited' && waitSeconds(failure) <= RESEND_SECONDS) {
        setStep('code');
        setWait(waitSeconds(failure));
      }
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  async function logIn(request: () => Promise<Schemas['LoginOut']>) {
    setBusy(true);
    setError(null);
    try {
      const login = await request();
      await signIn(login);
      // Messages and place names follow the language chosen on this phone.
      if (login.user.language !== language) setUser(await unwrap(api.PATCH('/me', { body: patch(NO_ME_CHANGES, { language }) })).catch(() => login.user));
    } catch (failure) {
      setError(message(failure));
      if (failure instanceof ApiFailure && failure.code === 'pin_invalid') setPin('');
      setBusy(false);
    }
  }

  const withPin = () => logIn(() => unwrap(api.POST('/auth/pin/login', { body: { phone, pin } })));
  const withCode = () => logIn(() => unwrap(api.POST('/auth/otp/verify', { body: { phone, code } })));

  function changeNumber() {
    setStep('phone');
    setError(null);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <OfflineBanner />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Logo small />
          <View style={styles.card}>
            {step === 'phone' ? (
              <>
                <Text style={text('title', 'semibold')}>{app.login.title}</Text>
                <TextField label={app.login.phone} hint={app.login.phoneHint} error={error} value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(-10))} keyboardType="phone-pad" maxLength={14} testID="phone" autoFocus />
                <Button label={app.continue} onPress={() => void start(false)} loading={busy} disabled={phone.length !== 10} testID="send-code" />
              </>
            ) : step === 'pin' ? (
              <>
                <Text style={text('title', 'semibold')}>{app.login.pinTitle}</Text>
                <Text style={text('body')}>{fill(app.login.pinFor, { phone: `+91 ${phone}` })}</Text>
                <TextField key="pin" label={app.login.pin} error={error} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} testID="pin" autoFocus secure />
                <Button label={app.login.logIn} onPress={() => void withPin()} loading={busy} disabled={pin.length !== 4} testID="pin-login" />
                <Button label={app.login.forgotPin} variant="secondary" onPress={() => void start(true)} disabled={busy} testID="forgot-pin" />
                <Button label={app.login.wrongNumber} variant="secondary" onPress={changeNumber} />
              </>
            ) : (
              <>
                <Text style={text('title', 'semibold')}>{app.login.codeTitle}</Text>
                <Text style={text('body')}>{fill(app.login.codeSentTo, { phone: `+91 ${phone}` })}</Text>
                <TextField key="code" label={app.login.code} error={error} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} testID="code" autoFocus voice={false} />
                <Button label={app.login.verify} onPress={() => void withCode()} loading={busy} disabled={code.length !== 6} testID="verify" />
                {wait > 0 ? (
                  <Text style={[text('label'), styles.muted]}>{fill(app.login.resendIn, { seconds: wait })}</Text>
                ) : (
                  <Button label={app.login.resend} variant="secondary" onPress={() => void start(forgot)} disabled={busy} />
                )}
                <Button label={app.login.wrongNumber} variant="secondary" onPress={changeNumber} />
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
