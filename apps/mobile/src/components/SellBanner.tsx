import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import photo from '../assets/animals/banner.jpg';
import { useI18n } from '../i18n';
import { text } from '../styles';

/** Invites a buyer to post an animal too. The whole banner is the button. */
export function SellBanner({ onPress }: { onPress: () => void }) {
  const { app } = useI18n();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={app.sell.addAnimal} onPress={onPress} style={({ pressed }) => [styles.banner, pressed && styles.pressed]}>
      <View style={styles.words}>
        <Text style={[text('body', 'semibold'), styles.white]}>{app.home.sellTitle}</Text>
        <Text style={[text('label'), styles.white]}>{app.home.sellBody}</Text>
        <View style={styles.button}>
          <Text style={[text('label', 'semibold'), styles.dark]}>{app.sell.addAnimal}</Text>
        </View>
      </View>
      <View style={styles.photoBox}>
        <Image source={photo} style={styles.photo} resizeMode="cover" accessibilityIgnoresInvertColors />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', minHeight: 116, borderRadius: theme.radius.panel, backgroundColor: theme.color.primary, overflow: 'hidden' },
  words: { flex: 1, padding: theme.space[3], paddingRight: theme.space[1], justifyContent: 'center', gap: 2 },
  white: { color: theme.color.onPrimary },
  dark: { color: theme.color.onAccent, textAlign: 'center' },
  button: { alignSelf: 'flex-start', backgroundColor: theme.color.accent, borderRadius: 20, paddingHorizontal: theme.space[3], paddingVertical: 2, marginTop: theme.space[0] },
  photoBox: { width: '38%', maxWidth: 260, borderTopLeftRadius: 60, borderBottomLeftRadius: 60, overflow: 'hidden' },
  photo: { position: 'absolute', top: 0, width: '100%', height: undefined, minHeight: '100%', aspectRatio: 4 / 3 }, // keeps the head in view when the banner is wide
  pressed: { opacity: 0.9 },
});
