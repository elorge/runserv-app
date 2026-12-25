// mobile/src/screens/Auth/BiometricLockScreen.js
import React, { useEffect, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  Animated, Dimensions, StatusBar,
} from 'react-native';
import { Ionicons }      from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth }  from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useBiometric } from '../../hooks/useBiometric';
import { useTranslation } from 'react-i18next';
import PinPad from '../../components/pin/PinPad';
import { pinAPI } from '../../services/api';
import { useLoginPinOn } from '../../utils/pinDevice';

const { width } = Dimensions.get('window');

export default function BiometricLockScreen({ overlay = false } = {}) {
  const { theme, mode }                = useTheme();
  const { t }                          = useTranslation();
  const { biometricUnlock, logout }    = useAuth();               // ✅ fixed
  const { authenticate, biometricType } = useBiometric();
  const darkMode = mode === 'dark';
  const pinOn = useLoginPinOn();
  const { isEnabled: bioOn } = useBiometric();
  const [pinErr, setPinErr] = React.useState('');
  const [pinBusy, setPinBusy] = React.useState(false);
  const [pinReset, setPinReset] = React.useState(0);
  const tried = useRef(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim  = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }).start();

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 900, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1,    duration: 900, useNativeDriver: true }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, []);

  // Prompt the fingerprint/face check once we know it is switched on (state loads a moment after mount).
  useEffect(() => {
    if (bioOn && !tried.current) { tried.current = true; triggerBiometric(); }
  }, [bioOn]);

  const onPin = async (pin) => {
    setPinBusy(true); setPinErr('');
    try { await pinAPI.verifyLogin(pin); await biometricUnlock(); }
    catch (e) {
      setPinErr(e?.code === 'PIN_LOCKED' ? (e.message || t('pin.locked', { defaultValue: 'Too many wrong tries. Try again later or sign in with your password.' })) : (e?.attemptsLeft != null || e?.details?.attemptsLeft != null ? t('pin.wrongLeft', { defaultValue: 'Wrong PIN. {{n}} tries left.', n: e.attemptsLeft ?? e.details.attemptsLeft }) : (e?.message || t('pin.wrong', { defaultValue: 'Wrong PIN.' }))));
      setPinReset((n) => n + 1);
    } finally { setPinBusy(false); }
  };

  const triggerBiometric = async () => {
    const success = await authenticate();
    if (!success) return;      // cancelled or failed: stay locked, the button and the password link remain
    await biometricUnlock();   // the session is still signed in underneath; the lock only hides it
  };

  const showBio = bioOn || !pinOn;
  const iconName = biometricType === 'faceid' ? 'scan-outline' : 'finger-print-outline';
  const label    = biometricType === 'faceid' ? t('biometricLock.faceId') : biometricType === 'iris' ? t('biometricLock.irisScan') : t('biometricLock.fingerprint');

  return (
    <Animated.View style={[s.root, { backgroundColor: overlay ? (darkMode ? 'rgba(0,0,0,0.9)' : 'rgba(255,255,255,0.92)') : theme.background, opacity: fadeAnim }]}>
      {overlay && <View style={s.banner}><Text style={{ color: theme.foreground, fontWeight: '700', fontSize: 13 }}>{t('activeTrip.banner', { defaultValue: 'Trip in progress. Tracking carries on while locked.' })}</Text></View>}
      <StatusBar barStyle={darkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <View style={[s.orb, { backgroundColor: darkMode ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)' }]} />
      <View style={s.center}>
        <Animated.View style={[s.ring, {
          borderColor: darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
          transform: [{ scale: pulseAnim }],
        }]}>
          <LinearGradient
            colors={darkMode ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.8)']}
            style={[StyleSheet.absoluteFill, { borderRadius: 48 }]}
          />
          <Ionicons name={iconName} size={52} color={theme.foreground} />
        </Animated.View>
        <Text style={[s.title, { color: theme.foreground }]}>{t('biometricLock.appLocked')}</Text>
        <Text style={[s.subtitle, { color: theme.hint, marginBottom: pinOn ? 20 : 48 }]}>{pinOn ? t('pin.lockSub', { defaultValue: 'Enter your 6-digit PIN to continue' }) : t('biometricLock.useMethodToContinue', { method: label })}</Text>
        {pinOn && <PinPad length={6} resetKey={pinReset} disabled={pinBusy} error={!!pinErr} onComplete={onPin} />}
        {!!pinErr && <Text style={{ color: '#E05555', fontSize: 13, marginTop: 10, textAlign: 'center' }}>{pinErr}</Text>}
        {showBio && <TouchableOpacity style={[s.btn, { overflow: 'hidden', marginTop: pinOn ? 16 : 0 }]} activeOpacity={0.85} onPress={triggerBiometric}>
          <LinearGradient
            colors={darkMode ? ['#ffffff', '#dcdcdc'] : ['#000000', '#1e1e1e']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <Ionicons name={iconName} size={18} color={darkMode ? '#000' : '#fff'} />
          <Text style={[s.btnTxt, { color: darkMode ? '#000' : '#fff' }]}>{t('biometricLock.verifyWith', { method: label })}</Text>
        </TouchableOpacity>}
        <TouchableOpacity style={s.signOut} onPress={logout}>
          <Text style={[s.signOutTxt, { color: theme.hint }]}>{t('biometricLock.signInWithPasswordInstead')}</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root:   { flex: 1, justifyContent: 'center', alignItems: 'center' },
  banner: { position: 'absolute', top: 54, left: 20, right: 20, alignItems: 'center' },
  orb:    { position: 'absolute', width: width * 1.2, height: width * 1.2, borderRadius: width * 0.6, top: -width * 0.7, alignSelf: 'center' },
  center: { alignItems: 'center', paddingHorizontal: 40 },
  ring: {
    width: 96, height: 96, borderRadius: 48, borderWidth: 1.5,
    justifyContent: 'center', alignItems: 'center', marginBottom: 32,
  },
  title:    { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginBottom: 10 },
  subtitle: { fontSize: 15, fontWeight: '300', marginBottom: 48, textAlign: 'center' },
  btn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: 16, height: 54, paddingHorizontal: 28,
    marginBottom: 20,
  },
  btnTxt:    { fontSize: 16, fontWeight: '800' },
  signOut:   { paddingVertical: 12 },
  signOutTxt:{ fontSize: 14, fontWeight: '500' },
});