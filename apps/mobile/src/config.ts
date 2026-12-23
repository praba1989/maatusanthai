// In development the phone reaches the API on your computer through `adb reverse tcp:3000 tcp:3000`,
// which works for both the emulator and a USB-connected phone. The staging URL is added in Phase 8.
export const API_URL = __DEV__ ? 'http://localhost:3000' : 'https://api.invalid';
