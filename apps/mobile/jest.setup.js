/* Stand-ins for native modules, which do not exist when Jest runs on a computer. */
jest.mock('@react-native-community/netinfo', () => jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock.js'));

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn((key) => Promise.resolve(store.has(key) ? store.get(key) : null)),
      setItem: jest.fn((key, value) => Promise.resolve(void store.set(key, value))),
      removeItem: jest.fn((key) => Promise.resolve(void store.delete(key))),
      clear: jest.fn(() => Promise.resolve(store.clear())),
    },
  };
});

jest.mock('react-native-keychain', () => {
  let saved = null;
  return {
    getGenericPassword: jest.fn(() => Promise.resolve(saved ? { username: 'refresh', password: saved } : false)),
    setGenericPassword: jest.fn((_user, password) => Promise.resolve(void (saved = password))),
    resetGenericPassword: jest.fn(() => Promise.resolve(void (saved = null))),
  };
});

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: { dirs: { DocumentDir: '/docs' }, exists: jest.fn(() => Promise.resolve(true)), mkdir: jest.fn(), cp: jest.fn(() => Promise.resolve()), unlink: jest.fn(() => Promise.resolve()) },
    wrap: jest.fn((path) => path),
    fetch: jest.fn(),
  },
}));

jest.mock('react-native-image-picker', () => ({ launchCamera: jest.fn(), launchImageLibrary: jest.fn() }));
jest.mock('@react-native-community/geolocation', () => ({ getCurrentPosition: jest.fn(), requestAuthorization: jest.fn() }));

jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MapView = React.forwardRef((props, ref) => React.createElement(View, { ...props, ref, testID: 'map' }));
  const Marker = (props) => React.createElement(View, props);
  return { __esModule: true, default: MapView, Marker, Circle: Marker };
});
