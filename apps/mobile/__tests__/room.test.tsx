import React from 'react';
import { DeviceEventEmitter, Platform, StyleSheet, Text, type ViewStyle } from 'react-native';
import { act, type ReactTestRenderer } from 'react-test-renderer';

import { BottomNav } from '../src/components/BottomNav';
import { Room } from '../src/components/Room';
import { cleanup, metrics, mockApi, render } from '../test/helpers';

const system = Platform.OS;
afterEach(async () => {
  Platform.OS = system;
  await cleanup();
});

const keyboard = (open: boolean) =>
  act(async () => {
    DeviceEventEmitter.emit(open ? 'keyboardDidShow' : 'keyboardDidHide', { endCoordinates: { height: open ? 250 : 0, screenX: 0, screenY: 0, width: 360 } });
    await Promise.resolve();
  });
const styleOf = (tree: ReactTestRenderer, testID: string): ViewStyle =>
  StyleSheet.flatten(tree.root.findAll((n) => n.props.testID === testID && n.props.style !== undefined)[0]?.props.style as ViewStyle) ?? {};
const nav = <BottomNav current="home" onTab={jest.fn()} onPost={jest.fn()} />;

// No buttons, the thin line, and three buttons on small and large screens.
test.each([0, 16, 24, 40, 48, 56])('the menu stays above the phone buttons when they are %i high', async (bottom) => {
  Platform.OS = 'android';
  mockApi({});
  const tree = await render(nav, 'en', { ...metrics.insets, bottom });
  expect(styleOf(tree, 'bottom-nav').paddingBottom).toBeGreaterThan(bottom);
});

test('the menu makes room for the keyboard on Android', async () => {
  Platform.OS = 'android';
  mockApi({});
  const tree = await render(nav, 'en', { ...metrics.insets, bottom: 48 });
  await keyboard(true);
  expect(styleOf(tree, 'keyboard-room').height).toBe(298);
  await keyboard(false);
  expect(styleOf(tree, 'bottom-nav').paddingBottom).toBeGreaterThan(48);
});

test('a page without the menu stays clear of the buttons, the keyboard and the sides', async () => {
  Platform.OS = 'android';
  mockApi({});
  const tree = await render(<Room><Text>page</Text></Room>, 'en', { top: 0, left: 30, right: 48, bottom: 48 });
  expect(styleOf(tree, 'room')).toMatchObject({ paddingLeft: 30, paddingRight: 48, paddingBottom: 48 });
  await keyboard(true);
  expect(styleOf(tree, 'room')).toMatchObject({ paddingBottom: 298 });
});
