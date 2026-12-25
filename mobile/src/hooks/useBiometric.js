// mobile/src/hooks/useBiometric.js
// ── Biometric authentication hook ────────────────────────────────────────────
// Uses expo-local-authentication for on-device verification.
// The token is stored in expo-secure-store so it can't be read without
// OS-level permission. Biometric just acts as the key to unlock it.
//
// Install:  npx expo install expo-local-authentication expo-secure-store
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useEffect, useCallback } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore         from 'expo-secure-store';
import { authAPI }              from '../services/api';

const BIOMETRIC_ENABLED_KEY = 'biometricEnabled';
// What is stored here is the server-issued BIOMETRIC CREDENTIAL (device-bound, not revoked by logout), never the session token.
// The old key held a session token that logout revokes, which is why fingerprint sign-in always ended in "session ended".
const SECURE_TOKEN_KEY      = 'biometricCredential';
const OLD_TOKEN_KEY         = 'secureAuthToken';

export const useBiometric = () => {
  const [isAvailable, setIsAvailable] = useState(false);
  const [isEnabled,   setIsEnabled]   = useState(false);
  const [biometricType, setBiometricType] = useState(null); // 'fingerprint' | 'faceid' | 'iris'

  // ── Check device capability and user preference on mount ─────────────────
  useEffect(() => {
    (async () => {
      const compatible = await LocalAuthentication.hasHardwareAsync();
      const enrolled   = await LocalAuthentication.isEnrolledAsync();
      const capable    = compatible && enrolled;
      setIsAvailable(capable);

      if (capable) {
        // Get the biometric type(s) available on this device
        const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
        if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION))
          setBiometricType('faceid');
        else if (types.includes(LocalAuthentication.AuthenticationType.IRIS))
          setBiometricType('iris');
        else
          setBiometricType('fingerprint');
      }

      // Load saved preference. Enabled only if a credential is really there: a phone upgraded from the old version has the flag but no
      // credential, so fingerprint sign-in is offered again only after the user switches it on once more.
      try {
        const [stored, credential] = await Promise.all([SecureStore.getItemAsync(BIOMETRIC_ENABLED_KEY), SecureStore.getItemAsync(SECURE_TOKEN_KEY)]);
        setIsEnabled(stored === 'true' && !!credential);
        SecureStore.deleteItemAsync(OLD_TOKEN_KEY).catch(() => {});
      } catch {
        setIsEnabled(false);
      }
    })();
  }, []);

  // ── Prompt the user to authenticate biometrically ─────────────────────────
  // Returns true if authentication succeeded, false otherwise.
  // Capability is checked here, not read from state: the state is filled in asynchronously after mount, so a prompt fired by an effect on
  // the lock screen used to find it still false and silently do nothing.
  const authenticate = useCallback(async () => {
    try {
      const capable = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      if (!capable) return false;
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage:       'Verify your identity',
        fallbackLabel:       'Use PIN',
        cancelLabel:         'Cancel',
        disableDeviceFallback: false, // allow PIN/pattern fallback
      });
      return result.success;
    } catch {
      return false;
    }
  }, []);

  // ── Ask the server for this phone's credential and store it and mark biometric as enabled ──────────────
  // Call this immediately after a successful password login when the user
  // opts in to biometric login.
  // Needs a signed-in session (it is the server that vouches for this phone). Takes no argument.
  const enable = useCallback(async () => {
    try {
      const r = await authAPI.biometricEnroll();
      const credential = r?.data?.biometricToken;
      if (!credential) return false;
      await SecureStore.setItemAsync(SECURE_TOKEN_KEY, credential);
      await SecureStore.setItemAsync(BIOMETRIC_ENABLED_KEY, 'true');
      setIsEnabled(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  // ── Remove biometric enrollment ───────────────────────────────────────────
  const disable = useCallback(async () => {
    try {
      // Stop the credential working anywhere (best effort: if offline it still stops working on this phone).
      // The same credential also powers the login PIN: when a PIN is on, only the fingerprint switch goes off and the credential stays.
      const pinOn = (await SecureStore.getItemAsync('loginPinEnabled').catch(() => null)) === 'true';
      if (!pinOn) {
        const credential = await SecureStore.getItemAsync(SECURE_TOKEN_KEY).catch(() => null);
        if (credential) authAPI.biometricDisable(credential).catch(() => {});
        await SecureStore.deleteItemAsync(SECURE_TOKEN_KEY);
      }
      await SecureStore.deleteItemAsync(BIOMETRIC_ENABLED_KEY);
      setIsEnabled(false);
    } catch {}
  }, []);

  // ── Retrieve the securely stored token (after biometric passes) ───────────
  const getSecureToken = useCallback(async () => {
    try {
      return await SecureStore.getItemAsync(SECURE_TOKEN_KEY);
    } catch {
      return null;
    }
  }, []);

  // ── Update the stored token (call after every successful normal login) ────
  // This keeps the secure token fresh so biometric login stays valid.
  // Store the renewed credential the server returns after each fingerprint sign-in (keeps it valid 90 days from last use).
  const updateSecureToken = useCallback(async (credential) => {
    if (!credential) return;
    try {
      await SecureStore.setItemAsync(SECURE_TOKEN_KEY, credential);
    } catch {}
  }, []);

  return {
    isAvailable,
    isEnabled,
    biometricType,  // 'fingerprint' | 'faceid' | 'iris' | null
    authenticate,
    enable,
    disable,
    getSecureToken,
    updateSecureToken,
  };
};