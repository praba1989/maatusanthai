import { theme } from '@maatusanthai/shared';
import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { Icon, type IconName } from './Icon';

export type Tab = 'home' | 'enquiries' | 'saved' | 'me';

const TABS: { tab: Tab; icon: IconName }[] = [
  { tab: 'home', icon: 'home' },
  { tab: 'enquiries', icon: 'chat' },
  { tab: 'saved', icon: 'heart' },
  { tab: 'me', icon: 'user' },
];

/** The main menu at the bottom, with a large plus in the middle to post an animal. */
export function BottomNav({ current, onTab, onPost }: { current: Tab; onTab: (tab: Tab) => void; onPost: () => void }) {
  const { app } = useI18n();
  const insets = useSafeAreaInsets();
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  if (typing) return null; // room for the keyboard on small phones

  const item = ({ tab, icon }: { tab: Tab; icon: IconName }) => {
    const selected = tab === current;
    const color = selected ? theme.color.accent : theme.color.onPrimary;
    return (
      <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={app.tabs[tab]} accessibilityState={{ selected }} onPress={() => onTab(tab)} style={styles.item} testID={`tab-${tab}`}>
        <Icon name={icon} color={color} filled={selected && tab !== 'enquiries'} />
        <Text style={[text('tab', 'semibold'), { color }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
          {app.tabs[tab]}
        </Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom - theme.space[2], theme.space[2]) }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {TABS.slice(0, 2).map(item)}
        <Pressable accessibilityRole="button" accessibilityLabel={app.sell.addAnimal} onPress={onPost} style={({ pressed }) => [styles.plus, pressed && styles.pressed]} testID="tab-post">
          <Icon name="plus" size={28} color={theme.color.onAccent} />
        </Pressable>
        {TABS.slice(2).map(item)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: theme.space[2], paddingTop: theme.space[1], backgroundColor: theme.color.cream },
  bar: { width: '100%', maxWidth: 520, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', minHeight: 68, borderRadius: theme.radius.panel, backgroundColor: theme.color.primary, paddingHorizontal: theme.space[0] },
  item: { flex: 1, minHeight: theme.touchTarget, alignItems: 'center', justifyContent: 'center', gap: 2 },
  plus: { width: 54, height: 54, borderRadius: 27, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
