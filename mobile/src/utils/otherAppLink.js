// mobile/src/utils/otherAppLink.js
// Store link of the OTHER Runserv app (from the build config). Null when not configured, so the button is simply hidden.
import { Platform } from 'react-native';
import Constants from 'expo-constants';

export const otherAppStoreUrl = () => {
  const links = Constants.expoConfig?.extra?.otherAppLinks || {};
  const url = Platform.OS === 'ios' ? links.ios : links.android;
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null;
};
