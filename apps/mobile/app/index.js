/**
 * @format
 */

import './src/platform/setup';
import { AppRegistry } from 'react-native';
import App from './src/App';
import { AutofillApp } from './src/autofill/AutofillApp';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
// The autofill screen (android/.../autofill/AutofillActivity.kt), in the same JS runtime.
AppRegistry.registerComponent('RuveeAutofill', () => AutofillApp);
