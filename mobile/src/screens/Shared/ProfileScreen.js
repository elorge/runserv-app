// mobile/src/screens/Shared/ProfileScreen.js
import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView,
  Alert, StatusBar, Dimensions, Animated, ActivityIndicator,
  Platform, Switch, Modal, Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import PoweredBy from '../../components/PoweredBy';
import { useCurrency } from '../../context/CurrencyContext';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES, changeLanguage } from '../../i18n';
import { userAPI, driverAPI, partnerAPI, authAPI } from '../../services/api';
import { useBiometric } from '../../hooks/useBiometric';

import i18n from '../../i18n';
import { contentBottomPad } from '../../utils/layoutInsets';
const { width, height } = Dimensions.get('window');

// labelKey → i18n key (shared with the registration screen so both always read
// the same, translated, wording).
const ROLE_META = {
  CUSTOMER:         { labelKey: 'register.roleCustomerLabel', icon: 'person-outline'   },
  DRIVER:           { labelKey: 'register.roleDriverLabel',   icon: 'car-outline'      },
  DELIVERY_PARTNER: { labelKey: 'register.roleCourierLabel',  icon: 'bicycle-outline'  },
};

// ─── Avatar ───────────────────────────────────────────────────────────────────
const Avatar = ({ user, theme }) => {
  const hasPhoto = !!user?.profileImage;
  return (
    <View style={[av.ring, { borderColor: theme.accent + '40' }]}>
      {hasPhoto ? (
        <Image source={{ uri: user.profileImage }} style={av.photo} resizeMode="cover" />
      ) : (
        <View style={[av.circle, { backgroundColor: theme.accent + '18' }]}>
          <Text style={[av.initials, { color: theme.accent }]}>
            {user?.firstName?.[0]}{user?.lastName?.[0]}
          </Text>
        </View>
      )}
    </View>
  );
};
const av = StyleSheet.create({
  ring:     { width: 88, height: 88, borderRadius: 44, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center', marginBottom: 14, overflow: 'hidden' },
  photo:    { width: 85, height: 85, borderRadius: 42 },
  circle:   { width: 76, height: 76, borderRadius: 38, justifyContent: 'center', alignItems: 'center' },
  initials: { fontSize: 28, fontWeight: '800' },
});

// ─── InfoRow ──────────────────────────────────────────────────────────────────
const InfoRow = ({ icon, label, value, theme }) => (
  <View style={[ir.row, { borderBottomColor: theme.border }]}>
    <Ionicons name={icon} size={15} color={theme.hint} style={ir.icon} />
    <View style={{ flex: 1 }}>
      <Text style={[ir.label, { color: theme.hint }]}>{label}</Text>
      <Text style={[ir.value, { color: theme.foreground }]}>{value || '—'}</Text>
    </View>
  </View>
);
const ir = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, gap: 12 },
  icon:  { width: 20 },
  label: { fontSize: 10, fontWeight: '600', letterSpacing: 0.5, marginBottom: 3 },
  value: { fontSize: 14, fontWeight: '500' },
});

// ─── MenuItem ─────────────────────────────────────────────────────────────────
const MenuItem = ({ icon, label, onPress, danger, value, theme, last }) => {
  const color = danger ? '#E05555' : theme.foreground;
  return (
    <TouchableOpacity
      style={[mi.item, !last && { borderBottomWidth: 1, borderBottomColor: theme.border }]}
      onPress={onPress}
      activeOpacity={0.65}
    >
      <View style={[mi.iconWrap, { backgroundColor: (danger ? '#E05555' : theme.accent) + '14' }]}>
        <Ionicons name={icon} size={17} color={danger ? '#E05555' : theme.accent} />
      </View>
      <Text style={[mi.label, { color }]}>{label}</Text>
      <View style={mi.right}>
        {value && <Text style={[mi.value, { color: theme.muted }]}>{value}</Text>}
        <Ionicons name="chevron-forward" size={15} color={theme.hint} />
      </View>
    </TouchableOpacity>
  );
};
const mi = StyleSheet.create({
  item:    { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  iconWrap:{ width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  label:   { flex: 1, fontSize: 14, fontWeight: '500' },
  right:   { flexDirection: 'row', alignItems: 'center', gap: 6 },
  value:   { fontSize: 13, fontWeight: '600' },
});

// ─── ToggleRow ─────────────────────────────────────────────────────────────────
const ToggleRow = ({ icon, label, sublabel, value, onValueChange, theme, last, loading }) => (
  <View style={[tr.row, !last && { borderBottomWidth: 1, borderBottomColor: theme.border }]}>
    <View style={[tr.iconWrap, { backgroundColor: theme.accent + '14' }]}>
      <Ionicons name={icon} size={17} color={theme.accent} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={[tr.label, { color: theme.foreground }]}>{label}</Text>
      {sublabel ? <Text style={[tr.sublabel, { color: theme.hint }]}>{sublabel}</Text> : null}
    </View>
    {loading
      ? <ActivityIndicator size="small" color={theme.accent} />
      : (
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={{ false: theme.border, true: theme.accent + '88' }}
          thumbColor={value ? theme.accent : theme.hint}
          ios_backgroundColor={theme.border}
        />
      )
    }
  </View>
);
const tr = StyleSheet.create({
  row:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  iconWrap:{ width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  label:   { fontSize: 14, fontWeight: '500', marginBottom: 2 },
  sublabel:{ fontSize: 11, fontWeight: '400' },
});

// ─── DocBadge ─────────────────────────────────────────────────────────────────
const DocBadge = ({ label, uploaded, theme }) => {
  const color = uploaded ? theme.accent : theme.hint;
  return (
    <View style={[db.wrap, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <Ionicons name={uploaded ? 'checkmark-circle' : 'ellipse-outline'} size={14} color={color} />
      <Text style={[db.txt, { color }]}>{label}</Text>
    </View>
  );
};
const db = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  txt:  { fontSize: 11, fontWeight: '600' },
});

// ─── Section ──────────────────────────────────────────────────────────────────
const Section = ({ title, children, theme }) => (
  <View style={[sec.wrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
    {title && <Text style={[sec.title, { color: theme.hint }]}>{title}</Text>}
    {children}
  </View>
);
const sec = StyleSheet.create({
  wrap:  { borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, marginBottom: 14 },
  title: { fontSize: 10, fontWeight: '700', letterSpacing: 3, marginBottom: 6 },
});

// ─── MethodModal ─────────────────────────────────────────────────────────────
const MethodModal = ({ visible, onSelect, onDismiss, theme }) => (
  <Modal transparent visible={visible} animationType="fade" onRequestClose={onDismiss}>
    <TouchableOpacity style={mm.overlay} activeOpacity={1} onPress={onDismiss}>
      <View style={[mm.sheet, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
        <Text style={[mm.title, { color: theme.foreground }]}>{i18n.t('ui.ProfileScreen.chooseVerificationMethod')}</Text>
        <Text style={[mm.sub, { color: theme.hint }]}>{i18n.t('ui.ProfileScreen.anOtpWillBeSent')}</Text>

        {[
          { method: 'SMS',   icon: 'phone-portrait-outline', label: 'SMS',   desc: 'Code sent to your phone number' },
          { method: 'EMAIL', icon: 'mail-outline',           label: i18n.t('ui.ProfileScreen.email'), desc: 'Code sent to your email address' },
        ].map(({ method, icon, label, desc }) => (
          <TouchableOpacity
            key={method}
            style={[mm.option, { borderColor: theme.border }]}
            onPress={() => onSelect(method)}
            activeOpacity={0.7}
          >
            <View style={[mm.optIcon, { backgroundColor: theme.accent + '14' }]}>
              <Ionicons name={icon} size={20} color={theme.accent} />
            </View>
            <View>
              <Text style={[mm.optLabel, { color: theme.foreground }]}>{label}</Text>
              <Text style={[mm.optDesc, { color: theme.hint }]}>{desc}</Text>
            </View>
          </TouchableOpacity>
        ))}

        <TouchableOpacity onPress={onDismiss} style={mm.cancel}>
          <Text style={[mm.cancelTxt, { color: theme.hint }]}>{i18n.t('common.cancel')}</Text>
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  </Modal>
);
const mm = StyleSheet.create({
  overlay:  { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet:    { borderRadius: 20, borderWidth: 1, margin: 16, padding: 22 },
  title:    { fontSize: 17, fontWeight: '800', marginBottom: 6 },
  sub:      { fontSize: 13, marginBottom: 20 },
  option:   { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 10 },
  optIcon:  { width: 40, height: 40, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  optLabel: { fontSize: 15, fontWeight: '700' },
  optDesc:  { fontSize: 12, marginTop: 2 },
  cancel:   { alignItems: 'center', paddingVertical: 12 },
  cancelTxt:{ fontSize: 14, fontWeight: '600' },
});

// ─── RatingBreakdown ──────────────────────────────────────────────────────────
const RatingBreakdown = ({ stats, theme }) => {
  const { t } = useTranslation();
  const breakdown     = stats?.ratingBreakdown ?? {};
  const totalRatings  = stats?.totalRatings    ?? 0;
  const average       = Number(stats?.rating   ?? 0);
  const recentRatings = stats?.recentRatings   ?? [];

  if (totalRatings === 0) {
    return (
      <Section title={t('ui.ProfileScreen.yourRatings')} theme={theme}>
        <View style={rbd.empty}>
          <Ionicons name="star-outline" size={28} color={theme.hint} />
          <Text style={[rbd.emptyTxt, { color: theme.hint }]}>{t('ui.ProfileScreen.noRatingsYet')}</Text>
          <Text style={[rbd.emptySub, { color: theme.hint }]}>{t('ui.ProfileScreen.ratingsFromCustomersWillAppear')}</Text>
        </View>
      </Section>
    );
  }

  return (
    <Section title={t('ui.ProfileScreen.yourRatings')} theme={theme}>
      <View style={rbd.header}>
        <View style={rbd.scoreBlock}>
          <Text style={[rbd.bigScore, { color: theme.foreground }]}>{average.toFixed(1)}</Text>
          <View style={rbd.starRow}>
            {[1, 2, 3, 4, 5].map(s => (
              <Ionicons key={s} name={s <= Math.round(average) ? 'star' : 'star-outline'} size={14} color="#FFB800" />
            ))}
          </View>
          <Text style={[rbd.totalLbl, { color: theme.hint }]}>
            {totalRatings} {totalRatings === 1 ? 'rating' : 'ratings'}
          </Text>
        </View>
        <View style={rbd.bars}>
          {[5, 4, 3, 2, 1].map(star => {
            const count = breakdown[star] ?? 0;
            const pct   = totalRatings > 0 ? count / totalRatings : 0;
            return (
              <View key={star} style={rbd.barRow}>
                <Text style={[rbd.barLbl, { color: theme.hint }]}>{star}</Text>
                <Ionicons name="star" size={9} color="#FFB800" style={{ marginRight: 4 }} />
                <View style={[rbd.track, { backgroundColor: theme.border }]}>
                  <View style={[rbd.fill, { width: `${Math.round(pct * 100)}%`, backgroundColor: pct > 0.5 ? theme.accent : pct > 0.2 ? '#FFB800' : theme.hint }]} />
                </View>
                <Text style={[rbd.barCount, { color: theme.hint }]}>{count}</Text>
              </View>
            );
          })}
        </View>
      </View>
      {recentRatings.length > 0 && (
        <View style={[rbd.reviewsWrap, { borderTopColor: theme.border }]}>
          <Text style={[rbd.reviewsTitle, { color: theme.hint }]}>{t('ui.ProfileScreen.recentReviews')}</Text>
          {recentRatings.filter(r => r.comment).slice(0, 5).map((r, i) => (
            <View key={i} style={[rbd.reviewCard, { backgroundColor: theme.background, borderColor: theme.border }, i === 0 && { marginTop: 0 }]}>
              <View style={rbd.reviewStars}>
                {[1, 2, 3, 4, 5].map(s => (
                  <Ionicons key={s} name={s <= Math.round(r.stars) ? 'star' : 'star-outline'} size={11} color="#FFB800" />
                ))}
                <Text style={[rbd.reviewDate, { color: theme.hint }]}>
                  {new Date(r.createdAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}
                </Text>
              </View>
              <Text style={[rbd.reviewComment, { color: theme.foreground }]}>{r.comment}</Text>
              {r.pickupAddress && (
                <Text style={[rbd.reviewRoute, { color: theme.hint }]} numberOfLines={1}>
                  📍 {r.pickupAddress.split(',')[0]}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}
    </Section>
  );
};
const rbd = StyleSheet.create({
  empty:        { alignItems: 'center', paddingVertical: 20, gap: 6 },
  emptyTxt:     { fontSize: 14, fontWeight: '700' },
  emptySub:     { fontSize: 12, textAlign: 'center' },
  header:       { flexDirection: 'row', gap: 16, paddingBottom: 14 },
  scoreBlock:   { alignItems: 'center', gap: 4, width: 68 },
  bigScore:     { fontSize: 36, fontWeight: '900', letterSpacing: -1 },
  starRow:      { flexDirection: 'row', gap: 2 },
  totalLbl:     { fontSize: 10, fontWeight: '600', letterSpacing: 0.3 },
  bars:         { flex: 1, gap: 5, justifyContent: 'center' },
  barRow:       { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barLbl:       { fontSize: 11, fontWeight: '700', width: 10, textAlign: 'right' },
  track:        { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill:         { height: 6, borderRadius: 3, minWidth: 2 },
  barCount:     { fontSize: 10, fontWeight: '600', width: 22, textAlign: 'right' },
  reviewsWrap:  { borderTopWidth: 1, paddingTop: 12, marginTop: 2, paddingBottom: 6, gap: 8 },
  reviewsTitle: { fontSize: 9, fontWeight: '700', letterSpacing: 2, marginBottom: 4 },
  reviewCard:   { borderRadius: 10, borderWidth: 1, padding: 10, gap: 4 },
  reviewStars:  { flexDirection: 'row', alignItems: 'center', gap: 2 },
  reviewDate:   { fontSize: 10, marginLeft: 6 },
  reviewComment:{ fontSize: 13, fontWeight: '500', lineHeight: 18 },
  reviewRoute:  { fontSize: 11 },
});

// ─── MAIN SCREEN ──────────────────────────────────────────────────────────────
export default function ProfileScreen({ navigation }) {
  const { user, logout, updateUser }                               = useAuth();
  const { theme, mode, changeMode }                                = useTheme();
  const { formatMoney }                                            = useCurrency();
  const { t, i18n }                                                = useTranslation();
  const [languagePickerVisible, setLanguagePickerVisible]          = useState(false);
  const { isAvailable, isEnabled, biometricType, enable, disable } = useBiometric();
  const insets                                                     = useSafeAreaInsets();

  const [stats,   setStats]   = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const [twoFaEnabled,    setTwoFaEnabled]    = useState(user?.twoFactorEnabled ?? false);
  const [twoFaMethod,     setTwoFaMethod]     = useState(user?.twoFactorMethod  ?? 'SMS');
  const [twoFaLoading,    setTwoFaLoading]    = useState(false);
  const [bioLoading,      setBioLoading]      = useState(false);

  const fadeA = useRef(new Animated.Value(0)).current;

  const role = user?.role ?? 'CUSTOMER';
  const meta = ROLE_META[role] ?? ROLE_META.CUSTOMER;

  const _profileData      = profile?.profile ?? profile?.deliveryProfile ?? profile;
  const isApproved        = _profileData?.isApproved ?? false;
  const isRejected        = _profileData?.isRejected ?? false;
  const showApprovalBadge = role === 'DRIVER' || role === 'DELIVERY_PARTNER';
  const isProviderRole    = role === 'DRIVER' || role === 'DELIVERY_PARTNER';

  // ── Tab bar + safe area constants
  const TAB_H        = 54;
  const EXTRA_BOTTOM = Platform.OS === 'android' ? 16 : 0;

  // ── Header height: safe-area top + inner content row
  const HEADER_INNER_H = 50;
  const HEADER_H       = insets.top + HEADER_INNER_H;

  const tabClear = contentBottomPad(insets, 24); // content scrolls under the floating tab bar and clears it
  const canGoBack = navigation.canGoBack();
  const handleBack = () => {
    if (canGoBack) {
      navigation.goBack();
    } else {
      const parent  = navigation.getParent();
      const dashTab = role === 'CUSTOMER' ? 'HomeTab' : 'DashboardTab';
      parent?.navigate(dashTab);
    }
  };

  // ─── Navigate to wallet / earnings ──────────────────────────────────────────
  // Each role's wallet & earnings screen lives in its own tab stack, so we
  // switch tabs via the parent Tab navigator instead of navigating within the
  // ProfileStack (where those screens are not registered).
  //
  //  CUSTOMER         → WalletTab  → WalletScreen  (top up, transfer, withdraw)
  //  DRIVER           → EarningsTab → EarningsScreen (wallet + ride earnings)
  //  DELIVERY_PARTNER → EarningsTab → PartnerEarningsScreen (wallet + deliveries)
  const handleWalletOrEarningsPress = () => {
    const parent = navigation.getParent();
    if (role === 'CUSTOMER') {
      // Switch to the Wallet tab; WalletScreen is the root of WalletStack
      parent?.navigate('WalletTab');
    } else {
      // Both DRIVER and DELIVERY_PARTNER share the EarningsTab name in their
      // respective navigators (DriverNavigator / PartnerNavigator).
      parent?.navigate('EarningsTab');
    }
  };

  useEffect(() => {
    fetchData();
    Animated.timing(fadeA, { toValue: 1, duration: 500, useNativeDriver: true }).start();
  }, []);

  useEffect(() => {
    setTwoFaEnabled(user?.twoFactorEnabled ?? false);
    setTwoFaMethod(user?.twoFactorMethod ?? 'SMS');
  }, [user?.twoFactorEnabled, user?.twoFactorMethod]);

  const fetchData = async () => {
    try {
      const promises = [userAPI.getStats()];
      if (role === 'DRIVER')           promises.push(driverAPI.getProfile());
      if (role === 'DELIVERY_PARTNER') promises.push(partnerAPI.getProfile());
      const results = await Promise.allSettled(promises);
      if (results[0].status === 'fulfilled') setStats(results[0].value?.data);
      if (results[1]?.status === 'fulfilled') setProfile(results[1].value?.data);
    } catch {}
    finally { setLoading(false); }
  };

  const confirmLogout = () => {
    if (Platform.OS === 'web') {
      if (window.confirm('Sign out of Runserv?')) logout();
    } else {
      Alert.alert(t('ui.ProfileScreen.signOut'), t('ui.ProfileScreen.areYouSure'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('ui.ProfileScreen.signOut'), style: 'destructive', onPress: logout },
      ]);
    }
  };

  const handle2faToggle = async (value) => {
    if (value) {
      setTwoFaLoading(true);
      try {
        await authAPI.enable2FA({ method: 'EMAIL' });
        setTwoFaEnabled(true);
        setTwoFaMethod('EMAIL');
        updateUser?.({ twoFactorEnabled: true, twoFactorMethod: 'EMAIL' });
        Alert.alert(
          t('ui.ProfileScreen.s2faEnabled'),
          t('ui.ProfileScreen.twoFactorAuthenticationIsOn')
        );
      } catch (err) {
        Alert.alert(t('common.error'), err?.response?.data?.message ?? 'Could not enable 2FA. Try again.');
      } finally {
        setTwoFaLoading(false);
      }
    } else {
      if (Platform.OS === 'web') {
        const pwd = window.prompt('Enter your password to disable 2FA:');
        if (pwd) await disable2FA(pwd);
      } else {
        Alert.prompt('Disable 2FA', 'Enter your password to confirm.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Disable', style: 'destructive', onPress: disable2FA },
        ], 'secure-text');
      }
    }
  };

  const disable2FA = async (password) => {
    if (!password) return;
    setTwoFaLoading(true);
    try {
      await authAPI.disable2FA({ password });
      setTwoFaEnabled(false);
      setTwoFaMethod(null);
      updateUser?.({ twoFactorEnabled: false, twoFactorMethod: null });
      Alert.alert(t('ui.ProfileScreen.s2faDisabled'), t('ui.ProfileScreen.twoFactorAuthenticationHasBeen'));
    } catch (err) {
      Alert.alert(t('common.error'), err?.response?.data?.message ?? 'Incorrect password or request failed.');
    } finally { setTwoFaLoading(false); }
  };

  const handleBiometricToggle = async (value) => {
    if (!isAvailable) {
      Alert.alert(t('ui.ProfileScreen.notAvailable'), t('ui.ProfileScreen.biometricAuthenticationIsNotSe'));
      return;
    }
    setBioLoading(true);
    try {
      if (value) {
        const success = await enable();
        if (!success) Alert.alert(t('ui.ProfileScreen.failed'), t('ui.ProfileScreen.couldNotEnableBiometricLogin'));
      } else {
        Alert.alert(t('ui.ProfileScreen.disableBiometricLogin'), t('ui.ProfileScreen.youWillNeedToEnter'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('ui.ProfileScreen.disable'), style: 'destructive', onPress: async () => { await disable?.(); } },
        ]);
      }
    } catch {
      Alert.alert(t('common.error'), t('ui.ProfileScreen.somethingWentWrongPleaseTry'));
    } finally { setBioLoading(false); }
  };

  const biometricLabel = biometricType === 'faceid' ? 'Face ID' : biometricType === 'iris' ? 'Iris Scan' : 'Fingerprint';
  const biometricIcon  = biometricType === 'faceid' ? 'scan-outline' : 'finger-print-outline';

  const dp = profile?.driverProfile;
  const pp = profile?.deliveryProfile;

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />
      <View style={[s.ambientGlow, { backgroundColor: theme.accent }]} />

      {/* ── Sticky header ── */}
      <View style={[
        s.header,
        {
          paddingTop:        insets.top,
          height:            HEADER_H,
          backgroundColor:   theme.background,
          borderBottomColor: theme.border,
        },
      ]}>
        <TouchableOpacity
          style={[s.backBtn, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
          onPress={handleBack}
          activeOpacity={0.75}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={20} color={theme.foreground} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: theme.foreground }]}>{t('ui.ProfileScreen.profile')}</Text>
        <View style={s.headerSpacer} />
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[s.scroll, { paddingBottom: tabClear }]}
          keyboardShouldPersistTaps="handled"
          bounces
          overScrollMode="always"
        >
          <Animated.View style={{ opacity: fadeA }}>

            {/* ── Hero ── */}
            <View style={s.hero}>
              <Avatar user={user} theme={theme} />
              <Text style={[s.name, { color: theme.foreground }]}>
                {user?.firstName} {user?.lastName}
              </Text>
              <View style={[s.rolePill, { backgroundColor: theme.accent + '14', borderColor: theme.accent + '30' }]}>
                <Ionicons name={meta.icon} size={13} color={theme.accent} />
                <Text style={[s.roleLabel, { color: theme.accent }]}>{t(meta.labelKey)}</Text>
              </View>
              <View style={s.verifiedRow}>
                <Ionicons
                  name={user?.isVerified ? 'shield-checkmark-outline' : 'shield-outline'}
                  size={13}
                  color={user?.isVerified ? theme.accent : theme.hint}
                />
                <Text style={[s.verifiedTxt, { color: user?.isVerified ? theme.accent : theme.hint }]}>
                  {user?.isVerified ? 'Verified Account' : 'Pending Email Verification'}
                </Text>
              </View>
              {showApprovalBadge && !loading && (
                <View style={[s.approvalBadge, {
                  backgroundColor: isRejected ? '#E0555518' : isApproved ? theme.accent + '18' : theme.backgroundAlt,
                  borderColor:     isRejected ? '#E05555'   : isApproved ? theme.accent         : theme.border,
                }]}>
                  <Ionicons
                    name={isRejected ? 'close-circle-outline' : isApproved ? 'shield-checkmark-outline' : 'time-outline'}
                    size={13}
                    color={isRejected ? '#E05555' : isApproved ? theme.accent : theme.hint}
                  />
                  <Text style={[s.approvalBadgeTxt, { color: isRejected ? '#E05555' : isApproved ? theme.accent : theme.hint }]}>
                    {isRejected ? 'Application Not Approved' : isApproved ? `Verified ${role === 'DRIVER' ? 'Driver' : 'Courier'}` : 'Pending Approval'}
                  </Text>
                </View>
              )}
            </View>

            {/* Stats strip */}
            {loading ? (
              <ActivityIndicator color={theme.accent} style={{ marginBottom: 20 }} />
            ) : (
              <View style={[s.statsStrip, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                {role === 'CUSTOMER' && (
                  <>
                    <View style={s.stripItem}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>{stats?.totalRides ?? 0}</Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{t('ui.ProfileScreen.rides')}</Text>
                    </View>
                    <View style={[s.stripDivider, { backgroundColor: theme.border }]} />
                    <View style={s.stripItem}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>{stats?.totalDeliveries ?? 0}</Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{t('ui.ProfileScreen.packages')}</Text>
                    </View>
                    <View style={[s.stripDivider, { backgroundColor: theme.border }]} />
                    {/* Tapping the wallet balance strip also jumps to the wallet tab */}
                    <TouchableOpacity style={s.stripItem} onPress={handleWalletOrEarningsPress} activeOpacity={0.7}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>{formatMoney(stats?.walletBalance ?? 0)}</Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{t('ui.ProfileScreen.wallet')}</Text>
                    </TouchableOpacity>
                  </>
                )}
                {isProviderRole && (
                  <>
                    <View style={s.stripItem}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>
                        {role === 'DRIVER' ? (stats?.completedRides ?? 0) : (stats?.completedDeliveries ?? 0)}
                      </Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{role === 'DRIVER' ? 'Rides' : 'Deliveries'}</Text>
                    </View>
                    <View style={[s.stripDivider, { backgroundColor: theme.border }]} />
                    <View style={s.stripItem}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>{Number(stats?.rating ?? 0).toFixed(1)} ⭐</Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{t('ui.ProfileScreen.rating')}</Text>
                    </View>
                    <View style={[s.stripDivider, { backgroundColor: theme.border }]} />
                    {/* Tapping earnings strip jumps to the earnings tab */}
                    <TouchableOpacity style={s.stripItem} onPress={handleWalletOrEarningsPress} activeOpacity={0.7}>
                      <Text style={[s.stripVal, { color: theme.foreground }]}>{formatMoney(stats?.totalEarnings ?? 0)}</Text>
                      <Text style={[s.stripLbl, { color: theme.hint }]}>{t('ui.ProfileScreen.earned')}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {/* Rating breakdown (driver / partner only) */}
            {isProviderRole && !loading && <RatingBreakdown stats={stats} theme={theme} />}

            {/* Personal info */}
            <Section title={t('ui.ProfileScreen.personalInformation')} theme={theme}>
              <InfoRow icon="mail-outline"     label="EMAIL"        value={user?.email}   theme={theme} />
              <InfoRow icon="call-outline"     label="PHONE"        value={user?.phone}   theme={theme} />
              <InfoRow icon="calendar-outline" label={t('ui.ProfileScreen.memberSince')}
                value={user?.createdAt ? new Date(user.createdAt).toLocaleDateString('en-NG', { year: 'numeric', month: 'long' }) : '—'}
                theme={theme}
              />
            </Section>

            {/* Driver — vehicle & docs */}
            {role === 'DRIVER' && dp && (
              <Section title={t('ui.ProfileScreen.vehicleDocuments')} theme={theme}>
                <InfoRow icon="car-outline"           label="VEHICLE" value={`${dp.vehicleMake ?? ''} ${dp.vehicleModel ?? ''} ${dp.vehicleYear ?? ''}`.trim()} theme={theme} />
                <InfoRow icon="document-text-outline" label="PLATE"   value={dp.vehiclePlate} theme={theme} />
                <View style={s.docRow}>
                  <DocBadge label={t('ui.ProfileScreen.licence')}      uploaded={!!dp.licenseImageUrl} theme={theme} />
                  <DocBadge label={t('ui.ProfileScreen.registration')} uploaded={!!dp.vehicleRegUrl}   theme={theme} />
                  <DocBadge label={t('ui.ProfileScreen.insurance')}    uploaded={!!dp.insuranceUrl}    theme={theme} />
                </View>
                {!dp.isApproved && !dp.isRejected && (
                  <View style={[s.pendingNote, { borderColor: theme.border }]}>
                    <Ionicons name="time-outline" size={14} color={theme.muted} />
                    <Text style={[s.pendingTxt, { color: theme.muted }]}>{t('ui.ProfileScreen.accountUnderReviewApprovalTake')}</Text>
                  </View>
                )}
                {dp.isRejected && (
                  <View style={[s.pendingNote, { borderColor: '#E05555' }]}>
                    <Ionicons name="close-circle-outline" size={14} color="#E05555" />
                    <Text style={[s.pendingTxt, { color: '#E05555' }]}>{dp.rejectionReason || 'Your application was not approved. Please contact support.'}</Text>
                  </View>
                )}
              </Section>
            )}

            {/* Delivery partner — vehicle & docs */}
            {role === 'DELIVERY_PARTNER' && pp && (
              <Section title={t('ui.ProfileScreen.vehicleDocuments')} theme={theme}>
                <InfoRow icon="bicycle-outline"       label={t('ui.ProfileScreen.vehicleType')} value={pp.vehicleType}  theme={theme} />
                {pp.vehiclePlate && <InfoRow icon="document-text-outline" label="PLATE" value={pp.vehiclePlate} theme={theme} />}
                <View style={s.docRow}>
                  <DocBadge label={t('ui.ProfileScreen.idDocument')}   uploaded={!!pp.idImageUrl}      theme={theme} />
                  <DocBadge label={t('ui.ProfileScreen.vehiclePhoto')} uploaded={!!pp.vehicleImageUrl} theme={theme} />
                </View>
                {!pp.isApproved && !pp.isRejected && (
                  <View style={[s.pendingNote, { borderColor: theme.border }]}>
                    <Ionicons name="time-outline" size={14} color={theme.muted} />
                    <Text style={[s.pendingTxt, { color: theme.muted }]}>{t('ui.ProfileScreen.awaitingApprovalUploadYourId')}</Text>
                  </View>
                )}
                {pp.isRejected && (
                  <View style={[s.pendingNote, { borderColor: '#E05555' }]}>
                    <Ionicons name="close-circle-outline" size={14} color="#E05555" />
                    <Text style={[s.pendingTxt, { color: '#E05555' }]}>{pp.rejectionReason || 'Your application was not approved. Please contact support.'}</Text>
                  </View>
                )}
              </Section>
            )}

            {/* Security */}
            <Section title="SECURITY" theme={theme}>
              {/* 2FA temporarily hidden — code kept intact in handle2faToggle/disable2FA
                  for when we're ready to ship it. Re-add the ToggleRow above biometric
                  to bring it back. */}
              {isAvailable && (
                <ToggleRow
                  icon={biometricIcon}
                  label={`${biometricLabel} Login`}
                  sublabel={isEnabled ? 'Unlock the app with biometrics' : `Use ${biometricLabel} instead of password`}
                  value={isEnabled}
                  onValueChange={handleBiometricToggle}
                  theme={theme}
                  loading={bioLoading}
                  last
                />
              )}
              {!isAvailable && (
                <View style={[tr.row, { opacity: 0.4, paddingBottom: 10 }]}>
                  <View style={[tr.iconWrap, { backgroundColor: theme.accent + '14' }]}>
                    <Ionicons name="finger-print-outline" size={17} color={theme.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[tr.label, { color: theme.foreground }]}>{t('profile.biometricLogin')}</Text>
                    <Text style={[tr.sublabel, { color: theme.hint }]}>{t('profile.biometricUnavailable')}</Text>
                  </View>
                </View>
              )}
            </Section>

            {/* Appearance */}
            <Section title={t('profile.appearance')} theme={theme}>
              <View style={[s.modeToggle, { backgroundColor: theme.background, borderColor: theme.border }]}>
                {['dark', 'light'].map(m => {
                  const active = mode === m;
                  return (
                    <TouchableOpacity key={m} onPress={() => changeMode(m)} style={[s.modeBtn, active && { backgroundColor: theme.accent + '20' }]} activeOpacity={0.8}>
                      <Ionicons name={m === 'dark' ? 'moon-outline' : 'sunny-outline'} size={13} color={active ? theme.accent : theme.hint} />
                      <Text style={[s.modeTxt, { color: active ? theme.accent : theme.hint }]}>{m === 'dark' ? t('profile.dark') : t('profile.light')}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <MenuItem
                icon="language-outline"
                label={t('profile.language')}
                theme={theme}
                value={SUPPORTED_LANGUAGES.find(l => l.code === i18n.language)?.nativeLabel}
                onPress={() => setLanguagePickerVisible(true)}
                last
              />
            </Section>

            <Modal
              visible={languagePickerVisible}
              transparent
              animationType="fade"
              onRequestClose={() => setLanguagePickerVisible(false)}
            >
              <TouchableOpacity
                style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 }}
                activeOpacity={1}
                onPress={() => setLanguagePickerVisible(false)}
              >
                <View style={{ backgroundColor: theme.background, borderRadius: 16, padding: 16 }}>
                  <Text style={{ color: theme.foreground, fontSize: 16, fontWeight: '700', marginBottom: 4 }}>
                    {t('languagePicker.title')}
                  </Text>
                  <Text style={{ color: theme.hint, fontSize: 12, marginBottom: 12 }}>
                    {t('languagePicker.subtitle')}
                  </Text>
                  {SUPPORTED_LANGUAGES.map(l => (
                    <TouchableOpacity
                      key={l.code}
                      onPress={async () => { await changeLanguage(l.code); setLanguagePickerVisible(false); }}
                      style={{ flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 10 }}
                    >
                      <Text style={{ flex: 1, color: theme.foreground, fontSize: 15, fontWeight: '600' }}>{l.nativeLabel}</Text>
                      {l.code === i18n.language && <Ionicons name="checkmark" size={18} color={theme.accent} />}
                    </TouchableOpacity>
                  ))}
                </View>
              </TouchableOpacity>
            </Modal>

            {/* Account */}
            <Section title={t('profile.account')} theme={theme}>
              <MenuItem icon="create-outline"        label={t('profile.editProfile')}       theme={theme} onPress={() => navigation.navigate('EditProfile')} />

              {/* ── CUSTOMER: My Wallet → switches to WalletTab ── */}
              {role === 'CUSTOMER' && (
                <MenuItem
                  icon="wallet-outline"
                  label={t('profile.myWallet')}
                  theme={theme}
                  value={stats ? formatMoney(stats.walletBalance ?? 0) : null}
                  onPress={handleWalletOrEarningsPress}
                />
              )}

              {/* ── CUSTOMER: own a car, bike or van? Apply to drive or deliver with this same account ── */}
              {role === 'CUSTOMER' && (
                <MenuItem icon="car-sport-outline" theme={theme} onPress={() => navigation.navigate('ApplyToEarn')}
                  label={user?.accountRole ? 'Your driver application' : 'Drive or deliver with Runserv'} />
              )}

              {/* ── CUSTOMER: company rides (join / status / usage) ── */}
              {role === 'CUSTOMER' && (
                <MenuItem icon="business-outline" label={t('ui.ProfileScreen.myOrganisation')} theme={theme} onPress={() => navigation.navigate('MyOrganisation')} />
              )}

              {/* ── DRIVER / DELIVERY_PARTNER: Earnings & Payouts → switches to EarningsTab ── */}
              {isProviderRole && (
                <MenuItem
                  icon="cash-outline"
                  label={t('profile.earningsAndPayouts')}
                  theme={theme}
                  onPress={handleWalletOrEarningsPress}
                />
              )}

              <MenuItem icon="notifications-outline" label={t('profile.notifications')}      theme={theme} onPress={() => navigation.navigate('Notifications')} />
              <MenuItem icon="lock-closed-outline" label={t('profile.changePassword')} theme={theme} onPress={() => navigation.navigate('ChangePassword')} />
              <MenuItem icon="trash-outline" label={t('profile.deleteAccount')} theme={theme} danger last onPress={() => navigation.navigate('DeleteAccount')} />
            </Section>

            {/* Support */}
            <Section title={t('profile.support')} theme={theme}>
              <MenuItem icon="help-circle-outline" label={t('profile.helpAndSupport')} theme={theme} onPress={() => navigation.navigate('Support')} />
              <MenuItem icon="star-outline"        label={t('profile.rateTheApp')}   theme={theme} onPress={() => navigation.navigate('AppFeedback')} />
            </Section>

            {/* Sign out */}
            <TouchableOpacity style={[s.logoutBtn, { borderColor: theme.border }]} onPress={confirmLogout} activeOpacity={0.75}>
              <Ionicons name="log-out-outline" size={18} color="#E05555" />
              <Text style={s.logoutTxt}>{t('profile.signOut')}</Text>
            </TouchableOpacity>

            <Text style={[s.version, { color: theme.hint }]}>Runserv v1.0.0</Text>
            <PoweredBy />
          </Animated.View>
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root:         { flex: 1 },
  ambientGlow:  { position: 'absolute', width: width * 1.2, height: width * 1.2, borderRadius: width * 0.6, top: -width * 0.75, alignSelf: 'center', opacity: 0.05 },

  // ── Sticky header ──
  header:       { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1 },
  backBtn:      { width: 38, height: 38, borderRadius: 19, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle:  { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  headerSpacer: { width: 38 },

  // ── Scroll content ──
  scroll:       { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 32 },
  hero:         { alignItems: 'center', paddingBottom: 28 },
  name:         { fontSize: 22, fontWeight: '800', marginBottom: 10, letterSpacing: -0.3 },
  rolePill:     { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 10 },
  roleLabel:    { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  verifiedRow:  { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedTxt:  { fontSize: 12, fontWeight: '500' },
  approvalBadge:    { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5, marginTop: 8 },
  approvalBadgeTxt: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  statsStrip:   { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 20, alignItems: 'center' },
  stripItem:    { flex: 1, alignItems: 'center', gap: 4 },
  stripVal:     { fontSize: 17, fontWeight: '800' },
  stripLbl:     { fontSize: 10, fontWeight: '600', letterSpacing: 0.3 },
  stripDivider: { width: 1, height: 32 },
  docRow:       { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14, marginBottom: 6 },
  pendingNote:  { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderTopWidth: 1, paddingTop: 12, marginTop: 8, paddingBottom: 8 },
  pendingTxt:   { flex: 1, fontSize: 12, lineHeight: 18 },
  modeToggle:   { flexDirection: 'row', borderRadius: 10, borderWidth: 1, overflow: 'hidden', height: 38, marginBottom: 10 },
  modeBtn:      { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  modeTxt:      { fontSize: 12, fontWeight: '600' },
  logoutBtn:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, borderWidth: 1, paddingVertical: 15, marginBottom: 14 },
  logoutTxt:    { fontSize: 15, fontWeight: '700', color: '#E05555' },
  version:      { textAlign: 'center', fontSize: 11, fontWeight: '500', marginBottom: 12 },
});