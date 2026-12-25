// mobile/src/navigation/AppNavigator.js
import React, { useState, useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { createStackNavigator } from '@react-navigation/stack';
import * as Location from 'expo-location';
import { useAuth }  from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

import AuthNavigator     from './AuthNavigator';
import CustomerNavigator from './CustomerNavigator';
import DriverNavigator   from './DriverNavigator';
import PartnerNavigator  from './PartnerNavigator';
import BiometricLockScreen      from '../screens/Auth/BiometricLockScreen';
import { useActiveTripState } from '../hooks/useActiveTrip';
import { useAppLockWatcher } from '../hooks/useInactivityLogout';
import LocationPermissionScreen from '../screens/Auth/LocationPermissionScreen';
import { settingsAPI } from '../services/api';
import MaintenanceGate from '../components/MaintenanceGate';
import VerifyPhonePrompt from '../components/VerifyPhonePrompt';
import AddPhoneScreen           from '../screens/Auth/AddPhoneScreen';
import WrongAppScreen           from '../screens/Auth/WrongAppScreen';
import FinishEarnerSignupScreen from '../screens/Auth/FinishEarnerSignupScreen';
import { APP_VARIANT, roleAllowed } from '../config/variant';
import { gateFor, getPendingEarnRole } from '../services/earnerSignup';

import { useTranslation } from 'react-i18next';
const Stack = createStackNavigator();

const LoadingScreen = () => {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <View style={[styles.loading, { backgroundColor: theme.background }]}>
      <ActivityIndicator size="large" color={theme.accent} />
      <Text style={[styles.loadingTxt, { color: theme.hint }]}>{t('ui.AppNavigator.loading')}</Text>
    </View>
  );
};

// ─── Root screen that handles everything ─────────────────────────────────────
const RootScreen = () => {
  const { user, loading, biometricLocked } = useAuth();
  const { active: tripActive } = useActiveTripState();
  useAppLockWatcher(user && user.role !== 'CUSTOMER');   // drivers and couriers lock too (the rider app does it from its Home screen)
  const { loaded: themeLoaded }            = useTheme();
  const [locationGranted, setLocationGranted] = useState(null); // null = loading
  // Driver app only: the role a rider picked on Register before "Sign up with Google" (undefined = not read yet, null = none).
  const [pendingRole, setPendingRole] = useState(undefined);
  const needsPendingRole = APP_VARIANT.id === 'driver' && user?.role === 'CUSTOMER';
  useEffect(() => {
    if (!needsPendingRole) { setPendingRole(undefined); return undefined; }
    let alive = true;
    getPendingEarnRole().then((r) => { if (alive) setPendingRole(r); });
    return () => { alive = false; };
  }, [needsPendingRole, user?.id]);

  // Does the server want a verified phone number? (false while SMS is off.) Unknown = do not block.
  const [phoneRequired, setPhoneRequired] = useState(false);
  const needsPhoneCheck = Boolean(user && (user.role === 'CUSTOMER' || user.role === 'DRIVER' || user.role === 'DELIVERY_PARTNER') && !user.phoneVerifiedAt);
  useEffect(() => {
    if (!needsPhoneCheck) return undefined;
    let alive = true;
    settingsAPI.getSignupConfig().then((r) => { if (alive) setPhoneRequired(r?.data?.phoneRequired === true); }).catch(() => {});
    return () => { alive = false; };
  }, [needsPhoneCheck, user?.id]);

  useEffect(() => {
    checkLocationPermission();
  }, []);

  const checkLocationPermission = async () => {
    try {
      // First check if the device's location services are switched on at all
      const servicesOn = await Location.hasServicesEnabledAsync();
      if (!servicesOn) {
        setLocationGranted(false);
        return;
      }
      // Then check if the app has been granted permission
      const { status } = await Location.getForegroundPermissionsAsync();
      setLocationGranted(status === 'granted');
    } catch {
      setLocationGranted(false);
    }
  };

  // 1. Wait for auth + theme to load
  if (loading || !themeLoaded) return <LoadingScreen />;

  // 2. Biometric lock gate (only while logged in)
  // During an active trip the app is NOT replaced: the trip screen stays mounted (tracking, sockets) with the unlock pad on top.
  if (user && biometricLocked && !tripActive) return <BiometricLockScreen />;

  // 3. Not logged in → auth flow
  if (!user) return <AuthNavigator />;

  // 3a. Which first screen does this person need? (see gateFor for the order and the reasons)
  //   * Signed up with Google, no phone yet → add and verify a phone number first (drivers call riders). This comes BEFORE the
  //     wrong-app check so a new Google sign-up in the Driver app can apply to drive.
  //   * Driver app, a rider who picked Driver/Courier on Register → apply for that role now.
  //   * Signed in to the wrong one of the two apps (rider in the Driver app, or the reverse) → explain, offer sign-out.
  const gate = gateFor({ user, isDriverApp: APP_VARIANT.id === 'driver', roleAllowedHere: roleAllowed(APP_VARIANT, user.role), pendingRole, phoneRequired });
  if (gate === 'phone')  return <AddPhoneScreen />;
  if (gate === 'wait')   return <LoadingScreen />;
  if (gate === 'finish') return <FinishEarnerSignupScreen role={pendingRole} onDone={() => setPendingRole(null)} />;
  if (gate === 'wrong')  return <WrongAppScreen />;

  // 4. Still checking location permission
  if (locationGranted === null) return <LoadingScreen />;

  // 5. Location not granted → show custom gate (explain + enable)
  if (!locationGranted) {
    return (
      <LocationPermissionScreen
        onRequest={(granted) => {
          if (granted) setLocationGranted(true);
          // else: stays false, screen shows the "denied" state internally
        }}
        onSkip={() => setLocationGranted('skipped')}
      />
    );
  }

  // 6. Everything good (or user explicitly continued without location) → role navigator
  const home = user.role === 'CUSTOMER' ? <CustomerNavigator /> : user.role === 'DRIVER' ? <DriverNavigator /> : <PartnerNavigator />;
  // SMS is on and this person's number is not verified yet: a pop-up (with "Later") asks them to verify it.
  const askToVerify = phoneRequired && !!user.phone && !user.phoneVerifiedAt;
  return (<>{home}{askToVerify && <VerifyPhonePrompt />}{biometricLocked && tripActive && <View style={StyleSheet.absoluteFill}><BiometricLockScreen overlay /></View>}</>);
};

// ── Minimal Stack ─────────────────────────────────────────────────────────────
const AppNavigator = () => (
  <View style={{ flex: 1 }}>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Root" component={RootScreen} />
    </Stack.Navigator>
    <MaintenanceGate />
  </View>
);

const styles = StyleSheet.create({
  loading:    { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingTxt: { marginTop: 12, fontSize: 15, fontWeight: '500' },
});

export default AppNavigator;