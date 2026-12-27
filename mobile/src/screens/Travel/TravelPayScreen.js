// mobile/src/screens/Travel/TravelPayScreen.js
// Pay for a booking from the wallet: the deposit, the balance, or any amount in between. Used right after holding seats
// (with a countdown) and later from the trip screen for part payments.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { withTxnPin } from '../../utils/pinFlow';
import { money, dateText } from '../TagAlong/tagFormat';

const newKey = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export default function TravelPayScreen({ navigation, route }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const id = route.params.bookingId;
  const [b, setB] = useState(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState('first');   // first | full | other
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(null);
  const key = useRef(newKey());                    // one key per attempt: a repeated tap cannot charge twice

  const load = useCallback(() => travelAPI.booking(id).then((r) => setB(r?.data?.booking)).catch((e) => setError(e?.message || 'Could not load.')), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!b?.holdExpiresAt || b.status !== 'HELD') { setLeft(null); return undefined; }
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(b.holdExpiresAt) - Date.now()) / 1000)));
    tick(); const h = setInterval(tick, 1000); return () => clearInterval(h);
  }, [b]);

  const held = b?.status === 'HELD';
  const first = b ? (held ? b.depositAmount : Math.min(b.minPart, b.outstanding)) : 0;
  const amount = !b ? 0 : choice === 'full' ? b.outstanding : choice === 'other' ? Number(String(other).replace(/[^0-9.]/g, '')) : (held ? b.depositAmount : b.outstanding);

  const pay = async () => {
    if (!b || !(amount > 0)) return;
    setBusy(true);
    try {
      await withTxnPin((txnPin) => travelAPI.pay(id, { amount, idempotencyKey: key.current, txnPin }));
      key.current = newKey();
      navigation.replace('TravelTrip', { id });
    } catch (e) {
      if (e?.code === 'TRAVEL_TERMS_REQUIRED') navigation.navigate('TravelTerms');
      else if (e?.code === 'TRAVEL_INSUFFICIENT_FUNDS') Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), t('travel.topUp', { defaultValue: 'Your wallet balance is not enough. Top up your wallet and try again.' }));
      else { if (e?.code && e.code !== 'TRAVEL_BOOKING_CHANGED') key.current = newKey(); Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), e?.message || 'Payment failed.'); load(); }
    } finally { setBusy(false); }
  };

  const opt = (k, title, sub, amt) => (
    <TouchableOpacity key={k} onPress={() => setChoice(k)} style={[s.opt, { borderColor: choice === k ? theme.accent : theme.border, backgroundColor: theme.card }]}>
      <Ionicons name={choice === k ? 'radio-button-on' : 'radio-button-off'} size={22} color={choice === k ? theme.accent : theme.hint} />
      <View style={{ flex: 1 }}><Text style={{ color: theme.foreground, fontWeight: '800' }}>{title}</Text>{!!sub && <Text style={{ color: theme.hint }}>{sub}</Text>}</View>
      {amt !== undefined && <Text style={{ color: theme.foreground, fontWeight: '800' }}>{money(amt, b.currency)}</Text>}
    </TouchableOpacity>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[s.head, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800' }}>{t('travel.pay', { defaultValue: 'Pay' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!b && !error && <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} />}
      {!!error && <Text style={{ color: theme.hint, padding: 20 }}>{error}</Text>}
      {b && (
        <>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 120, gap: 12 }} keyboardShouldPersistTaps="handled">
            <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{b.event?.title}</Text>
            <Text style={{ color: theme.hint }}>{b.qty} {b.qty === 1 ? t('travel.seat', { defaultValue: 'seat' }) : t('travel.seatsWord', { defaultValue: 'seats' })} · {b.ref}</Text>
            {held && left !== null && (<View style={[s.hold, { backgroundColor: left < 120 ? '#fdecea' : theme.card, borderColor: theme.border }]}><Ionicons name="time-outline" size={18} color={left < 120 ? '#c0392b' : theme.accent} /><Text style={{ color: theme.foreground, fontWeight: '700' }}>{left > 0 ? t('travel.holding', { defaultValue: 'Your seats are held for {{t}}', t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }) : t('travel.holdOver', { defaultValue: 'Your hold has run out. Go back and book again.' })}</Text></View>)}
            <View style={[s.sum, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <View style={s.row}><Text style={{ color: theme.hint }}>{t('travel.total', { defaultValue: 'Total' })}</Text><Text style={{ color: theme.foreground, fontWeight: '800' }}>{money(b.total, b.currency)}</Text></View>
              <View style={s.row}><Text style={{ color: theme.hint }}>{t('travel.paidSoFar', { defaultValue: 'Paid so far' })}</Text><Text style={{ color: theme.foreground }}>{money(b.paidTotal, b.currency)}</Text></View>
              <View style={s.row}><Text style={{ color: theme.hint }}>{t('travel.toPay', { defaultValue: 'Still to pay' })}</Text><Text style={{ color: theme.foreground, fontWeight: '800' }}>{money(b.outstanding, b.currency)}</Text></View>
              {!!b.balanceDueAt && !held && <View style={s.row}><Text style={{ color: theme.hint }}>{t('travel.balanceBy', { defaultValue: 'Balance due by' })}</Text><Text style={{ color: theme.foreground }}>{dateText(b.balanceDueAt)}</Text></View>}
            </View>
            {held && b.planAvailable && opt('first', t('travel.depositOpt', { defaultValue: 'Pay the deposit' }), t('travel.depositSub', { defaultValue: 'Holds your seats. The rest is due later.' }), b.depositAmount)}
            {!held && opt('first', t('travel.balanceOpt', { defaultValue: 'Pay everything that is left' }), null, b.outstanding)}
            {held && !b.planAvailable && opt('first', t('travel.fullOpt', { defaultValue: 'Pay in full now' }), t('travel.payFull', { defaultValue: 'This one is paid in full when you book.' }), b.outstanding)}
            {held && b.planAvailable && b.outstanding > first && opt('full', t('travel.fullOpt', { defaultValue: 'Pay in full now' }), t('travel.fullSub', { defaultValue: 'Nothing more to pay later.' }), b.outstanding)}
            {!held && b.outstanding > b.minPart && opt('other', t('travel.otherOpt', { defaultValue: 'Pay another amount' }), t('travel.otherSub', { defaultValue: 'At least {{m}}', m: money(b.minPart, b.currency) }))}
            {held && b.planAvailable && opt('other', t('travel.otherOpt', { defaultValue: 'Pay another amount' }), t('travel.otherSubHeld', { defaultValue: 'At least the deposit' }))}
            {choice === 'other' && <TextInput value={other} onChangeText={setOther} keyboardType="numeric" placeholder={t('travel.amountHint', { defaultValue: 'Amount' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />}
          </ScrollView>
          <View style={[s.bar, { paddingBottom: insets.bottom + 12, backgroundColor: theme.background, borderTopColor: theme.border }]}>
            <View style={{ flex: 1 }}><Text style={{ color: theme.hint, fontSize: 12 }}>{t('travel.payNow', { defaultValue: 'Pay now' })}</Text><Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 18 }}>{money(amount || 0, b.currency)}</Text></View>
            <TouchableOpacity disabled={busy || !(amount > 0) || (held && left === 0)} onPress={pay} style={[s.cta, { backgroundColor: busy || !(amount > 0) || (held && left === 0) ? theme.border : theme.accent }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.payWallet', { defaultValue: 'Pay from wallet' })}</Text>}</TouchableOpacity>
          </View>
        </>)}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 8 },
  hold: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 1 },
  sum: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 }, row: { flexDirection: 'row', justifyContent: 'space-between' },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 16, padding: 14 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 18 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  cta: { paddingHorizontal: 20, paddingVertical: 14, borderRadius: 14, minWidth: 150, alignItems: 'center' },
});
