import Geolocation from '@react-native-community/geolocation';
import { PermissionsAndroid, Platform } from 'react-native';

let firstAnswer: Promise<boolean> | null = null;

/**
 * Asks to use the phone's location. iOS shows one prompt for both levels; Android asks for the level needed.
 * On iOS the library answers only the first request while the app runs, so later calls do not ask again:
 * they return true, and getCurrentPosition reports a refusal (the user may have changed it in the settings).
 */
export async function askLocation(level: 'fine' | 'coarse'): Promise<boolean> {
  if (Platform.OS === 'ios') {
    if (firstAnswer) {
      await firstAnswer;
      return true;
    }
    firstAnswer = new Promise((resolve) => {
      Geolocation.requestAuthorization(
        () => resolve(true),
        () => resolve(false),
      );
    });
    return firstAnswer;
  }
  const permission = level === 'fine' ? PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION : PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}
