// In development the phone reaches the API on your computer through `adb reverse tcp:3000 tcp:3000`,
// which works for both the emulator and a USB-connected phone. Release builds use the live API.
export const API_URL = __DEV__ ? 'http://localhost:3000' : 'https://api.maatusanthai.com';
