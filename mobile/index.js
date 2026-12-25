// mobile/index.js
import {registerRootComponent} from 'expo';
// The background-location task must be registered as soon as the app loads (also when the system wakes it in the background).
import './src/services/backgroundTrip';
import App from './App';

registerRootComponent(App);