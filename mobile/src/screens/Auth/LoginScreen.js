// mobile/src/screens/Auth/LoginScreen.js
// ── Premium Glass Edition • Onyx Theme • Compact Fit-All ─────────────────────
import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, KeyboardAvoidingView, Platform, ScrollView,
  Animated, Dimensions, StatusBar, Image, Modal,
} from 'react-native';
import { LinearGradient }  from 'expo-linear-gradient';
import { Ionicons }        from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth }         from '../../context/AuthContext';
import { useTheme }        from '../../context/ThemeContext';
import PoweredBy from '../../components/PoweredBy';
import { useTranslation }  from 'react-i18next';
import { useBiometric }    from '../../hooks/useBiometric';
import PinPad from '../../components/pin/PinPad';
import { useLoginPinOn, getDeviceCredential, storeDeviceCredential, markLoginPinOff } from '../../utils/pinDevice';
import { BrandMark, Glow, AuthHead, HeroCard, PrimaryButton } from '../../components/auth/AuthKit';
import { authAPI }         from '../../services/api';
import GoogleSignInButton  from '../../components/GoogleSignInButton';
import { clearPendingEarnRole } from '../../services/earnerSignup';

const { width, height } = Dimensions.get('window');
const LOGO = require('../../../assets/runserv_dark.png');

// ─── Responsive breakpoints ───────────────────────────────────────────────────
const TINY   = height < 650;
const SMALL  = height < 720;
const MEDIUM = height < 820;

const rs = (size, min) => {
  const scaled = Math.round(size * (height / 812));
  return min !== undefined ? Math.max(scaled, min) : scaled;
};

const G = {
  card:   (mode) => mode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.80)',
  border: (mode) => mode === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
};

// ── Float Input ───────────────────────────────────────────────────────────────
const INPUT_H = TINY ? 48 : SMALL ? 52 : MEDIUM ? 56 : 60;

const FloatInput = ({ label, iconName, value, onChangeText, keyboardType, secureTextEntry }) => {
  const { theme, mode } = useTheme();
  const [focused, setFocused] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const labelY  = useRef(new Animated.Value(value ? 1 : 0)).current;
  const borderA = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(labelY,  { toValue: focused || value ? 1 : 0, duration: 180, useNativeDriver: false }),
      Animated.timing(borderA, { toValue: focused ? 1 : 0,          duration: 200, useNativeDriver: false }),
    ]).start();
  }, [focused, value]);

  const labelTop  = labelY.interpolate({ inputRange: [0, 1], outputRange: [INPUT_H * 0.28, 5] });
  const fSize     = labelY.interpolate({ inputRange: [0, 1], outputRange: [14, 10] });
  const lColor    = labelY.interpolate({ inputRange: [0, 1], outputRange: [theme.hint, mode === 'dark' ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)'] });
  const borderCol = borderA.interpolate({ inputRange: [0, 1], outputRange: [G.border(mode), mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.20)'] });

  return (
    <Animated.View style={[fi.box, { height: INPUT_H, backgroundColor: G.card(mode), borderColor: borderCol }]}>
      <LinearGradient
        colors={mode === 'dark'
          ? ['rgba(255,255,255,0.04)', 'rgba(255,255,255,0.02)']
          : ['rgba(255,255,255,0.9)',  'rgba(255,255,255,0.75)']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Ionicons
        name={iconName} size={15}
        color={focused ? (mode === 'dark' ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.5)') : theme.hint}
        style={fi.icon}
      />
      <View style={{ flex: 1 }}>
        <Animated.Text style={[fi.label, { top: labelTop, fontSize: fSize, color: lColor }]}>{label}</Animated.Text>
        <TextInput
          style={[fi.text, { color: theme.foreground, paddingTop: INPUT_H * 0.38, paddingBottom: 4 }]}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType={keyboardType || 'default'}
          autoCapitalize="none"
          secureTextEntry={secureTextEntry && !showPwd}
          placeholder=" "
          placeholderTextColor="transparent"
        />
      </View>
      {secureTextEntry && (
        <TouchableOpacity onPress={() => setShowPwd(p => !p)} style={fi.eye}>
          <Ionicons name={showPwd ? 'eye-off-outline' : 'eye-outline'} size={15} color={theme.hint} />
        </TouchableOpacity>
      )}
    </Animated.View>
  );
};

const fi = StyleSheet.create({
  box:   { flexDirection: 'row', alignItems: 'center', borderRadius: 13, borderWidth: 1.5, marginBottom: SMALL ? 8 : 10, paddingHorizontal: 13, overflow: 'hidden' },
  icon:  { marginRight: 9 },
  label: { position: 'absolute', left: 0 },
  text:  { fontSize: 14, fontWeight: '400' },
  eye:   { padding: 6, marginLeft: 4 },
});

// ─────────────────────────────────────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────────────────────────────────────
export default function LoginScreen({ navigation }) {
  const { theme, mode }                   = useTheme();
  const { login, loginWithGoogle, biometricLogin, pinLogin }         = useAuth();
  const pinOn = useLoginPinOn();
  const [pinOpen, setPinOpen] = useState(false);
  const [pinErr, setPinErr] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinReset, setPinReset] = useState(0);
  const { t }                             = useTranslation();
  const insets                            = useSafeAreaInsets();
  const darkMode                          = mode === 'dark';

  const {
    isAvailable: bioAvailable,
    isEnabled:   bioEnabled,
    biometricType,
    authenticate,
    getSecureToken,
    updateSecureToken,
    enable:  enableBiometric,
    disable: disableBiometric,
  } = useBiometric();

  const [email,      setEmail]      = useState('');
  const [password,   setPassword]   = useState('');
  const [loading,    setLoading]    = useState(false);
  const [bioLoading, setBioLoading] = useState(false);

  const submitLockRef = useRef(false);

  // ── ADDED: verification banner state ─────────────────────────────────────
  const [verificationBlocked, setVerificationBlocked] = useState(false);
  const [resendLoading,        setResendLoading]       = useState(false);
  const [resendCooldown,       setResendCooldown]      = useState(0);
  const [blockedEmail,         setBlockedEmail]        = useState('');

  // Entrance animations
  const hdrO  = useRef(new Animated.Value(0)).current;
  const hdrY  = useRef(new Animated.Value(-24)).current;
  const illoO = useRef(new Animated.Value(0)).current;
  const illoS = useRef(new Animated.Value(0.94)).current;
  const frmO  = useRef(new Animated.Value(0)).current;
  const frmY  = useRef(new Animated.Value(24)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(hdrO,  { toValue: 1, duration: 600,             useNativeDriver: true }),
      Animated.timing(hdrY,  { toValue: 0, duration: 600,             useNativeDriver: true }),
      Animated.timing(illoO, { toValue: 1, duration: 700, delay: 80,  useNativeDriver: true }),
      Animated.spring(illoS, { toValue: 1,                delay: 80,  tension: 60, friction: 10, useNativeDriver: true }),
      Animated.timing(frmO,  { toValue: 1, duration: 600, delay: 200, useNativeDriver: true }),
      Animated.timing(frmY,  { toValue: 0, duration: 600, delay: 200, useNativeDriver: true }),
    ]).start();
  }, []);

  // ── ADDED: cooldown ticker ────────────────────────────────────────────────
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

// ── Login handler — UPDATED to catch verification block + prevent double-submit ──
  const handleGoogle = async (idToken) => {
    setLoading(true);
    await clearPendingEarnRole();   // signing in here is not the "register as a driver" flow

    const res = await loginWithGoogle(idToken);
    setLoading(false);
    if (!res.success) Alert.alert(t('login.loginFailedTitle'), res.message);
  };

  const handleLogin = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;

    if (!email.trim() || !password) {
      Alert.alert(t('login.missingFieldsTitle'), t('login.missingFieldsBody'));
      submitLockRef.current = false;
      return;
    }

    clearPendingEarnRole();   // a password sign-in is never the "register as a driver with Google" flow
    // Reset banner on every fresh attempt
    setVerificationBlocked(false);
    setLoading(true);

    try {
      const res = await login({ email: email.trim(), password });
      setLoading(false);

      if (!res.success) {
        if (
          res.message?.toLowerCase().includes('verify your email') ||
          res.message?.toLowerCase().includes('verification')
        ) {
          setBlockedEmail(email.trim());
          setVerificationBlocked(true);
          return;
        }
        Alert.alert(t('login.loginFailedTitle'), res.message ?? t('login.loginFailedBody'));
        return;
      }

      if (res.requiresOtp) {
        navigation.navigate('OtpVerification', {
          tempToken:     res.tempToken,
          method:        res.method,
          maskedContact: res.maskedContact,
        });
        return;
      }

      if (bioAvailable && !bioEnabled && res.token) {
        Alert.alert(
          `Enable ${bioLabel} Login?`,
          t('ui.LoginScreen.signInFasterNextTime'),
          [
            { text: t('ui.LoginScreen.notNow'), style: 'cancel' },
            { text: t('ui.LoginScreen.enable'), onPress: async () => { const ok = await enableBiometric(); if (!ok) Alert.alert(t('login.biometricEnableFailedTitle', { defaultValue: 'Could not turn it on' }), t('login.biometricEnableFailedBody', { defaultValue: 'Please try again from Profile, under security.' })); } },
          ]
        );
      }
    } finally {
      submitLockRef.current = false;
    }
  };

  // ── ADDED: resend verification handler ───────────────────────────────────
  const handleResendVerification = async () => {
    if (resendCooldown > 0 || resendLoading) return;
    setResendLoading(true);
    try {
      await authAPI.resendVerification(blockedEmail);
      setResendCooldown(60);
      Alert.alert(
        t('ui.LoginScreen.emailSent'),
        `A new verification link has been sent to ${blockedEmail}. Check your inbox.`
      );
    } catch (err) {
      Alert.alert(
        t('ui.LoginScreen.couldNotSend'),
        err?.message ?? 'Please try again later.'
      );
    } finally {
      setResendLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    if (bioLoading) return;
    const verified = await authenticate();
    if (!verified) return;
    setBioLoading(true);
    const credential = await getSecureToken();
    if (!credential) {
      setBioLoading(false);
      Alert.alert(t('login.setupRequiredTitle'), t('login.setupRequiredBody'));
      return;
    }
    const res = await biometricLogin(credential);
    setBioLoading(false);
    if (res.success) { await updateSecureToken(res.biometricToken); return; }   // keep the renewed credential
    if (res.invalid) {
      // The server no longer accepts it (password changed, signed out everywhere, switched off elsewhere): back to the password.
      await disableBiometric();
      Alert.alert(t('login.sessionExpiredTitle'), res.message || t('login.sessionExpiredBody'));
    } else {
      // No network or a server hiccup: say so and leave fingerprint sign-in switched on.
      Alert.alert(t('login.biometricFailedTitle', { defaultValue: 'Could not sign in' }), res.message);
    }
  };

  const handlePinLogin = async (pin) => {
    setPinBusy(true); setPinErr('');
    const credential = await getDeviceCredential();
    if (!credential) { setPinBusy(false); setPinOpen(false); await markLoginPinOff(); Alert.alert(t('login.setupRequiredTitle'), t('login.setupRequiredBody')); return; }
    const res = await pinLogin(credential, pin);
    setPinBusy(false);
    if (res.success) { await storeDeviceCredential(res.biometricToken); setPinOpen(false); return; }
    if (res.invalid) { setPinOpen(false); await markLoginPinOff(); Alert.alert(t('login.sessionExpiredTitle'), res.message || t('login.sessionExpiredBody')); return; }
    setPinErr(res.message); setPinReset((n) => n + 1);
  };

  const bioLabel = biometricType === 'faceid' ? 'Face ID' : biometricType === 'iris' ? 'Iris' : 'Fingerprint';
  const bioIcon  = biometricType === 'faceid' ? 'scan-outline' : 'finger-print-outline';

  // ── Responsive sizing ─────────────────────────────────────────────────────
  const H_PAD    = SMALL ? 24 : 28;
  const LOGO_SZ  = TINY ? 52 : SMALL ? 58 : 66;
  const LOGO_R   = TINY ? 14 : SMALL ? 16 : 18;
  const LOGO_IMG = TINY ? { width: 38, height: 26 } : SMALL ? { width: 44, height: 30 } : { width: 50, height: 34 };
  const BTN_H    = TINY ? 44 : SMALL ? 48 : 52;

  const illoWidth  = width - H_PAD * 2;
  const illoHeight = TINY ? 0 : Math.round(illoWidth * (SMALL ? 0.42 : MEDIUM ? 0.50 : 0.56));
  const showIllo   = !TINY && illoHeight > 60;

  const topPad = Math.max(insets.top, TINY ? 12 : SMALL ? 16 : 20);
  const botPad = Math.max(insets.bottom, 8);

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={darkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />

      <Glow theme={theme} />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0}
      >
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingHorizontal: H_PAD, paddingTop: topPad, paddingBottom: botPad + 12 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >

          {/* ── Header ──────────────────────────────────────────────────── */}
          <Animated.View style={{ opacity: hdrO, transform: [{ translateY: hdrY }] }}>
            <BrandMark size={LOGO_SZ} />
            <AuthHead theme={theme} eyebrow={t('login.welcomeBack')} title={t('login.signIn')} sub={t('login.subtitle')} />
          </Animated.View>

          {/* Brand photo (customer / driver follows the app) */}
          {!TINY && <HeroCard theme={theme} />}

          {/* ── Form ─────────────────────────────────────────────────────── */}
          <Animated.View style={{ opacity: frmO, transform: [{ translateY: frmY }] }}>

            <FloatInput label={t('ui.LoginScreen.email')}    iconName="mail-outline"        value={email}    onChangeText={setEmail}    keyboardType="email-address" />
            <FloatInput label={t('ui.LoginScreen.password')} iconName="lock-closed-outline" value={password} onChangeText={setPassword} secureTextEntry />

            {/* Forgot password */}
            <TouchableOpacity
              style={[s.forgot, { marginBottom: TINY ? 14 : SMALL ? 18 : 22 }]}
              onPress={() => navigation.navigate('ForgotPassword')}
            >
              <Text style={[s.forgotTxt, { color: theme.hint, fontSize: TINY ? 11 : 12 }]}>{t('login.forgotPassword')}</Text>
            </TouchableOpacity>

            {/* ── ADDED: Email verification banner ─────────────────────── */}
            {verificationBlocked && (
              <View style={[
                vb.banner,
                {
                  backgroundColor: darkMode ? 'rgba(245,158,11,0.12)' : 'rgba(245,158,11,0.10)',
                  borderColor:     darkMode ? 'rgba(245,158,11,0.35)' : 'rgba(245,158,11,0.40)',
                  marginBottom:    SMALL ? 14 : 18,
                },
              ]}>
                <Ionicons name="mail-unread-outline" size={20} color="#F59E0B" style={{ marginTop: 2 }} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Text style={[vb.title, { color: darkMode ? '#FCD34D' : '#92400E' }]}>
                    {t('login.emailNotVerified')}
                  </Text>
                  <Text style={[vb.body, { color: darkMode ? 'rgba(252,211,77,0.80)' : 'rgba(146,64,14,0.80)' }]}>
                    {t('login.emailNotVerifiedBody')}
                  </Text>
                  <TouchableOpacity
                    style={[vb.resendBtn, { opacity: (resendLoading || resendCooldown > 0) ? 0.5 : 1 }]}
                    onPress={handleResendVerification}
                    disabled={resendLoading || resendCooldown > 0}
                    activeOpacity={0.75}
                  >
                    <Ionicons
                      name={resendLoading ? 'hourglass-outline' : 'send-outline'}
                      size={13}
                      color="#F59E0B"
                    />
                    <Text style={vb.resendTxt}>
                      {resendLoading
                        ? t('login.sendingEllipsis')
                        : resendCooldown > 0
                        ? t('login.resendIn', { seconds: resendCooldown })
                        : t('login.resendVerificationEmail')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Sign In */}
            <PrimaryButton theme={theme} onPress={handleLogin} busy={loading} disabled={bioLoading}
              label={loading ? t('login.signingInEllipsis') : t('login.signInButton')} style={{ marginBottom: 12 }} />

            <GoogleSignInButton onToken={handleGoogle} disabled={loading} theme={theme} mode={mode} />

            {/* Biometric */}
            {bioAvailable && bioEnabled && (
              <TouchableOpacity
                style={[
                  s.bioBtn,
                  { height: BTN_H, marginBottom: TINY ? 14 : 20, backgroundColor: G.card(mode), borderColor: G.border(mode), overflow: 'hidden' },
                  bioLoading && s.dimmed,
                ]}
                onPress={handleBiometricLogin}
                disabled={bioLoading || loading}
                activeOpacity={0.8}
              >
                <LinearGradient
                  colors={darkMode ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.88)', 'rgba(255,255,255,0.7)']}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <Ionicons name={bioLoading ? 'hourglass-outline' : bioIcon} size={18} color={theme.foreground} />
                <Text style={[s.bioTxt, { color: theme.foreground, fontSize: TINY ? 12 : 13 }]}>
                  {bioLoading ? t('login.verifyingEllipsis') : t('login.signInWith', { method: bioLabel })}
                </Text>
              </TouchableOpacity>
            )}

            {/* Login PIN */}
            {pinOn && (
              <TouchableOpacity
                style={[s.bioBtn, { height: BTN_H, marginBottom: TINY ? 14 : 20, backgroundColor: G.card(mode), borderColor: G.border(mode) }]}
                onPress={() => { setPinErr(''); setPinReset((n) => n + 1); setPinOpen(true); }}
                disabled={loading}
                activeOpacity={0.8}
              >
                <Ionicons name="keypad-outline" size={18} color={theme.foreground} />
                <Text style={[s.bioTxt, { color: theme.foreground, fontSize: TINY ? 12 : 13 }]}>{t('pin.signInWithPin', { defaultValue: 'Sign in with PIN' })}</Text>
              </TouchableOpacity>
            )}
            <Modal visible={pinOpen} transparent animationType="slide" onRequestClose={() => setPinOpen(false)}>
              <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <View style={{ backgroundColor: theme.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 36, alignItems: 'center' }}>
                  <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800', marginBottom: 6 }}>{t('pin.signInTitle', { defaultValue: 'Enter your PIN' })}</Text>
                  <Text style={{ color: pinErr ? '#E05555' : theme.hint, fontSize: 14, marginBottom: 20, textAlign: 'center' }}>{pinErr || t('pin.lockSub', { defaultValue: 'Enter your 6-digit PIN to continue' })}</Text>
                  <PinPad length={6} resetKey={pinReset} disabled={pinBusy} error={!!pinErr} onComplete={handlePinLogin} />
                  <TouchableOpacity onPress={() => setPinOpen(false)} style={{ paddingVertical: 14 }}><Text style={{ color: theme.hint }}>{t('pin.usePasswordInstead', { defaultValue: 'Use email and password instead' })}</Text></TouchableOpacity>
                </View>
              </View>
            </Modal>

            {/* Divider */}
            {(!bioAvailable || !bioEnabled) && (
              <View style={[s.divRow, { marginVertical: TINY ? 10 : 14 }]}>
                <View style={[s.divLine, { backgroundColor: G.border(mode) }]} />
                <Text style={[s.divTxt, { color: theme.hint }]}>{t('login.or')}</Text>
                <View style={[s.divLine, { backgroundColor: G.border(mode) }]} />
              </View>
            )}
            {bioAvailable && bioEnabled && (
              <View style={[s.divRow, { marginBottom: TINY ? 10 : 14, marginTop: 0 }]}>
                <View style={[s.divLine, { backgroundColor: G.border(mode) }]} />
                <Text style={[s.divTxt, { color: theme.hint }]}>{t('login.or')}</Text>
                <View style={[s.divLine, { backgroundColor: G.border(mode) }]} />
              </View>
            )}

            {/* Register */}
            <TouchableOpacity
              style={[
                s.regBtn,
                { height: BTN_H, backgroundColor: G.card(mode), borderColor: G.border(mode), overflow: 'hidden' },
              ]}
              onPress={() => navigation.navigate('Register')}
            >
              <LinearGradient
                colors={darkMode ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.88)', 'rgba(255,255,255,0.7)']}
                start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <Text style={[s.regTxt, { color: theme.hint, fontSize: TINY ? 12 : 13 }]}>
                {t('login.newToApp')}{'  '}
                <Text style={[s.regBold, { color: theme.foreground }]}>{t('login.createAccount')}</Text>
              </Text>
            </TouchableOpacity>

            <PoweredBy style={{ marginTop: 18 }} />

          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:  { flex: 1 },
  orb1:  { position: 'absolute', width: width * 1.3, height: width * 1.3, borderRadius: width * 0.65, top: -width * 0.8, alignSelf: 'center' },
  orb2:  { position: 'absolute', width: width * 0.7, height: width * 0.7, borderRadius: width * 0.35, bottom: -width * 0.2, left: -width * 0.1 },
  scroll: { flexGrow: 1 },

  header:       { marginBottom: TINY ? 14 : SMALL ? 18 : 22 },
  logoBadge:    { justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#E5E5E5', borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.10, shadowRadius: 12, elevation: 5 },
  pillTitleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  pill:         { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start' },
  pillDot:      { width: 5, height: 5, borderRadius: 3 },
  eyebrow:      { fontSize: 9, letterSpacing: 3.5, fontWeight: '800' },
  title:        { fontWeight: '900', letterSpacing: -0.8 },
  subtitle:     { fontWeight: '300' },

  illoWrap: { borderRadius: 18, borderWidth: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },

  forgot:    { alignSelf: 'flex-end' },
  forgotTxt: { fontWeight: '500' },

  signBtn:    { borderRadius: 14, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, overflow: 'hidden' },
  shimmer:    { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
  dimmed:     { opacity: 0.5 },
  signBtnTxt: { fontWeight: '800', letterSpacing: 0.3 },

  bioBtn: { borderRadius: 14, borderWidth: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 9 },
  bioTxt: { fontWeight: '700' },

  divRow:  { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divLine: { flex: 1, height: 1 },
  divTxt:  { fontSize: 12 },

  regBtn:  { borderRadius: 14, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  regTxt:  {},
  regBold: { fontWeight: '700' },
});

// ── ADDED: verification banner styles ─────────────────────────────────────────
const vb = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
  },
  body: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '400',
  },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
  resendTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F59E0B',
  },
});