// mobile/src/components/ActiveTripManager.js
// Renders nothing. While any trip is active it (1) keeps the screen awake so the phone does not auto-lock, and (2) runs the
// background location service for trips that asked for it, so tracking carries on if the phone is locked anyway.
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useActiveTripState } from '../hooks/useActiveTrip';
import { useRide } from '../context/RideContext';
import { startBackgroundTrip, stopBackgroundTrip } from '../services/backgroundTrip';
import { registerActiveTrip, unregisterActiveTrip } from '../services/activeTrip';

const TAG = 'runserv-active-trip';
const DONE = ['COMPLETED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'DECLINED'];

export default function ActiveTripManager() {
  const { active, bg } = useActiveTripState();
  const rideCtx = useRide?.();
  const ride = rideCtx?.activeRide;
  const customerRideOn = !!ride && !DONE.includes(String(ride.status || '').toUpperCase());

  // A customer's own ride counts as an active trip everywhere in the app (no extra code in each ride screen).
  useEffect(() => {
    if (!customerRideOn) return undefined;
    registerActiveTrip('customer-ride', {});
    return () => unregisterActiveTrip('customer-ride');
  }, [customerRideOn]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let KeepAwake; try { KeepAwake = require('expo-keep-awake'); } catch (_) { return undefined; }
    if (active) KeepAwake.activateKeepAwakeAsync(TAG).catch(() => {});
    return () => { try { KeepAwake.deactivateKeepAwake(TAG); } catch (_) { /* not active */ } };
  }, [active]);

  const bgKey = bg ? JSON.stringify(bg) : '';
  const started = useRef('');
  useEffect(() => {
    if (!bg) { if (started.current) { started.current = ''; stopBackgroundTrip(); } return undefined; }
    if (started.current !== bgKey) { started.current = bgKey; startBackgroundTrip(bg); }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgKey]);
  useEffect(() => () => { stopBackgroundTrip(); }, []);
  return null;
}
