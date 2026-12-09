// mobile/src/services/onlineSince.js — remembers when this phone last switched the driver/courier online ("Online since 2:10 pm").
import AsyncStorage from '@react-native-async-storage/async-storage';
import { validOnlineSince } from '../utils/earnerHome';

const key = (userId) => `@online_since:${userId || 'me'}`;

export const markOnlineNow = async (userId, now = Date.now()) => { try { await AsyncStorage.setItem(key(userId), String(now)); } catch { /* optional extra */ } };
export const markOffline = async (userId) => { try { await AsyncStorage.removeItem(key(userId)); } catch { /* optional extra */ } };
export const readOnlineSince = async (userId, now = Date.now()) => {
  try { return validOnlineSince(await AsyncStorage.getItem(key(userId)), now); } catch { return null; }
};
