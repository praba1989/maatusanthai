import { theme } from '@maatusanthai/shared';
import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../i18n';
import { text } from '../styles';
import { Icon, type IconName } from './Icon';
import { useBottomRoom, useKeyboardHeight } from './Room';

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
  const typing = useKeyboardHeight() > 0;
  const room = useBottomRoom();
  // No menu while typing: that leaves more of a small phone for the page.
  if (typing) return Platform.OS === 'android' ? <View style={{ height: room }} testID="keyboard-room" /> : null;

  // The line at the bottom of an iPhone is thin, so the menu may come close to it. Android can have real buttons
  // there: the menu must stay fully above them.
  const below = Platform.OS === 'android' ? insets.bottom + theme.space[0] : insets.bottom - theme.space[2];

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
    <View testID="bottom-nav" style={[styles.wrap, { paddingBottom: Math.max(below, theme.space[2]) }]}>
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
