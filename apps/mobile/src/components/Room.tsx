import { theme } from '@maatusanthai/shared';
import React, { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The height of the open keyboard above the phone's own buttons; 0 while it is closed. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * How much of the bottom of the page the phone covers. The app is drawn behind the phone's own buttons (three
 * buttons, a thin line, or nothing), and on Android the keyboard does not make the page smaller either.
 * On iOS the scroll views make room for the keyboard themselves.
 */
export function useBottomRoom(): number {
  const { bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  return Platform.OS === 'android' ? bottom + keyboard : bottom;
}

/** Keeps a whole page clear of the phone's buttons, the keyboard, and a camera hole at the side. */
export function Room({ children }: { children: ReactNode }) {
  const { left, right } = useSafeAreaInsets();
  const bottom = useBottomRoom();
  return <View testID="room" style={{ flex: 1, backgroundColor: theme.color.cream, paddingLeft: left, paddingRight: right, paddingBottom: bottom }}>{children}</View>;
}
