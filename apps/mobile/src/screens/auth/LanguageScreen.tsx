import { languages, theme } from '@maatusanthai/shared';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { HornBand } from '../../components/HornBand';
import { Logo } from '../../components/Logo';
import { useI18n } from '../../i18n';
import { page, text } from '../../styles';

export function LanguageScreen() {
  const { t, setLanguage } = useI18n();
  return (
    <SafeAreaView style={styles.screen}>
      <HornBand />
      <View style={styles.body}>
        <Logo />
        <Text style={[text('heading'), styles.center]}>உங்கள் மொழியைத் தேர்ந்தெடுக்கவும் / Choose your language</Text>
        {languages.map((lang) => (
          <Button key={lang} label={t.language[lang]} onPress={() => setLanguage(lang)} variant={lang === 'ta' ? 'main' : 'secondary'} />
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  body: { ...page, flex: 1, justifyContent: 'center', padding: theme.space[4], gap: theme.space[3] },
  center: { textAlign: 'center' },
});
