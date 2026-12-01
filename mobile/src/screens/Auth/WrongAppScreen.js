// Shown when someone signs in to the wrong one of the two Runserv apps (a rider in the Driver app, or the reverse).
// Uses the shared auth kit and the brand photos already in the app, so it matches Login / Register / the guest screens.
import React from 'react';
import { View, Text, Linking, ScrollView, StyleSheet, StatusBar } from 'react-native';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { APP_VARIANT } from '../../config/variant';
import { BrandMark, Glow, AuthHead, HeroCard, PrimaryButton, GhostButton } from '../../components/auth/AuthKit';

// Store links come from the build config so they can differ per app; absent = the button is simply hidden.
function otherAppStoreUrl() {
  const links = Constants.expoConfig?.extra?.otherAppLinks || {};
  const url = Platform.OS === 'ios' ? links.ios : links.android;
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null;
}

const WrongAppScreen = () => {
  const { logout } = useAuth();
  const { theme, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const store = otherAppStoreUrl();
  const isDriverApp = APP_VARIANT.id === 'driver';
  const otherVariant = isDriverApp ? 'customer' : 'driver';

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <Glow theme={theme} />
      <ScrollView contentContainerStyle={[s.scroll, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <BrandMark size={56} />
        <AuthHead theme={theme} eyebrow="Wrong app"
          title={`This is the ${APP_VARIANT.appName} app`}
          sub={`Your account is set up for ${isDriverApp ? 'riding and sending packages' : 'driving or delivering'}. Use the “${APP_VARIANT.otherApp}” app with the same email and password.`} />
        <HeroCard theme={theme} variant={otherVariant} />
        {!!store && <PrimaryButton theme={theme} label={`Get ${APP_VARIANT.otherApp}`} icon="open-outline" onPress={() => Linking.openURL(store).catch(() => {})} style={{ marginBottom: 12 }} />}
        <GhostButton theme={theme} onPress={logout}>
          <Text style={[s.signOut, { color: theme.foreground }]}>Sign out</Text>
        </GhostButton>
      </ScrollView>
    </View>
  );
};

const s = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 24 },
  signOut: { fontSize: 15, fontWeight: '700' },
});
export default WrongAppScreen;
