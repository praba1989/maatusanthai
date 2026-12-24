import React from 'react';
import { Text } from 'react-native';

import { useAuth } from '../src/auth';
import { noPush, setPushClient } from '../src/adapters/push';
import { usePush } from '../src/lib/usePush';
import { setRefreshToken } from '../src/lib/tokens';
import { cleanup, mockApi, press, render } from '../test/helpers';

const mockGetToken = jest.fn();
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => ({}),
  getToken: () => mockGetToken() as unknown,
  getInitialNotification: () => Promise.resolve({ data: { screen: 'my_listing', odd: { a: 1 } } }),
  onNotificationOpenedApp: () => () => undefined,
}), { virtual: true });
import { createFirebasePush } from '../src/adapters/firebasePush.android';

afterEach(async () => {
  setPushClient(noPush);
  await cleanup();
});

const go = jest.fn();
function Screen() {
  usePush(true, go);
  const { signOut } = useAuth();
  return <Text accessibilityRole="button" accessibilityLabel="Out" onPress={() => void signOut()}>Out</Text>;
}

test('sends the phone token after login and removes it before logout', async () => {
  await setRefreshToken('a-refresh-token-for-tests');
  setPushClient({ ...noPush, register: () => Promise.resolve('phone-token') });
  const calls = mockApi({
    'POST /auth/refresh': { body: { access_token: 'a', refresh_token: 'b' } },
    'POST /me/device-tokens': { status: 204, body: null },
    'POST /me/device-tokens/remove': { status: 204, body: null },
    'POST /auth/logout': { status: 204, body: null },
  });
  const tree = await render(<Screen />);
  await press(tree, 'Out');
  const paths = calls.map((c) => c.path);
  expect(paths).toContain('/me/device-tokens');
  expect(paths.indexOf('/me/device-tokens/remove')).toBeGreaterThan(-1);
  expect(paths.indexOf('/me/device-tokens/remove')).toBeLessThan(paths.indexOf('/auth/logout'));
});

test('a phone without Google services gets no push and no crash', async () => {
  mockGetToken.mockRejectedValue(new Error('SERVICE_NOT_AVAILABLE'));
  const push = createFirebasePush();
  expect(await push.register()).toBeNull();
  mockGetToken.mockResolvedValue('t1');
  expect(await push.register()).toBe('t1');
  expect(await push.initialData()).toEqual({ screen: 'my_listing' });
});
