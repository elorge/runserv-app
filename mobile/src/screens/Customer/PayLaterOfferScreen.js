// mobile/src/screens/Customer/PayLaterOfferScreen.js — one bank's pay-later offer: terms, consent, account number, one-time code, result.
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { payLaterAPI } from '../../services/api';
import { feeLabel, termLabel, unwrap } from '../../utils/payLater';
import { isValidNuban, normaliseAccount } from '../../utils/nuban';
import { AuthHead, PrimaryButton, GhostButton } from '../../components/auth/AuthKit';

import { useTranslation } from 'react-i18next';
export default function PayLaterOfferScreen({ navigation, route }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { formatMoney } = useCurrency();
  const insets = useSafeAreaInsets();
  const [offer, setOffer] = useState(route.params?.offer);
  const [account, setAccount] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const waiting = offer?.state === 'PENDING';

  // A bank that reviews first answers later (response box). While we wait, ask our server every 5 s; it also notifies the customer.
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(async () => {
      try { const o = (unwrap(await payLaterAPI.offers()).offers ?? []).find((x) => x.offerId === offer.offerId); if (o && o.state !== 'PENDING') setOffer(o); } catch { /* next tick */ }
    }, 5000);
    return () => clearInterval(t);
  }, [waiting, offer?.offerId]);
  if (!offer) return null;

  const eligible = offer.state === 'ELIGIBLE';
  const declined = offer.state === 'INELIGIBLE';
  const needCode = offer.state === 'OTP_REQUIRED';
  const acctOk = isValidNuban(account, offer.bankCode);

  const call = async (fn, after) => {
    setBusy(true); setError(null);
    try { setOffer(unwrap(await fn()).offer); after?.(); }
    catch (e) { setError(e?.message || 'Something went wrong. Please try again.'); }
    finally { setBusy(false); }
  };
  const sendAccount = () => {
    if (!acctOk) return setError(t('ui.PayLaterOfferScreen.enterYour10DigitAccount'));
    call(() => payLaterAPI.check(offer.offerId, { accountNumber: normaliseAccount(account) }), () => setAccount(''));   // never kept on the phone after sending
  };
  const sendCode = () => call(() => payLaterAPI.verify(offer.offerId, { code: code.trim() }), () => setCode(''));

  const Field = ({ value, onChange, placeholder, max, label }) => (
    <TextInput value={value} onChangeText={(v) => onChange(v.replace(/[^0-9]/g, '').slice(0, max))} placeholder={placeholder} placeholderTextColor={theme.hint}
      keyboardType="number-pad" maxLength={max} accessibilityLabel={label} autoComplete="off" importantForAutofill="no" textContentType="oneTimeCode"
      style={[s.input, { color: theme.foreground, borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} />
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('ui.PayLaterOfferScreen.back')} style={s.back}>
          <Ionicons name="arrow-back" size={22} color={theme.foreground} />
        </TouchableOpacity>
        <AuthHead theme={theme} eyebrow={offer.isTest ? 'Test bank · simulation' : offer.bankName} title={t('ui.PayLaterOfferScreen.rideNowPayLater')}
          sub={offer.description || `${offer.bankName} pays for your ride now. You repay the bank later.`} />

        <View style={[s.box, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
          <Row theme={theme} k="Bank" v={offer.bankName} />
          <Row theme={theme} k="Fee" v={feeLabel(offer)} />
          <Row theme={theme} k="Repayment" v={termLabel(offer)} />
          {offer.maxLimit != null && <Row theme={theme} k="Up to" v={formatMoney(offer.maxLimit)} />}
        </View>

        {eligible && (
          <View style={[s.result, { borderColor: theme.accent, backgroundColor: theme.accent + '14' }]} accessibilityLiveRegion="polite">
            <Ionicons name="checkmark-circle" size={22} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[s.rt, { color: theme.foreground }]}>{t('ui.PayLaterOfferScreen.youAreEligible')}</Text>
              <Text style={[s.rs, { color: theme.hint }]}>{offer.available != null ? `${formatMoney(offer.available)} available for rides.` : 'Choose Pay later when you book.'}{offer.accountLast4 ? ` Account ending ${offer.accountLast4}.` : ''}</Text>
            </View>
          </View>)}
        {waiting && (
          <View style={[s.result, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} accessibilityLiveRegion="polite">
            <ActivityIndicator color={theme.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[s.rt, { color: theme.foreground }]}>Waiting for {offer.bankName}</Text>
              <Text style={[s.rs, { color: theme.hint }]}>{t('ui.PayLaterOfferScreen.theBankIsReviewingYour')}</Text>
            </View>
          </View>)}
        {declined && (
          <View style={[s.result, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} accessibilityLiveRegion="polite">
            <Ionicons name="information-circle" size={22} color={theme.hint} />
            <View style={{ flex: 1 }}>
              <Text style={[s.rt, { color: theme.foreground }]}>{t('ui.PayLaterOfferScreen.notEligibleRightNow')}</Text>
              <Text style={[s.rs, { color: theme.hint }]}>{offer.reason || 'The bank could not approve you at this time. You can still pay another way.'}</Text>
            </View>
          </View>)}

        {/* Step 1: the account number */}
        {!eligible && !waiting && !needCode && (
          <View style={{ marginBottom: 12 }}>
            <Text style={[s.label, { color: theme.foreground }]}>Your {offer.bankName} account number</Text>
            <Field value={account} onChange={setAccount} placeholder={t('ui.PayLaterOfferScreen.s10DigitAccountNumber')} max={10} label={t('ui.PayLaterOfferScreen.accountNumber')} />
            <Text style={[s.consent, { color: theme.hint }]}>
              We send your account number, name, phone number and email to {offer.bankName} so it can check your eligibility. {offer.verification === 'NONE' ? '' : `${offer.bankName} then texts a one-time code to the phone registered on that account. `}We do not keep your account number. The bank decides, and it is subject to the bank's approval.
            </Text>
            {offer.isTest && <Text style={[s.consent, { color: theme.accent }]}>Test Bank: any 10 digits work (not starting 000). The code is 123456.</Text>}
          </View>)}

        {/* Step 2: the one-time code */}
        {needCode && (
          <View style={{ marginBottom: 12 }}>
            <Text style={[s.label, { color: theme.foreground }]}>Enter the code from {offer.bankName}</Text>
            <Text style={[s.consent, { color: theme.hint }]}>We asked {offer.bankName} to text a code to the phone registered on the account{offer.accountLast4 ? ` ending ${offer.accountLast4}` : ''}. It expires in 10 minutes.</Text>
            <Field value={code} onChange={setCode} placeholder={t('ui.PayLaterOfferScreen.code')} max={8} label={t('ui.PayLaterOfferScreen.oneTimeCode')} />
            {offer.isTest && <Text style={[s.consent, { color: theme.accent }]}>Test Bank: the code is 123456.</Text>}
          </View>)}

        {!!error && <Text style={s.err} accessibilityLiveRegion="polite">{error}</Text>}

        {eligible
          ? <PrimaryButton theme={theme} label={t('ui.PayLaterOfferScreen.bookARide')} onPress={() => navigation.navigate('RequestRide', { payLaterLineId: offer.creditLineId })} />
          : waiting ? null
          : needCode
            ? <PrimaryButton theme={theme} label={t('ui.PayLaterOfferScreen.verify')} busy={busy} disabled={code.trim().length < 4} onPress={sendCode} />
            : <PrimaryButton theme={theme} label={offer.verification === 'NONE' ? 'I agree, check my eligibility' : 'I agree, send me a code'} busy={busy} disabled={!acctOk} onPress={sendAccount} />}
        {eligible && <GhostButton theme={theme} onPress={() => setOffer({ ...offer, state: 'UNCHECKED' })} style={{ marginTop: 10 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('ui.PayLaterOfferScreen.useADifferentAccount')}</Text></GhostButton>}
        {needCode && <GhostButton theme={theme} onPress={() => setOffer({ ...offer, state: 'UNCHECKED' })} style={{ marginTop: 10 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('ui.PayLaterOfferScreen.useADifferentAccount')}</Text></GhostButton>}

        <Text style={[s.fine, { color: theme.hint }]}>{offer.disclaimer}</Text>
      </ScrollView>
    </View>
  );
}

const Row = ({ theme, k, v }) => (
  <View style={s.row}><Text style={{ color: theme.hint, fontSize: 13 }}>{k}</Text><Text style={{ color: theme.foreground, fontSize: 14, fontWeight: '700' }}>{v}</Text></View>
);
const s = StyleSheet.create({
  back: { width: 44, height: 44, justifyContent: 'center' },
  box: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 10, marginBottom: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  result: { flexDirection: 'row', gap: 12, alignItems: 'center', borderWidth: 1.5, borderRadius: 16, padding: 14, marginBottom: 14 },
  rt: { fontSize: 15, fontWeight: '800' }, rs: { fontSize: 12, marginTop: 2 },
  label: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  input: { height: 54, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, fontSize: 18, letterSpacing: 2 },
  err: { color: '#E05555', fontSize: 13, marginBottom: 10 },
  consent: { fontSize: 12, lineHeight: 18, marginTop: 8 },
  fine: { fontSize: 11, lineHeight: 16, marginTop: 18 },
});
