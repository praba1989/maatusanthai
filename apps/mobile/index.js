import { AppRegistry } from 'react-native';

import { name as appName } from './app.json';
import { createFirebasePush } from './src/adapters/firebasePush';
import { setPushClient } from './src/adapters/push';
import App from './src/App';

setPushClient(createFirebasePush());

AppRegistry.registerComponent(appName, () => App);
