// mobile/src/utils/pinDevice.js
// Keeps track, on THIS phone, of whether the login PIN is switched on. The PIN itself lives only on the server (hashed); the phone
// holds the same device credential the fingerprint sign-in uses, so a PIN can sign the user in on a phone they already used.
import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { authAPI } from '../services/api';

const PIN_FLAG = 'loginPinEnabled';
const CRED_KEY = 'biometricCredential';
const BIO_FLAG = 'biometricEnabled';

const listeners = new Set();
let cached = null;
const emit = (v) => { cached = v; listeners.forEach((fn) => { try { fn(v); } catch {} }); };

export const isLoginPinOn = async () => {
  try {
    const [flag, cred] = await Promise.all([SecureStore.getItemAsync(PIN_FLAG), SecureStore.getItemAsync(CRED_KEY)]);
    const on = flag === 'true' && !!cred;
    cached = on;
    return on;
  } catch { return false; }
};

/** After the server saved a login PIN: make sure this phone has a device credential, and remember the PIN is on. */
export const markLoginPinOn = async () => {
  try {
    let cred = await SecureStore.getItemAsync(CRED_KEY);
    if (!cred) {
      const r = await authAPI.biometricEnroll();
      cred = r?.data?.biometricToken;
      if (!cred) return false;
      await SecureStore.setItemAsync(CRED_KEY, cred);
    }
    await SecureStore.setItemAsync(PIN_FLAG, 'true');
    emit(true);
    return true;
  } catch { return false; }
};

/** After the login PIN was removed. The credential is dropped too unless fingerprint sign-in still needs it. */
export const markLoginPinOff = async () => {
  try {
    await SecureStore.deleteItemAsync(PIN_FLAG);
    const bio = await SecureStore.getItemAsync(BIO_FLAG);
    if (bio !== 'true') {
      const cred = await SecureStore.getItemAsync(CRED_KEY).catch(() => null);
      if (cred) authAPI.biometricDisable(cred).catch(() => {});
      await SecureStore.deleteItemAsync(CRED_KEY);
    }
  } catch {}
  emit(false);
};

/** True while a login PIN is on for this phone. */
export const useLoginPinOn = () => {
  const [on, setOn] = useState(cached === true);
  useEffect(() => {
    let alive = true;
    isLoginPinOn().then((v) => { if (alive) setOn(v); });
    listeners.add(setOn);
    return () => { alive = false; listeners.delete(setOn); };
  }, []);
  return on;
};

export const getDeviceCredential = () => SecureStore.getItemAsync(CRED_KEY).catch(() => null);
export const storeDeviceCredential = (c) => (c ? SecureStore.setItemAsync(CRED_KEY, c).catch(() => {}) : Promise.resolve());
