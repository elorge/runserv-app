// mobile/src/screens/Shared/WalletTopUpScreen.js
//
// Add money to the wallet. Used by the customer, driver and partner apps.
//
// Deliberately provider-free: there is no "choose a provider" step, no logos, no "via X". The country's configuration
// decides which rail carries the payment and services/paymentGateway.js drives it (including falling over to the next rail
// if one is switched off). The flow is:
//   enter  – amount + quick picks + a receipt-style summary
//   waiting – the secure checkout is open; we confirm automatically the moment the customer comes back
//   done   – "₦5,000 added"
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, StatusBar, Animated,
  ActivityIndicator, Alert, Keyboard, AppState, Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { useCountryConfig } from '../../context/CountryConfigContext';
import { walletAPI } from '../../services/api';
import { startTopUp, confirmTopUp, openCheckout, canTopUp } from '../../services/paymentGateway';
import { BRAND } from '../../theme/theme';
import { contentBottomPad } from '../../utils/layoutInsets';

const { height } = Dimensions.get('window');
const QUICK_AMOUNTS = [1000, 2000, 5000, 10000, 20000, 50000];

function Perforation({ theme }) {
  return (
    <View style={st.perf}>
      <View style={[st.notch, { left: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
      <View style={[st.perfLine, { borderColor: theme.border }]} />
      <View style={[st.notch, { right: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
    </View>
  );
}

export default function WalletTopUpScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { formatMoney, currencySymbol } = useCurrency();
  const { creditMethods } = useCountryConfig();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const accent = theme.accent;
  const green = mode === 'dark' ? '#34D399' : '#047857';

  const [amount, setAmount] = useState('');
  const [limits, setLimits] = useState({ min: 100, max: 1000000 });
  const [balance, setBalance] = useState(null);
  const [starting, setStarting] = useState(false);
  const [phase, setPhase] = useState('enter'); // 'enter' | 'waiting' | 'done'
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState(false);

  const sessionRef = useRef(null);
  const checkingRef = useRef(false);
  const shakeA = useRef(new Animated.Value(0)).current;
  const popA = useRef(new Animated.Value(0)).current;

  const HEADER_H = insets.top + 68;
  const tabClear = contentBottomPad(insets, 24); // content scrolls under the floating tab bar and clears it
  const available = canTopUp(creditMethods);
  const amtNum = parseFloat(amount) || 0;
  const valid = amtNum >= limits.min && amtNum <= limits.max;

  useEffect(() => {
    walletAPI.getDepositLimits?.().then((res) => {
      const { min, max } = res?.data ?? {};
      if (min && max) setLimits({ min, max });
    }).catch(() => {});
    walletAPI.getWallet?.().then((res) => {
      const b = Number(res?.data?.wallet?.balance);
      if (Number.isFinite(b)) setBalance(b);
    }).catch(() => {});
  }, []);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeA, { toValue: 8, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: -8, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: 5, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: 0, duration: 55, useNativeDriver: true }),
    ]).start();
  };

  // Ask whether the payment landed. Safe to call repeatedly: the backend never changes anything on a "not yet" and
  // crediting is idempotent. `patient` keeps asking for ~25s (used right after the checkout window closes).
  const runConfirm = useCallback(async ({ patient = false } = {}) => {
    if (checkingRef.current || !sessionRef.current) return;
    checkingRef.current = true; setChecking(true); setNotYet(false);
    try {
      const r = await confirmTopUp(sessionRef.current, { attempts: patient ? 8 : 1, intervalMs: 3000 });
      if (r.status === 'success') {
        setPhase('done');
        Animated.spring(popA, { toValue: 1, tension: 80, friction: 7, useNativeDriver: true }).start();
      } else {
        setNotYet(true);
      }
    } catch {
      setNotYet(true);
    } finally {
      checkingRef.current = false; setChecking(false);
    }
  }, [popA]);

  // Coming back to the app from a bank app / browser: check once, automatically.
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') runConfirm(); });
    return () => sub.remove();
  }, [phase, runConfirm]);

  const handlePay = async () => {
    Keyboard.dismiss();
    if (!amtNum || amtNum < limits.min) {
      shake(); Alert.alert(t('walletTopUp.minimumAmount'), t('walletTopUp.enterAtLeast', { amount: formatMoney(limits.min) })); return;
    }
    if (amtNum > limits.max) {
      shake(); Alert.alert(t('walletTopUp.maximumExceeded'), t('walletTopUp.maxTopUpIs', { amount: formatMoney(limits.max) })); return;
    }
    setStarting(true);
    try {
      const sess = await startTopUp({ amount: amtNum });
      sessionRef.current = sess; setSession(sess); setNotYet(false); setPhase('waiting');
      await openCheckout(sess.checkoutUrl);   // resolves when the customer closes the secure window
      runConfirm({ patient: true });
    } catch (err) {
      const msg = err?.message === 'NO_PAYMENT_METHOD' || err?.message === 'NO_CHECKOUT_URL' ? t('walletTopUp.noMethod') : (err?.message ?? t('walletTopUp.initErrorMsg'));
      Alert.alert(t('walletTopUp.topUpFailed'), msg);
    } finally {
      setStarting(false);
    }
  };

  const backToEnter = () => { sessionRef.current = null; setSession(null); setNotYet(false); setPhase('enter'); };

  return (
    <View style={[st.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />

      <View style={[st.header, { paddingTop: insets.top, height: HEADER_H, backgroundColor: theme.background, borderBottomColor: theme.border }]}>
        <TouchableOpacity
          style={[st.backBtn, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
          onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
        >
          <Ionicons name="arrow-back" size={18} color={theme.foreground} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[st.headerTitle, { color: theme.foreground }]}>{t('walletTopUp.headerTitle')}</Text>
          <Text style={[st.headerSub, { color: theme.hint }]}>{t('walletTopUp.headerSub')}</Text>
        </View>
        <View style={[st.lock, { backgroundColor: green + '1A' }]}>
          <Ionicons name="shield-checkmark" size={18} color={green} />
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[st.scroll, { paddingBottom: tabClear }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces>

          {phase === 'enter' && (
            <>
              <Text style={[st.kicker, { color: theme.hint }]}>{t('walletTopUp.enterAmount')}</Text>
              <Animated.View style={{ transform: [{ translateX: shakeA }] }}>
                <View style={[st.amountCard, { backgroundColor: theme.backgroundAlt, borderColor: amtNum > 0 ? accent + '88' : theme.border }]}>
                  <Text style={[st.symbol, { color: accent }]}>{currencySymbol}</Text>
                  <TextInput
                    style={[st.input, { color: theme.foreground }]} value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9.]/g, ''))}
                    keyboardType="numeric" placeholder="0" placeholderTextColor={theme.hint} returnKeyType="done"
                    onSubmitEditing={Keyboard.dismiss} maxLength={9} accessibilityLabel={t('walletTopUp.enterAmount')}
                  />
                  {amtNum > 0 && (
                    <TouchableOpacity onPress={() => setAmount('')} accessibilityRole="button" accessibilityLabel={t('common.clear', { defaultValue: 'Clear' })}>
                      <Ionicons name="close-circle" size={20} color={theme.hint} />
                    </TouchableOpacity>
                  )}
                </View>
              </Animated.View>
              <Text style={[st.limits, { color: theme.hint }]}>{t('walletTopUp.limitHint', { min: formatMoney(limits.min), max: formatMoney(limits.max) })}</Text>

              <View style={st.quick}>
                {QUICK_AMOUNTS.map((q) => {
                  const picked = amtNum === q;
                  const ok = q >= limits.min && q <= limits.max;
                  return (
                    <TouchableOpacity
                      key={q} disabled={!ok} onPress={() => setAmount(String(q))} activeOpacity={0.8} accessibilityRole="button"
                      accessibilityState={{ selected: picked, disabled: !ok }}
                      style={[st.chip, { backgroundColor: picked ? accent : theme.backgroundAlt, borderColor: picked ? accent : theme.border, opacity: ok ? 1 : 0.35 }]}
                    >
                      <Text style={[st.chipTxt, { color: picked ? theme.accentFg : theme.foreground }]}>{formatMoney(q)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {valid && (
                <View style={[st.receipt, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                  <View style={st.rBody}>
                    <View style={st.rRow}>
                      <Text style={[st.rLbl, { color: theme.hint }]}>{t('walletTopUp.amount')}</Text>
                      <Text style={[st.rVal, { color: theme.foreground }]}>{formatMoney(amtNum)}</Text>
                    </View>
                    <View style={st.rRow}>
                      <Text style={[st.rLbl, { color: theme.hint }]}>{t('walletTopUp.processingFee')}</Text>
                      <Text style={[st.rVal, { color: green }]}>{t('walletTopUp.free')}</Text>
                    </View>
                  </View>
                  <Perforation theme={theme} />
                  <View style={[st.rBody, { paddingTop: 4 }]}>
                    <Text style={[st.rKick, { color: theme.hint }]}>{balance != null ? t('walletTopUp.newBalance') : t('walletTopUp.walletCredit')}</Text>
                    <Text style={[st.rBig, { color: theme.foreground }]} numberOfLines={1} adjustsFontSizeToFit>
                      {formatMoney((balance ?? 0) + amtNum, { decimals: 2 })}
                    </Text>
                  </View>
                  <LinearGradient colors={[BRAND.blue, BRAND.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={st.edge} />
                </View>
              )}

              <View style={st.secure}>
                <Ionicons name="lock-closed-outline" size={14} color={theme.hint} />
                <Text style={[st.secureTxt, { color: theme.hint }]}>{t('walletTopUp.secureLine')}</Text>
              </View>

              {!available && (
                <Text style={[st.unavailable, { color: '#E05555' }]}>{t('walletTopUp.noMethod')}</Text>
              )}

              <TouchableOpacity
                style={[st.pay, { backgroundColor: accent, shadowColor: accent, opacity: starting || !valid || !available ? 0.55 : 1 }]}
                onPress={handlePay} disabled={starting || !valid || !available} activeOpacity={0.88} accessibilityRole="button"
              >
                {starting ? <ActivityIndicator color={theme.accentFg} /> : (
                  <>
                    <Ionicons name="lock-closed" size={17} color={theme.accentFg} />
                    <Text style={[st.payTxt, { color: theme.accentFg }]}>
                      {amtNum >= limits.min ? t('walletTopUp.addAmount', { amount: formatMoney(amtNum) }) : t('walletTopUp.minAmount', { amount: formatMoney(limits.min) })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}

          {phase === 'waiting' && (
            <View style={[st.state, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              <View style={[st.stateIcon, { backgroundColor: accent + '1F' }]}>
                {checking ? <ActivityIndicator color={accent} /> : <Ionicons name="hourglass-outline" size={28} color={accent} />}
              </View>
              <Text style={[st.stateTitle, { color: theme.foreground }]}>{t('walletTopUp.waitingTitle')}</Text>
              <Text style={[st.stateBody, { color: theme.muted }]}>
                {notYet ? t('walletTopUp.notYet') : t('walletTopUp.waitingBody', { amount: formatMoney(session?.amount ?? amtNum) })}
              </Text>
              <TouchableOpacity
                style={[st.pay, { backgroundColor: accent, shadowColor: accent, alignSelf: 'stretch', opacity: checking ? 0.6 : 1 }]}
                onPress={() => runConfirm()} disabled={checking} activeOpacity={0.88} accessibilityRole="button"
              >
                <Text style={[st.payTxt, { color: theme.accentFg }]}>{checking ? t('walletTopUp.checking') : t('walletTopUp.checkNow')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => navigation.goBack()} style={st.ghost} accessibilityRole="button">
                <Text style={[st.ghostTxt, { color: theme.muted }]}>{t('walletTopUp.later')}</Text>
              </TouchableOpacity>
              {notYet && !checking && (
                <TouchableOpacity onPress={backToEnter} style={st.ghost} accessibilityRole="button">
                  <Text style={[st.ghostTxt, { color: accent }]}>{t('walletTopUp.tryAgain')}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {phase === 'done' && (
            <View style={[st.state, { backgroundColor: theme.backgroundAlt, borderColor: green + '55' }]}>
              <Animated.View style={[st.stateIcon, { backgroundColor: green + '1F', transform: [{ scale: popA.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }]}>
                <Ionicons name="checkmark-circle" size={36} color={green} />
              </Animated.View>
              <Text style={[st.stateTitle, { color: theme.foreground }]}>{t('walletTopUp.addedTitle', { amount: formatMoney(session?.amount ?? amtNum) })}</Text>
              <Text style={[st.stateBody, { color: theme.muted }]}>{t('walletTopUp.successMsg')}</Text>
              <TouchableOpacity
                style={[st.pay, { backgroundColor: accent, shadowColor: accent, alignSelf: 'stretch' }]}
                onPress={() => navigation.goBack()} activeOpacity={0.88} accessibilityRole="button"
              >
                <Text style={[st.payTxt, { color: theme.accentFg }]}>{t('walletTopUp.backToWallet')}</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={{ height: 32 }} />
        </ScrollView>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1 },
  backBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '900' },
  headerSub: { fontSize: 11, marginTop: 1 },
  lock: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },

  scroll: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 16 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5, marginBottom: 12 },

  amountCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 22, borderWidth: 1.5, paddingHorizontal: 20, paddingVertical: 6 },
  symbol: { fontSize: 30, fontWeight: '900', marginRight: 8 },
  input: { flex: 1, fontSize: 42, fontWeight: '900', paddingVertical: 14, letterSpacing: -1 },
  limits: { fontSize: 11.5, fontWeight: '600', marginTop: 10, marginLeft: 4, marginBottom: 20 },

  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 22 },
  chip: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 11 },
  chipTxt: { fontSize: 14, fontWeight: '800' },

  receipt: { borderRadius: 22, borderWidth: 1, overflow: 'hidden', marginBottom: 18 },
  rBody: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6, gap: 10 },
  rRow: { flexDirection: 'row', justifyContent: 'space-between' },
  rLbl: { fontSize: 13 },
  rVal: { fontSize: 14, fontWeight: '800' },
  rKick: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  rBig: { fontSize: 28, fontWeight: '900', letterSpacing: -0.6, paddingBottom: 14 },
  edge: { height: 4 },
  perf: { height: 24, justifyContent: 'center', marginTop: 4 },
  perfLine: { marginHorizontal: 18, borderTopWidth: 1.5, borderStyle: 'dashed' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },

  secure: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 4 },
  secureTxt: { flex: 1, fontSize: 11.5, lineHeight: 17 },
  unavailable: { fontSize: 12.5, fontWeight: '700', marginBottom: 12, textAlign: 'center' },

  pay: { height: 58, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.32, shadowRadius: 16, elevation: 8 },
  payTxt: { fontSize: 16, fontWeight: '900' },

  state: { borderWidth: 1, borderRadius: 24, alignItems: 'center', padding: 24, marginTop: 8 },
  stateIcon: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  stateTitle: { fontSize: 20, fontWeight: '900', textAlign: 'center' },
  stateBody: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8, marginBottom: 22 },
  ghost: { alignItems: 'center', paddingVertical: 14, alignSelf: 'stretch' },
  ghostTxt: { fontSize: 14, fontWeight: '700' },
});
