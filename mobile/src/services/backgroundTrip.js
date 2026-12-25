// mobile/src/services/backgroundTrip.js
// Keeps sending the car's position while an active trip's phone is locked or the app is in the background.
//   * Android: a foreground service (a small "Runserv is sharing your trip location" notification) keeps the app alive.
//   * iOS: the "location" background mode, with the blue status-bar indicator.
// The task below MUST be defined when the app loads (index.js imports this file first), also when the system restarts the app
// in the background to deliver a location.
// Needs a native build (EAS) with the permissions in app.config.js. It does nothing on web or if the permission is refused:
// the foreground watchers still work then.
import { Platform, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const BG_TASK = 'runserv-active-trip-location';
const CFG_KEY = 'activeTripBg';

let TaskManager = null; let Location = null;
if (Platform.OS !== 'web') {
  try { TaskManager = require('expo-task-manager'); Location = require('expo-location'); } catch (_) { TaskManager = null; }
}

/** One fix -> the right place. Tag Along hosts use the REST endpoint; drivers and couriers use the same socket event as the foreground. */
export const deliverFix = async (cfg, loc) => {
  if (!cfg || !loc?.coords) return false;
  const c = loc.coords;
  if (cfg.kind === 'tag') {
    const { tagAPI } = require('./api');
    await tagAPI.sendLocation(cfg.tripId, { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy });
    return true;
  }
  if (cfg.kind === 'socket') {
    const socketService = require('./socket').default;
    if (cfg.role) socketService.setRole(cfg.role);
    socketService.updateLocation({ latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, heading: c.heading >= 0 ? c.heading : null, speed: c.speed >= 0 ? c.speed : null, timestamp: loc.timestamp });
    return true;
  }
  return false;
};

if (TaskManager && !TaskManager.isTaskDefined?.(BG_TASK)) {
  TaskManager.defineTask(BG_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    try {
      // While the app is open the normal watchers already send every fix; sending twice would only waste data.
      if (AppState.currentState === 'active') return;
      const raw = await AsyncStorage.getItem(CFG_KEY); if (!raw) return;
      await deliverFix(JSON.parse(raw), data.locations[data.locations.length - 1]);
    } catch (_) { /* the next fix will go */ }
  });
}

export const backgroundSupported = () => !!(TaskManager && Location);

export const isBackgroundTripRunning = async () => {
  if (!backgroundSupported()) return false;
  try { return await Location.hasStartedLocationUpdatesAsync(BG_TASK); } catch (_) { return false; }
};

/** cfg = { kind:'tag', tripId } | { kind:'socket', role }. Returns 'started' | 'unsupported' | 'denied' | 'error'. */
export const startBackgroundTrip = async (cfg, { title = 'Runserv trip in progress', body = 'Sharing your trip location.' } = {}) => {
  if (!backgroundSupported()) return 'unsupported';
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg?.status !== 'granted') return 'denied';
    let bg = await Location.getBackgroundPermissionsAsync();
    if (bg?.status !== 'granted') bg = await Location.requestBackgroundPermissionsAsync();
    if (bg?.status !== 'granted') return 'denied';
    await AsyncStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) return 'started';
    await Location.startLocationUpdatesAsync(BG_TASK, {
      accuracy: Location.Accuracy.High, timeInterval: 8000, distanceInterval: 15,
      pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType?.AutomotiveNavigation,
      foregroundService: { notificationTitle: title, notificationBody: body, notificationColor: '#000000' },
    });
    return 'started';
  } catch (_) { return 'error'; }
};

export const stopBackgroundTrip = async () => {
  try { await AsyncStorage.removeItem(CFG_KEY); } catch (_) { /* nothing stored */ }
  if (!backgroundSupported()) return;
  try { if (await Location.hasStartedLocationUpdatesAsync(BG_TASK)) await Location.stopLocationUpdatesAsync(BG_TASK); } catch (_) { /* already stopped */ }
};
