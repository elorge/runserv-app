// mobile/src/screens/Auth/AddPhoneScreen.js
// People who signed up with Google add and verify a phone number before using the app
// (drivers and riders need to be able to call each other).
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { authAPI } from '../../services/api';
import { BrandMark, Glow, AuthHead, PrimaryButton } from '../../components/auth/AuthKit';

import { useTranslation } from 'react-i18next';
// onClose is given when this is opened from the "Verify your phone number" pop-up: then there is a "Not now" button instead of Sign out.
export default function AddPhoneScreen({ onClose } = {}) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { user, updateUser, logout } = useAuth();
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState(onClose ? (user?.phone || '') : '');
  const [code, setCode] = useState('');
  const [session, setSession] = useState(null);     // { tempToken, phoneToken, maskedContact }
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const r = await authAPI.requestPhone({ phone: phone.trim(), countryCode: user?.countryCode });
      // While SMS is off the server just saves the number (unverified): no code step.
      if (r.data?.saved) { await updateUser({ phone: r.data.user.phone, phoneVerifiedAt: null }); if (onClose) onClose(); return; }
      setSession(r.data);
    }
    catch (e) { Alert.alert(t('ui.AddPhoneScreen.couldNotSendTheCode'), e?.response?.data?.message ?? e?.message ?? 'Check the number and try again.'); }
    finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true);
    try { const r = await authAPI.verifyPhone({ code: code.trim(), tempToken: session.tempToken, phoneToken: session.phoneToken }); await updateUser({ phone: r.data.user.phone, phoneVerifiedAt: r.data.user.phoneVerifiedAt || new Date().toISOString() }); if (onClose) onClose(); }
    catch (e) { Alert.alert(t('ui.AddPhoneScreen.wrongCode'), e?.response?.data?.message ?? 'Check the code and try again.'); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={[st.root, { backgroundColor: theme.background, paddingTop: insets.top + 40 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Glow theme={theme} />
      <BrandMark size={60} />
      <AuthHead theme={theme} eyebrow={session ? 'Verification' : 'Almost there'}
        title={session ? 'Enter the code' : 'Add your phone number'}
        sub={session ? `We sent a 6-digit code to ${session.maskedContact}.` : 'Drivers and delivery partners call you about pick-ups, so we need a number that reaches you.'} />

      {!session ? (
        <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="e.g. 0801 234 5678" placeholderTextColor={theme.hint} autoFocus
          style={[st.input, { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} />
      ) : (
        <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} placeholder="••••••" placeholderTextColor={theme.hint} autoFocus
          style={[st.input, st.code, { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} />
      )}

      <PrimaryButton theme={theme} onPress={session ? verify : send} busy={busy}
        disabled={session ? code.length < 4 : phone.trim().length < 7} label={session ? 'Verify' : 'Send code'} />
      {session && <TouchableOpacity onPress={() => { setSession(null); setCode(''); }}><Text style={[st.link, { color: theme.accent }]}>{t('ui.AddPhoneScreen.useADifferentNumber')}</Text></TouchableOpacity>}
      {onClose
        ? <TouchableOpacity onPress={onClose} style={{ marginTop: 28 }}><Text style={[st.link, { color: theme.hint }]}>{t('verifyPhone.notNow', 'Not now')}</Text></TouchableOpacity>
        : <TouchableOpacity onPress={logout} style={{ marginTop: 28 }}><Text style={[st.link, { color: theme.hint }]}>{t('ui.AddPhoneScreen.signOut')}</Text></TouchableOpacity>}
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24, alignItems: 'stretch' },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 18 },
  h1: { fontSize: 24, fontWeight: '800', textAlign: 'center' }, p: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8, marginBottom: 26 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, fontSize: 17, marginBottom: 16 },
  code: { textAlign: 'center', letterSpacing: 8, fontSize: 24, fontWeight: '700' },
  btn: { borderRadius: 14, paddingVertical: 15, alignItems: 'center' }, btnTxt: { fontSize: 16, fontWeight: '700' },
  link: { textAlign: 'center', marginTop: 16, fontSize: 14, fontWeight: '600' },
});
