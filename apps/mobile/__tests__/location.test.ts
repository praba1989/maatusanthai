import Geolocation from '@react-native-community/geolocation';
import { PermissionsAndroid, Platform } from 'react-native';

import { askLocation } from '../src/lib/location';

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
