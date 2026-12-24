import { languages, theme } from '@maatusanthai/shared';
import React from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { Logo } from '../../components/Logo';
import { Welcome } from '../../components/Welcome';
import { useI18n } from '../../i18n';
import { page, text } from '../../styles';

export function LanguageScreen() {
  const { t, setLanguage } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.grow, { paddingBottom: insets.bottom }]} bounces={false}>
      <StatusBar barStyle="dark-content" />
      <Welcome />
      <View style={styles.body}>
        <Logo />
        <Text style={[text('heading'), styles.center]}>உங்கள் மொழியைத் தேர்ந்தெடுக்கவும் / Choose your language</Text>
        {languages.map((lang) => (
          <Button key={lang} label={t.language[lang]} onPress={() => setLanguage(lang)} variant={lang === 'ta' ? 'main' : 'secondary'} />
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.cream },
  grow: { flexGrow: 1 },
  body: { ...page, flexGrow: 1, justifyContent: 'center', padding: theme.space[4], gap: theme.space[3] },
  center: { textAlign: 'center' },
});
