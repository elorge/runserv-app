// mobile/src/screens/Auth/FinishEarnerSignupScreen.js
// Last step of "Sign up with Google" in the Driver app. The person picked Driver or Courier on Register, signed in with Google
// and added a phone number; now we apply them for that role (same account, POST /users/apply-to-earn) and let the navigator
// carry on to the driver or courier app, which opens the documents screen once.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { userAPI } from '../../services/api';
import { BrandMark, Glow, AuthHead, PrimaryButton, GhostButton } from '../../components/auth/AuthKit';
import { clearPendingEarnRole, markOpenDocuments } from '../../services/earnerSignup';

export default function FinishEarnerSignupScreen({ role, onDone }) {
  const { t } = useTranslation();
  const { theme, mode } = useTheme();
  const { updateUser, logout } = useAuth();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const running = useRef(false);

  const apply = useCallback(async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setError(null);
    try {
      const res = await userAPI.applyToEarn(role);
      const applied = res?.data?.role || role;
      await markOpenDocuments(applied);          // the home screen opens the documents screen once
      await clearPendingEarnRole();
      await updateUser({ role: applied });       // the navigator now shows the driver / courier app
      onDone?.();
    } catch (err) {
      setError(err?.message || (Array.isArray(err?.errors) && err.errors.map((e) => e.msg).join('\n')) || t('earnerSignup.failedBody'));
    } finally { running.current = false; setBusy(false); }
  }, [role, updateUser, onDone, t]);

  useEffect(() => { apply(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const roleName = role === 'DELIVERY_PARTNER' ? t('earnerSignup.courier') : t('earnerSignup.driver');
  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
      <Glow theme={theme} />
      <BrandMark size={60} />
      {error ? (
        <>
          <AuthHead theme={theme} eyebrow={t('earnerSignup.eyebrow')} title={t('earnerSignup.failedTitle')} sub={error} />
          <PrimaryButton theme={theme} label={t('earnerSignup.tryAgain')} icon="refresh" onPress={apply} busy={busy} />
          {/* Choose differently: drop the saved choice; the "Want to drive or deliver?" screen then lets them pick again. */}
          <GhostButton theme={theme} onPress={async () => { await clearPendingEarnRole(); onDone?.(); }} style={{ marginTop: 12 }}>
            <Text style={[s.ghost, { color: theme.foreground }]}>{t('earnerSignup.chooseAgain')}</Text>
          </GhostButton>
          <GhostButton theme={theme} onPress={logout} style={{ marginTop: 10 }}>
            <Text style={[s.ghost, { color: theme.hint }]}>{t('earnerSignup.signOut')}</Text>
          </GhostButton>
        </>
      ) : (
        <>
          <AuthHead theme={theme} eyebrow={t('earnerSignup.eyebrow')} title={t('earnerSignup.settingUpTitle', { role: roleName })} sub={t('earnerSignup.settingUpBody')} />
          <ActivityIndicator size="large" color={theme.accent} style={{ marginTop: 18 }} />
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  ghost: { fontSize: 15, fontWeight: '700' },
});
