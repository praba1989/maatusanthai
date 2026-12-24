import Geolocation from '@react-native-community/geolocation';
import { PermissionsAndroid, Platform } from 'react-native';

import type * as LocationModule from '../src/lib/location';

// iOS answers only once while the app runs, so every test starts with a fresh copy.
let askLocation: typeof LocationModule.askLocation;
beforeEach(() => {
  jest.isolateModules(() => {
    askLocation = jest.requireActual<typeof LocationModule>('../src/lib/location').askLocation;
  });
});

const original = Platform.OS;
afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  jest.restoreAllMocks();
});

function runOn(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
}

describe('askLocation', () => {
  it.each([true, false])('uses the iOS prompt (allowed: %s)', async (allowed) => {
    runOn('ios');
    const android = jest.spyOn(PermissionsAndroid, 'request');
    jest.mocked(Geolocation.requestAuthorization).mockImplementation((success, error) => {
      if (allowed) success?.();
      else error?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    });
    await expect(askLocation('fine')).resolves.toBe(allowed);
    expect(android).not.toHaveBeenCalled();
  });

  it('can be used again on iOS, where the library answers only the first request', async () => {
    runOn('ios');
    let asked = 0;
    jest.mocked(Geolocation.requestAuthorization).mockImplementation((success) => {
      asked += 1;
      if (asked === 1) success?.();
    });
    await expect(askLocation('fine')).resolves.toBe(true);
    await expect(askLocation('fine')).resolves.toBe(true);
    expect(asked).toBe(1);
  });

  it.each([
    ['fine', PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION],
    ['coarse', PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION],
  ] as const)('asks Android for %s location', async (level, permission) => {
    runOn('android');
    const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    await expect(askLocation(level)).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith(permission);
  });
});
