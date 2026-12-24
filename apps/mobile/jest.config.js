module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  testTimeout: 30_000, // the first test of a file also loads the app, which is slow on a CI machine
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|openapi-fetch|react-native-.*)/)'],
};
