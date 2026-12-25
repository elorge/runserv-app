// mobile/src/hooks/useInactivityLogout.js
import { useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import { useAuth }      from '../context/AuthContext';
import { useBiometric } from './useBiometric';
import { useLoginPinOn } from '../utils/pinDevice';
import { getActiveTrip } from '../services/activeTrip';

const BACKGROUND_GRACE_MS   = 30 * 1000;       // 30 s  — non-biometric full logout
const BIOMETRIC_GRACE_MS    =  2 * 1000;       // 2 s   — biometric lock grace (new)
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 min — foreground idle logout
const LOCK_IDLE_MS          =  3 * 60 * 1000; // 3 min  — foreground idle LOCK when a PIN or biometric is on

/**
 * lockOnly: only ever LOCK (never sign out) and only when a PIN / fingerprint / face is on. Used for drivers and couriers, who
 * must not be signed out because they switched to a maps app.
 * During an active trip: the idle timer never fires (the screen is kept awake anyway) and nobody is signed out in the background.
 * If the phone is locked by hand during a trip the app still locks, and the unlock pad comes up over the trip screen.
 */
export const useInactivityLogout = ({ lockOnly = false, enabled = true } = {}) => {
  const { logout, biometricLock } = useAuth();
  const { isEnabled: bioOn }  = useBiometric();
  const pinOn = useLoginPinOn();
  const bioEnabled = bioOn || pinOn;   // either one lets the app lock instead of signing out
  const off = !enabled || (lockOnly && !bioEnabled);

  const inactivityRef = useRef(null);
  const backgroundRef = useRef(null);
  const appStateRef   = useRef(AppState.currentState);

  const clearTimers = useCallback(() => {
    if (inactivityRef.current) clearTimeout(inactivityRef.current);
    if (backgroundRef.current) clearTimeout(backgroundRef.current);
  }, []);

  const resetTimer = useCallback(() => {
    if (inactivityRef.current) clearTimeout(inactivityRef.current);
    if (off) return;
    inactivityRef.current = setTimeout(() => {
      if (getActiveTrip().active) { resetTimer(); return; }   // a trip is running: never lock or sign out while the screen is in use
      if (bioEnabled) { console.log('[Security] Foreground idle → locking'); biometricLock(); }
      else { console.log('[Security] Foreground inactivity timeout → logging out'); logout(); }
    }, bioEnabled ? LOCK_IDLE_MS : INACTIVITY_TIMEOUT_MS);
  }, [logout, biometricLock, bioEnabled, off]);

  useEffect(() => {
    if (off) return undefined;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'active') {
        // Returned to foreground — cancel any pending lock/logout timer
        if (backgroundRef.current) {
          clearTimeout(backgroundRef.current);
          backgroundRef.current = null;
        }
        resetTimer();

      } else if (prev === 'active' && nextState === 'background') {
        // ✅ Only react to a direct active → background transition.
        //    Ignore 'inactive' — it's transient on iOS (alerts, gestures, navigation).
        if (bioEnabled) {
          // Small grace period so system dialogs / mid-navigation don't false-trigger
          if (backgroundRef.current) clearTimeout(backgroundRef.current);
          backgroundRef.current = setTimeout(() => {
            console.log('[Security] App backgrounded + biometric → locking');
            biometricLock();
          }, BIOMETRIC_GRACE_MS);
        } else {
          if (backgroundRef.current) clearTimeout(backgroundRef.current);
          backgroundRef.current = setTimeout(() => {
            if (getActiveTrip().active) return;   // never sign someone out in the middle of a trip
            console.log('[Security] Background grace expired → logging out');
            logout();
          }, BACKGROUND_GRACE_MS);
        }
      }
    });

    resetTimer();

    return () => {
      subscription.remove();
      clearTimers();
    };
  }, [resetTimer, logout, biometricLock, bioEnabled, clearTimers, off]);

  return { resetTimer };
};

/** Mounted once for drivers and couriers: lock (never sign out) when a PIN or biometric is on. */
export const useAppLockWatcher = (enabled) => { useInactivityLogout({ lockOnly: true, enabled: !!enabled }); };
