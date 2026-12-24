import React from 'react';
import { Image, StyleSheet } from 'react-native';

import logo from '../assets/logo.png';
import { useI18n } from '../i18n';

/** The full logo. It needs a light background: its green does not show on neem green. */
export function Logo({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return <Image source={logo} style={[styles.logo, small && styles.small]} resizeMode="contain" accessibilityLabel={t.appName} />;
}

const styles = StyleSheet.create({
  logo: { width: 220, height: 108, alignSelf: 'center' },
  small: { width: 150, height: 74 },
});
