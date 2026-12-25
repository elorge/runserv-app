// mobile/src/screens/Shared/TransferScreen.js
import { withTxnPin } from '../../utils/pinFlow';
import { HeaderBackdrop, headerBox, onHeader } from '../../components/ui/RunservKit';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput,
  ScrollView, StatusBar, Animated, ActivityIndicator,
  Alert, Keyboard, Platform, Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { useTranslation } from 'react-i18next';
import { walletAPI } from '../../services/api';

const { height } = Dimensions.get('window');

const formatNGN = (n) =>
  Number(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const QUICK_AMOUNTS = [500, 1000, 2000, 5000, 10000, 20000];

// ── Step indicator ────────────────────────────────────────────────────────────
const StepDots = ({ current, accent, border }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
    {[1, 2, 3].map(n => (
      <View
        key={n}
        style={{
          height: 8,
          width: n === current ? 20 : 8,
          borderRadius: 4,
          backgroundColor: n <= current ? accent : border,
        }}
      />
    ))}
  </View>
);

export default function TransferScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { formatMoney, currencySymbol } = useCurrency();
  const { t }     = useTranslation();
  const insets   = useSafeAreaInsets();
  const accent   = theme.accent;
  const isDark   = mode === 'dark';

  // Form state
  const [step,           setStep]           = useState(1);
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientInfo,  setRecipientInfo]  = useState(null);
  const [amount,         setAmount]         = useState('');
  const [quote,          setQuote]          = useState(null);   // { fee, total } from the server (admin-set transfer fee)
  const [quoteLoading,   setQuoteLoading]   = useState(false);
  const [note,           setNote]           = useState('');
  const [walletBalance,  setWalletBalance]  = useState(null);
  const [lookingUp,      setLookingUp]      = useState(false);
  const [submitting,     setSubmitting]     = useState(false);
  const [headerH,        setHeaderH]        = useState(64);

  const shakeA   = useRef(new Animated.Value(0)).current;
  const phoneRef = useRef(null);

  // Load balance once
  React.useEffect(() => {
    walletAPI.getWallet()
      .then(r => setWalletBalance(r?.data?.wallet?.balance ?? r?.data?.balance ?? 0))
      .catch(() => {});
  }, []);

  const shake = () =>
    Animated.sequence([
      Animated.timing(shakeA, { toValue: 8,  duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: -8, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: 4,  duration: 55, useNativeDriver: true }),
      Animated.timing(shakeA, { toValue: 0,  duration: 55, useNativeDriver: true }),
    ]).start();

  // ── Step 1 — Recipient lookup ─────────────────────────────────────────────
  const lookUpRecipient = useCallback(async () => {
    Keyboard.dismiss();
    const phone = recipientPhone.trim();
    if (phone.length < 10) {
      shake();
      Alert.alert(t('transfer.invalidNumber'), t('transfer.invalidNumberMsg'));
      return;
    }
    setLookingUp(true);
    try {
      const res  = await walletAPI.lookupUser(phone);
      const user = res?.data?.user;
      if (!user) throw new Error(t('transfer.userNotFound'));
      setRecipientInfo({ name: `${user.firstName} ${user.lastName}`, phone });
      setStep(2);
    } catch (err) {
      shake();
      Alert.alert(t('transfer.userNotFoundTitle'), err?.response?.data?.message ?? t('transfer.noAccountLinked'));
    } finally {
      setLookingUp(false);
    }
  }, [recipientPhone]);

  // ── Step 2 — Amount entry ─────────────────────────────────────────────────
  const handleAmountNext = () => {
    Keyboard.dismiss();
    const num = parseFloat(amount);
    if (!num || num < 50) { shake(); Alert.alert(t('transfer.minimum'), t('transfer.minTransferIs', { amount: formatMoney(50) })); return; } // NOTE: 50 is a fixed NG minimum-transfer business rule
    if (num > (walletBalance ?? 0)) {
      shake();
      Alert.alert(t('transfer.insufficientBalance'), t('transfer.yourBalanceIs', { amount: formatMoney(walletBalance ?? 0) }));
      return;
    }
    setStep(3);
  };

  // Ask the server what this transfer costs (fee is set by Runserv in Admin). An older server without the fee route just means no fee.
  useEffect(() => {
    if (step !== 3) return undefined;
    let alive = true;
    const amt = parseFloat(amount) || 0;
    setQuoteLoading(true); setQuote(null);
    walletAPI.transferFee(amt)
      .then((r) => { if (alive) setQuote({ fee: Number(r?.data?.fee ?? 0), total: Number(r?.data?.total ?? amt) }); })
      .catch(() => { if (alive) setQuote({ fee: 0, total: amt }); })
      .finally(() => { if (alive) setQuoteLoading(false); });
    return () => { alive = false; };
  }, [step, amount]);

  // ── Step 3 — Confirm & submit ─────────────────────────────────────────────
  const handleSubmit = async () => {
    const payTotal = quote?.total ?? (parseFloat(amount) || 0);
    if (payTotal > (walletBalance ?? 0)) {
      Alert.alert(t('transfer.insufficientBalance'), t('transfer.yourBalanceIs', { amount: formatMoney(walletBalance ?? 0) }));
      return;
    }
    setSubmitting(true);
    try {
      await withTxnPin((txnPin) => walletAPI.transfer({
        recipientPhone: recipientInfo.phone,
        amount: parseFloat(amount),
        note: note.trim() || undefined,
        txnPin,
      }));
      Alert.alert(
        t('transfer.submittedTitle'),
        t('transfer.submittedMsg', { amount: formatMoney(parseFloat(amount)), name: recipientInfo.name }),
        [{ text: t('walletTopUp.done'), onPress: () => navigation.goBack() }]
      );
    } catch (err) {
      if (err?.cancelled) return;
      Alert.alert(t('transfer.transferFailed'), err?.response?.data?.message ?? t('transfer.submitErrorMsg'));
    } finally {
      setSubmitting(false);
    }
  };

  const amtNum  = parseFloat(amount) || 0;
  const balance = walletBalance ?? 0;

  const btnBg   = isDark ? '#FFFFFF' : accent;
  const btnText = isDark ? '#000000' : '#FFFFFF';

  const headerSub = step === 1 ? t('transfer.findRecipient') : step === 2 ? t('transfer.enterAmountStep') : t('transfer.confirmTransfer');

  // ── KEY: KVO offset = safeArea top + measured header height ──────────────
  const kvoOffset = insets.top + headerH + (Platform.OS === 'android' ? 16 : 0);

  return (
    // SafeAreaView handles top/sides; bottom handled by ScrollView padding
    <SafeAreaView
      style={[s.root, { backgroundColor: theme.background }]}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />

      {/* ── Header — measure its height so KVO offset is exact ── */}
      <View
        style={[s.header, { borderBottomColor: theme.border, ...headerBox(),
        }]}
        onLayout={e => setHeaderH(e.nativeEvent.layout.height)}
      >
        <HeaderBackdrop />
        <TouchableOpacity
          style={[s.backBtn, onHeader.btn]}
          onPress={() => step > 1 ? setStep(p => p - 1) : navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={18} color={onHeader.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[s.headerTitle, { color: onHeader.text }]}>{t('transfer.headerTitle')}</Text>
          <Text style={[s.headerSub,   { color: onHeader.sub }]}>{headerSub}</Text>
        </View>
        <StepDots current={step} accent={accent} border={theme.border} />
      </View>

      {/* ── KEY: KeyboardAvoidingView fills all remaining space below header ── */}
      {/*   This gives ScrollView a concrete, bounded parent height              */}
      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 32 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* Admin-approval notice */}
          <View style={[s.noticeCard, { backgroundColor: accent + '10', borderColor: accent + '30' }]}>
            <Ionicons name="shield-checkmark-outline" size={15} color={accent} />
            <Text style={[s.noticeTxt, { color: theme.hint }]}>
              {t('transfer.noticeTxt')}
            </Text>
          </View>

          {/* Balance pill */}
          <View style={[s.balancePill, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            <Text style={[s.balanceLbl, { color: theme.hint }]}>{t('transfer.balance')}</Text>
            <Text style={[s.balanceAmt, { color: accent }]}>{formatMoney(balance)}</Text>
          </View>

          <Animated.View style={{ transform: [{ translateX: shakeA }] }}>

            {/* ── STEP 1: Phone lookup ─────────────────────────────────── */}
            {step === 1 && (
              <View>
                <Text style={[s.label, { color: theme.hint }]}>{t('transfer.recipientPhoneLabel')}</Text>
                <View style={[s.fieldCard, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                  <Ionicons name="call-outline" size={16} color={theme.hint} />
                  <TextInput
                    ref={phoneRef}
                    style={[s.field, { color: theme.foreground }]}
                    value={recipientPhone}
                    onChangeText={val => setRecipientPhone(val.replace(/\D/g, '').slice(0, 11))}
                    keyboardType="phone-pad"
                    placeholder="08012345678"
                    placeholderTextColor={theme.hint}
                    maxLength={11}
                    autoFocus
                    returnKeyType="search"
                    onSubmitEditing={lookUpRecipient}
                  />
                  {recipientPhone.length > 0 && (
                    <TouchableOpacity onPress={() => setRecipientPhone('')}>
                      <Ionicons name="close-circle" size={18} color={theme.hint} />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={[s.infoBox, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                  <View style={s.infoRow}>
                    <Ionicons name="people-outline" size={13} color={theme.hint} />
                    <Text style={[s.infoTxt, { color: theme.hint }]}>{t('transfer.infoRegisteredAccount')}</Text>
                  </View>
                  <View style={s.infoRow}>
                    <Ionicons name="lock-closed-outline" size={13} color={theme.hint} />
                    <Text style={[s.infoTxt, { color: theme.hint }]}>{t('transfer.infoApproval')}</Text>
                  </View>
                  <View style={s.infoRow}>
                    <Ionicons name="cash-outline" size={13} color={accent} />
                    <Text style={[s.infoTxt, { color: theme.hint }]}>{t('transfer.infoMinimum', { amount: formatMoney(50) })}</Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[s.nextBtn, {
                    backgroundColor: recipientPhone.length >= 10 ? accent : theme.border,
                    opacity: lookingUp ? 0.7 : 1,
                  }]}
                  onPress={lookUpRecipient}
                  disabled={recipientPhone.length < 10 || lookingUp}
                >
                  {lookingUp
                    ? <ActivityIndicator color={recipientPhone.length >= 10 ? '#fff' : theme.hint} />
                    : <Text style={[s.nextBtnTxt, { color: recipientPhone.length >= 10 ? '#fff' : theme.hint }]}>
                        {t('transfer.findRecipientBtn')}
                      </Text>
                  }
                </TouchableOpacity>
              </View>
            )}

            {/* ── STEP 2: Amount ────────────────────────────────────────── */}
            {step === 2 && (
              <View>
                {/* Recipient badge */}
                <View style={[s.recipientBadge, { backgroundColor: '#5DAA7212', borderColor: '#5DAA7240' }]}>
                  <View style={[s.recipientAvatar, { backgroundColor: accent + '20' }]}>
                    <Ionicons name="person" size={18} color={accent} />
                  </View>
                  <View>
                    <Text style={[s.recipientName, { color: theme.foreground }]}>{recipientInfo?.name}</Text>
                    <Text style={[s.recipientPhone, { color: theme.hint }]}>{recipientInfo?.phone}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setStep(1)} style={{ marginLeft: 'auto' }}>
                    <Ionicons name="pencil-outline" size={14} color={theme.hint} />
                  </TouchableOpacity>
                </View>

                <Text style={[s.label, { color: theme.hint }]}>{t('transfer.amountToSend')}</Text>
                <View style={[s.amountCard, {
                  backgroundColor: theme.backgroundAlt,
                  borderColor: amtNum > 0 ? accent + '70' : theme.border,
                }]}>
                  <Text style={[s.currencySymbol, { color: accent }]}>{currencySymbol}</Text>
                  <TextInput
                    style={[s.amountInput, { color: theme.foreground }]}
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={theme.hint}
                    maxLength={7}
                    autoFocus
                  />
                  {amtNum > 0 && (
                    <TouchableOpacity onPress={() => setAmount('')}>
                      <Ionicons name="close-circle" size={20} color={theme.hint} />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={s.quickGrid}>
                  {QUICK_AMOUNTS.map(q => {
                    const sel = parseFloat(amount) === q;
                    return (
                      <TouchableOpacity
                        key={q}
                        style={[s.quickBtn, {
                          backgroundColor: sel ? accent : theme.backgroundAlt,
                          borderColor:     sel ? accent : theme.border,
                        }]}
                        onPress={() => setAmount(String(q))}
                      >
                        <Text style={[s.quickTxt, { color: sel ? '#fff' : theme.foreground }]}>
                          {formatMoney(q)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[s.label, { color: theme.hint }]}>{t('transfer.noteOptional')}</Text>
                <View style={[s.noteField, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                  <TextInput
                    style={[s.field, { color: theme.foreground }]}
                    value={note}
                    onChangeText={val => setNote(val.slice(0, 200))}
                    placeholder={t('transfer.notePlaceholder')}
                    placeholderTextColor={theme.hint}
                    multiline
                    returnKeyType="done"
                  />
                </View>

                <TouchableOpacity
                  style={[s.nextBtn, { backgroundColor: amtNum >= 50 && amtNum <= balance ? accent : theme.border }]}
                  onPress={handleAmountNext}
                  disabled={amtNum < 50 || amtNum > balance}
                >
                  <Text style={[s.nextBtnTxt, { color: amtNum >= 50 && amtNum <= balance ? '#fff' : theme.hint }]}>
                    {t('transfer.reviewBtn')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── STEP 3: Confirm ───────────────────────────────────────── */}
            {step === 3 && (
              <View>
                <View style={[s.confirmCard, { backgroundColor: theme.backgroundAlt, borderColor: accent + '30' }]}>
                  <Text style={[s.confirmTitle, { color: theme.foreground }]}>{t('transfer.reviewTransfer')}</Text>

                  {[
                    { label: t('transfer.confirmTo'),          value: recipientInfo?.name,    color: accent    },
                    { label: t('transfer.confirmPhone'),        value: recipientInfo?.phone,   color: undefined },
                    { label: t('transfer.confirmAmount'),       value: formatMoney(amtNum), color: accent  },
                    { label: t('transfer.confirmFee'),          value: quoteLoading ? '…' : (quote?.fee > 0 ? formatMoney(quote.fee) : t('walletTopUp.free')), color: quote?.fee > 0 ? undefined : '#5DAA72' },
                    ...(quote?.fee > 0 ? [{ label: t('transfer.confirmYouPay'), value: formatMoney(quote.total), color: accent }] : []),
                    { label: t('transfer.confirmTheyReceive'), value: formatMoney(amtNum), color: accent  },
                    ...(note ? [{ label: t('transfer.confirmNote'), value: note, color: undefined }] : []),
                  ].map(({ label, value, color }) => (
                    <View key={label} style={[s.confirmRow, { borderBottomColor: theme.border }]}>
                      <Text style={[s.confirmLbl, { color: theme.hint }]}>{label}</Text>
                      <Text style={[s.confirmVal, { color: color ?? theme.foreground }]} numberOfLines={2}>
                        {value}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={[s.pendingNote, { backgroundColor: '#A78BFA0D', borderColor: '#A78BFA30' }]}>
                  <Ionicons name="time-outline" size={16} color={theme.accent} />
                  <Text style={[s.pendingNoteTxt, { color: theme.hint }]}>
                    {t('transfer.pendingNoteTxt')}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[s.nextBtn, { backgroundColor: btnBg, opacity: submitting ? 0.7 : 1 }]}
                  onPress={handleSubmit}
                  disabled={submitting || quoteLoading}
                >
                  {submitting
                    ? <ActivityIndicator color={btnText} />
                    : <>
                        <Ionicons name="paper-plane-outline" size={18} color={btnText} />
                        <Text style={[s.nextBtnTxt, { color: btnText }]}>{t('transfer.sendAmount', { amount: formatMoney(amtNum) })}</Text>
                      </>
                  }
                </TouchableOpacity>
              </View>
            )}

          </Animated.View>

          <View style={{ height: 20 }} />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root:           { flex: 1 },
  header:         { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1 },
  backBtn:        { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle:    { fontSize: 17, fontWeight: '900' },
  headerSub:      { fontSize: 11, marginTop: 1 },

  // KEY: scroll content — paddingBottom set dynamically with insets.bottom
  scroll:         { paddingHorizontal: 20, paddingTop: 18 },

  noticeCard:     { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 12, borderWidth: 1, padding: 12, marginBottom: 16 },
  noticeTxt:      { flex: 1, fontSize: 12, lineHeight: 18 },

  balancePill:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 22 },
  balanceLbl:     { fontSize: 11, fontWeight: '600' },
  balanceAmt:     { fontSize: 16, fontWeight: '900' },

  label:          { fontSize: 10, fontWeight: '800', letterSpacing: 2.5, marginBottom: 10 },

  fieldCard:      { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 14, marginBottom: 18 },
  field:          { flex: 1, fontSize: 15, fontWeight: '600' },

  infoBox:        { borderRadius: 14, borderWidth: 1, padding: 14, gap: 10, marginBottom: 22 },
  infoRow:        { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoTxt:        { fontSize: 12, flex: 1 },

  recipientBadge: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 20 },
  recipientAvatar:{ width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  recipientName:  { fontSize: 14, fontWeight: '800' },
  recipientPhone: { fontSize: 11, marginTop: 2 },

  amountCard:     { flexDirection: 'row', alignItems: 'center', borderRadius: 18, borderWidth: 1.5, paddingHorizontal: 18, paddingVertical: 4, marginBottom: 18 },
  currencySymbol: { fontSize: 28, fontWeight: '900', marginRight: 6 },
  amountInput:    { flex: 1, fontSize: 38, fontWeight: '900', paddingVertical: 14 },

  quickGrid:      { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 22 },
  quickBtn:       { borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 9 },
  quickTxt:       { fontSize: 13, fontWeight: '700' },

  noteField:      { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 22, minHeight: 60 },

  confirmCard:    { borderRadius: 18, borderWidth: 1, padding: 18, marginBottom: 16 },
  confirmTitle:   { fontSize: 15, fontWeight: '900', marginBottom: 14 },
  confirmRow:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 11, borderBottomWidth: 1 },
  confirmLbl:     { fontSize: 13, flex: 1 },
  confirmVal:     { fontSize: 14, fontWeight: '700', maxWidth: '55%', textAlign: 'right' },

  pendingNote:    { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 20 },
  pendingNoteTxt: { flex: 1, fontSize: 12, lineHeight: 18 },

  nextBtn:        { borderRadius: 16, height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  nextBtnTxt:     { fontSize: 16, fontWeight: '900' },
});