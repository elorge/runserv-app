// src/utils/notifications.js
// Push: permission, FCM token, registration with the Runserv API (POST/DELETE /notifications/devices), tap routing.
// Every Firebase call is defensive: a missing/unconfigured native module must never crash the app.
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import api from '../services/api';
import { APP_VARIANT } from '../config/variant';

let messaging = null;
try { messaging = require('@react-native-firebase/messaging').default; } catch { messaging = null; }

const DEVICE_KEY = 'pushDeviceId';
const platform = () => (Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web');
const deviceId = async () => {
  try {
    let id = await AsyncStorage.getItem(DEVICE_KEY);
    if (!id) { id = `${Platform.OS}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; await AsyncStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return undefined; }
};

export const requestUserPermission = async () => {
  if (!messaging) return false;
  try {
    const s = await messaging().requestPermission();
    const ok = s === messaging.AuthorizationStatus.AUTHORIZED || s === messaging.AuthorizationStatus.PROVISIONAL;
    if (ok) await getFCMToken();
    return ok;
  } catch { return false; }
};

export const getFCMToken = async () => {
  if (!messaging) return null;
  try { const t = await messaging().getToken(); await AsyncStorage.setItem('fcmToken', t); return t; } catch { return null; }
};

/** Tell the API about this device's token (idempotent). Call when signed in, and again when the token rotates. */
export const registerDeviceToken = async (token) => {
  try {
    const t = token || (await AsyncStorage.getItem('fcmToken')) || (await getFCMToken());
    if (!t) return false;
    await api.post('/notifications/devices', { token: t, platform: platform(), deviceId: await deviceId(), appVariant: Constants.expoConfig?.extra?.appVariant });
    return true;
  } catch { return false; }
};

/** Call BEFORE the auth token is cleared (the API needs it). */
export const unregisterDeviceToken = async () => {
  try {
    const t = await AsyncStorage.getItem('fcmToken');
    const id = await deviceId();
    if (!t && !id) return false;
    await api.delete('/notifications/devices', { data: { token: t || undefined, deviceId: t ? undefined : id } });
    return true;
  } catch { return false; }
};

/** Map a push payload to a navigation target { name, params } or null.
 *  The API sends data.route as a stable key (ride | delivery | wallet | account | ops_alert | notifications) plus rideId / deliveryId.
 *  Screens live inside tabs, so we target the tab and the nested screen. */
export const routeForNotification = (data = {}) => {
  const driver = APP_VARIANT.id === 'driver';
  const t = String(data.type || '').toUpperCase();
  const key = String(data.route || '').toLowerCase()
    || (t.startsWith('RIDE') ? 'ride' : t.startsWith('DELIVERY') || t.startsWith('POD') ? 'delivery'
      : /^(WALLET|PAYMENT|PAYOUT)/.test(t) ? 'wallet' : t ? 'notifications' : '');
  if (!key) return null;
  const home = driver ? 'DashboardTab' : 'HomeTab';
  switch (key) {
    case 'ride':
      return data.rideId
        ? { name: home, params: { screen: driver ? 'ActiveRide' : 'RideTracking', params: { rideId: data.rideId } } }
        : { name: home, params: { screen: 'Notifications' } };
    case 'delivery':
      return data.deliveryId
        ? { name: home, params: { screen: driver ? 'ActiveDelivery' : 'DeliveryTracking', params: { deliveryId: data.deliveryId } } }
        : { name: home, params: { screen: 'Notifications' } };
    case 'travel':
      return !driver && data.eventId
        ? { name: 'HistoryTab', params: { screen: 'TravelEvent', params: { id: data.eventId } } }
        : { name: home, params: { screen: 'Notifications' } };
    case 'mail':    return { name: home, params: { screen: 'Mail' } };
    case 'wallet':  return { name: driver ? 'EarningsTab' : 'WalletTab' };
    case 'account': return { name: 'ProfileTab' };
    default:        return { name: home, params: { screen: 'Notifications' } };
  }
};

export const setupNotificationListeners = (navigate) => {
  if (!messaging) return () => {};
  const unsubs = [];
  try {
    unsubs.push(messaging().onMessage(async (m) => { Alert.alert(m?.notification?.title || 'New Notification', m?.notification?.body || ''); }));
    unsubs.push(messaging().onTokenRefresh((t) => { AsyncStorage.setItem('fcmToken', t).catch(() => {}); registerDeviceToken(t); }));
    messaging().setBackgroundMessageHandler(async () => {});
    const go = (m) => { const r = routeForNotification(m?.data); if (r && navigate) navigate(r.name, r.params); };
    unsubs.push(messaging().onNotificationOpenedApp(go));
    messaging().getInitialNotification().then((m) => { if (m) go(m); }).catch(() => {});
  } catch { /* firebase not configured */ }
  return () => unsubs.forEach((u) => { try { u && u(); } catch { /* ignore */ } });
};
