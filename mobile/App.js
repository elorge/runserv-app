// mobile/App.js
import React, { useEffect, useCallback, useState } from 'react';
import { startMapConfig } from './src/services/mapConfig';
import { Platform, View, StyleSheet, AppState } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { setupNotificationListeners } from './src/utils/notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import PinHost from './src/components/pin/PinHost';
import { AuthProvider }     from './src/context/AuthContext';
import { CurrencyProvider } from './src/context/CurrencyContext';
import { CountryConfigProvider } from './src/context/CountryConfigContext';
import { LocationProvider } from './src/context/LocationContext';
import { RideProvider }     from './src/context/RideContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import AppNavigator         from './src/navigation/AppNavigator';
import ActiveTripManager    from './src/components/ActiveTripManager';
import ErrorBoundary        from './src/components/ErrorBoundary';
import socketService        from './src/services/socket';
import { initI18n }         from './src/i18n';

// Keep splash visible until we explicitly hide it
SplashScreen.preventAutoHideAsync().catch(() => {});

// ── Inner shell — has access to ThemeContext ──────────────────────────────────
function AppShell({ onLayout }) {
  const { theme, mode } = useTheme();
  const navRef = useNavigationContainerRef();

  // Foreground alerts, token refresh and tap-to-open. On a cold start the signed-in screens may not be mounted yet, so retry briefly.
  useEffect(() => setupNotificationListeners((name, params) => {
    let tries = 0;
    const go = () => {
      if (navRef.isReady()) { try { navRef.navigate(name, params); return; } catch { /* retry */ } }
      if (++tries < 10) setTimeout(go, 500);
    };
    go();
  }), [navRef]);

  return (
    <NavigationContainer ref={navRef}>
      <View
        style={[styles.root, { backgroundColor: theme.background }]}
        onLayout={onLayout}
      >
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <AppNavigator />
      </View>
    </NavigationContainer>
  );
}

// ── Root component ─────────────────────────────────────────────────────────────
export default function App() {
  const [appIsReady, setAppIsReady] = useState(false);

  useEffect(() => {
    async function prepare() {
      try {
        await initI18n();
        startMapConfig(); // M14: map provider settings (non-blocking)
        // Android notification channel; the backend sends to PUSH_ANDROID_CHANNEL_ID (default runserv_default).
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('runserv_default', { name: 'Runserv', importance: Notifications.AndroidImportance.HIGH }).catch(() => {});
        }
        await new Promise(resolve => setTimeout(resolve, 300));
      } catch (e) {
        console.warn('[App] prepare error:', e);
      } finally {
        setAppIsReady(true);
      }
    }
    prepare();
  }, []);

  useEffect(() => {

    const sub = AppState.addEventListener('change', (state) => {

      if (state === 'active') {

        socketService.handleAppForeground();

      }

    });

    return () => sub.remove();

  }, []);

  const onLayoutRootView = useCallback(async () => {
    if (appIsReady) {
      try {
        await SplashScreen.hideAsync();
      } catch {
        // Already hidden on hot-reload — safe to ignore
      }
    }
  }, [appIsReady]);

  if (!appIsReady) {
    return <View style={styles.splash} />;
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <CurrencyProvider>
              {/* Sits inside CurrencyProvider because both read the same
                  auth token, and payment screens want currency + methods
                  resolved together. */}
              <CountryConfigProvider>
                <RideProvider>
                  <LocationProvider>
                    <AppShell onLayout={onLayoutRootView} />
                    <ActiveTripManager />
                    <PinHost />
                  </LocationProvider>
                </RideProvider>
              </CountryConfigProvider>
            </CurrencyProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: '#111111' },
  root:   { flex: 1 },
});