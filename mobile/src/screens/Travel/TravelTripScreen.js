// mobile/src/screens/Travel/TravelTripScreen.js
// One booking: what is paid, what is due, pay more, automatic payment, withdraw (with the exact amounts first), transfer the seat, history.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert, Switch, TextInput, Modal, Share } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money, dateText, timeText } from '../TagAlong/tagFormat';
import { STATUS_LABEL } from './MyTripsScreen';

const TL = { HELD: 'Seats held', DEPOSIT_PAID: 'Deposit paid', PART_PAID: 'Payment received', PAID_IN_FULL: 'Paid in full', HOLD_EXPIRED: 'Hold ran out', WITHDRAWN: 'Cancelled', LAPSED: 'Lapsed', EVENT_CANCELLED: 'Event cancelled', RESALE_REFUND: 'Seat resold, money returned', STAFF_REFUND: 'Refund from Runserv', TRANSFERRED: 'Seat transferred', ATTENDED: 'Checked in', NO_SHOW: 'Marked as missed' };

export default function TravelTripScreen({ navigation, route }) {
  const id = route.params.id;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [b, setB] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => travelAPI.booking(id).then((r) => { setB(r?.data?.booking); setError(''); }).catch((e) => setError(e?.message || 'Could not load.')), [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const [grp, setGrp] = useState(null);
  const [info, setInfo] = useState(null);
  useFocusEffect(useCallback(() => { travelAPI.tripInfo(id).then((r) => setInfo(r?.data || null)).catch(() => {}); }, [id]));
  const eventId = b?.event?.id;
  const canInvite = b && ['HELD', 'RESERVED', 'PAID', 'COMPLETED'].includes(b.status) && b.event?.status === 'PUBLISHED' && !b.fromGroupLink;
  useFocusEffect(useCallback(() => { if (eventId && canInvite) travelAPI.inviteStatus(eventId).then((r) => setGrp(r?.data || null)).catch(() => {}); }, [eventId, canInvite]));
  const invite = async () => {
    try {
      let inv = grp?.invite;
      if (!inv) { const r = await travelAPI.invite(eventId, {}); inv = r?.data?.invite; setGrp({ invite: inv, members: [] }); }
      const url = `https://api.runserv.org${inv.path}`;
      await Share.share({ message: `Come with me: ${inv.eventTitle}. Book your own seat and pay small small. Group code ${inv.code}\n${url}`, url });
    } catch (x) { if (x?.message && !/cancel|dismiss/i.test(x.message)) Alert.alert(title, x.message); }
  };
  const rate = async (n) => { try { await travelAPI.rate(id, { rating: n }); await load(); } catch (x) { Alert.alert(title, x?.message || 'Could not save your rating.'); } };

  const cancel = async () => {
    let q; try { q = (await travelAPI.cancelQuote(id))?.data?.quote; } catch (e) { Alert.alert(title, e?.message || 'Could not check the cancellation.'); return; }
    const body = q.paid === 0 ? t('travel.cancelHold', { defaultValue: 'Release your held seats?' })
      : `${t('travel.youPaid', { defaultValue: 'You have paid' })} ${money(q.paid, q.currency)}.\n${t('travel.youLose', { defaultValue: 'You lose' })} ${money(q.forfeit, q.currency)}.\n${t('travel.youGet', { defaultValue: 'You get back' })} ${money(q.refund, q.currency)}.${q.resaleNote ? `\n\n${q.resaleNote}` : ''}`;
    Alert.alert(t('travel.cancelTitle', { defaultValue: 'Cancel this booking?' }), body, [
      { text: t('travel.keep', { defaultValue: 'Keep booking' }), style: 'cancel' },
      { text: t('travel.confirmCancel', { defaultValue: 'Cancel booking' }), style: 'destructive', onPress: async () => {
        try { await travelAPI.cancel(id, { expectedRefund: q.refund, expectedForfeit: q.forfeit }); await load(); }
        catch (e) { Alert.alert(title, e?.message || 'Could not cancel.'); if (e?.code === 'TRAVEL_QUOTE_CHANGED') cancel(); }
      } },
    ]);
  };
  const toggleAuto = async (on) => { try { const r = await travelAPI.autopay(id, on); setB(r?.data?.booking); } catch (e) { Alert.alert(title, e?.message || 'Could not change that.'); } };
  const transfer = async () => {
    const v = to.trim(); if (!v) return;
    setBusy(true);
    try { await travelAPI.transfer(id, v.includes('@') ? { email: v } : /^RS-/i.test(v) ? { publicId: v } : { phone: v }); setSheet(false); setTo(''); await load(); Alert.alert(title, t('travel.transferred', { defaultValue: 'Seat transferred.' })); }
    catch (e) { Alert.alert(title, e?.message || 'Could not transfer.'); } finally { setBusy(false); }
  };

  const Row = ({ k, v, bold }) => (<View style={s.row}><Text style={{ color: theme.hint, flex: 1 }}>{k}</Text><Text style={{ color: theme.foreground, fontWeight: bold ? '800' : '600' }}>{v}</Text></View>);
  const live = b && ['RESERVED', 'PAID'].includes(b.status);
  const pct = b && b.total > 0 ? Math.min(100, Math.round((b.paidTotal / b.total) * 100)) : 0;
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.navigate('MyTrips')} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800' }}>{b?.ref || t('travel.trip', { defaultValue: 'Trip' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!b && !error && <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} />}
      {!!error && <Text style={{ color: theme.hint, padding: 20 }}>{error}</Text>}
      {b && (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40, gap: 14 }}>
          <View>
            <Text style={{ color: theme.foreground, fontSize: 22, fontWeight: '800' }}>{b.event?.title}</Text>
            <Text style={{ color: theme.hint, marginTop: 2 }}>{dateText(b.event?.startAt)}, {timeText(b.event?.startAt)}{b.event?.city ? ` · ${b.event.city}` : ''}</Text>
            <Text style={{ color: live ? theme.accent : theme.hint, fontWeight: '800', marginTop: 6 }}>{STATUS_LABEL[b.status] || b.status}</Text>
          </View>
          <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <View style={[s.bar, { backgroundColor: theme.border }]}><View style={[s.fill, { width: `${pct}%`, backgroundColor: theme.accent }]} /></View>
            <Row k={t('travel.total', { defaultValue: 'Total' })} v={money(b.total, b.currency)} bold />
            <Row k={t('travel.paidSoFar', { defaultValue: 'Paid so far' })} v={money(b.paidTotal, b.currency)} />
            {b.outstanding > 0 && <Row k={t('travel.toPay', { defaultValue: 'Still to pay' })} v={money(b.outstanding, b.currency)} bold />}
            {b.status === 'RESERVED' && !!b.balanceDueAt && <Row k={t('travel.balanceBy', { defaultValue: 'Balance due by' })} v={`${dateText(b.balanceDueAt)}`} />}
            {b.status === 'RESERVED' && !!b.graceEndsAt && <Text style={{ color: theme.hint }}>{t('travel.graceLine', { defaultValue: 'You then have until {{d}} before the booking lapses.', d: `${dateText(b.graceEndsAt)}, ${timeText(b.graceEndsAt)}` })}</Text>}
            {b.forfeitedTotal > 0 && <Row k={t('travel.kept', { defaultValue: 'Kept as cancellation charge' })} v={money(b.forfeitedTotal, b.currency)} />}
            {b.refundedTotal > 0 && <Row k={t('travel.refunded', { defaultValue: 'Refunded to your wallet' })} v={money(b.refundedTotal, b.currency)} />}
          </View>
          {(b.status === 'RESERVED') && <TouchableOpacity onPress={() => navigation.navigate('TravelPay', { bookingId: b.id })} style={[s.cta, { backgroundColor: theme.accent }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.payMore', { defaultValue: 'Pay more' })}</Text></TouchableOpacity>}
          {b.status === 'HELD' && b.canPay && <TouchableOpacity onPress={() => navigation.navigate('TravelPay', { bookingId: b.id })} style={[s.cta, { backgroundColor: theme.accent }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.finishPay', { defaultValue: 'Finish paying' })}</Text></TouchableOpacity>}
          {b.status === 'RESERVED' && (
            <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
              <View style={{ flex: 1 }}><Text style={{ color: theme.foreground, fontWeight: '800' }}>{t('travel.autoPay', { defaultValue: 'Pay the balance automatically' })}</Text><Text style={{ color: theme.hint }}>{t('travel.autoPaySub', { defaultValue: 'Taken from your wallet at 9am on the due date. Keep enough in your wallet.' })}</Text></View>
              <Switch value={!!b.autoPay} onValueChange={toggleAuto} />
            </View>)}
          {b.event?.isInternational && ['RESERVED', 'PAID', 'COMPLETED'].includes(b.status) && (
            <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={[s.h, { color: theme.foreground }]}>{t('travel.passports', { defaultValue: 'Passport details and documents' })}</Text>
              <Text style={{ color: theme.hint }}>{t('travel.passportsSub', { defaultValue: 'Your travel partner needs these to book flights and visas. They are kept private and deleted after the trip.' })}</Text>
              <TouchableOpacity onPress={() => navigation.navigate('TravelTravellers', { bookingId: b.id, title: b.event?.title })} style={[s.cta, { backgroundColor: theme.accent, marginTop: 6 }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.addPassports', { defaultValue: 'Add or check details' })}</Text></TouchableOpacity>
            </View>)}
          <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{t('travel.going', { defaultValue: 'Who is going' })}</Text>
            {(b.attendees || []).map((a, i) => <Text key={i} style={{ color: theme.foreground }}>{a.name}</Text>)}
          </View>
            <TouchableOpacity onPress={() => navigation.navigate('SubmitTicket', { category: 'travel', refType: 'TRAVEL_BOOKING', refId: b.id, refLabel: b.ref, subject: 'Help with booking ' + b.ref })} style={[s.ghost, { borderColor: theme.border, marginBottom: 10 }]}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('support.getHelpBooking', { defaultValue: 'Get help with this booking' })}</Text></TouchableOpacity>
          {(b.canTransfer || b.canCancel) && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {b.canTransfer && <TouchableOpacity onPress={() => setSheet(true)} style={[s.ghost, { borderColor: theme.border }]}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('travel.transfer', { defaultValue: 'Transfer seat' })}</Text></TouchableOpacity>}
              {b.canCancel && <TouchableOpacity onPress={cancel} style={[s.ghost, { borderColor: '#c0392b' }]}><Text style={{ color: '#c0392b', fontWeight: '700' }}>{b.status === 'HELD' ? t('travel.release', { defaultValue: 'Release seats' }) : t('travel.cancelBooking', { defaultValue: 'Cancel booking' })}</Text></TouchableOpacity>}
            </View>)}
          {info && (info.pickup || info.pickupText || info.shuttles.length > 0 || info.updates.length > 0) && (
            <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={[s.h, { color: theme.foreground }]}>{t('travel.gettingThere', { defaultValue: 'Getting there' })}</Text>
              {(info.pickup || info.pickupText) && <Text style={{ color: theme.foreground }}>{t('travel.pickupAt', { defaultValue: 'Pickup' })}: <Text style={{ fontWeight: '800' }}>{info.pickup ? `${info.pickup.name}${info.pickup.time ? ` at ${info.pickup.time}` : ''}` : info.pickupText}</Text></Text>}
              {!!info.pickup?.address && <Text style={{ color: theme.hint }}>{info.pickup.address}</Text>}
              {info.boarded && <Text style={{ color: '#2e9e5b', fontWeight: '700' }}>{t('travel.onBoard', { defaultValue: 'You are checked in.' })}</Text>}
              {info.shuttles.map((x, i) => (<View key={i} style={{ marginTop: 4 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{x.label}{x.plate ? ` · ${x.plate}` : ''}</Text><Text style={{ color: theme.hint }}>{[x.fleetName, x.driverName, x.driverPhone].filter(Boolean).join(' · ')}</Text></View>))}
              {info.updates.length > 0 && <Text style={{ color: theme.foreground, fontWeight: '800', marginTop: 8 }}>{t('travel.updates', { defaultValue: 'Updates' })}</Text>}
              {info.updates.map((u) => (<View key={u.id} style={{ borderLeftWidth: 3, borderLeftColor: u.kind === 'URGENT' ? '#c0392b' : u.kind === 'DELAY' ? '#e67e22' : theme.accent, paddingLeft: 8, marginTop: 4 }}><Text style={{ color: theme.foreground }}>{u.message}</Text><Text style={{ color: theme.hint, fontSize: 11 }}>{timeText(u.at)}</Text></View>))}
            </View>)}
          {canInvite && (
            <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={[s.h, { color: theme.foreground }]}>{t('travel.group', { defaultValue: 'Go with friends' })}</Text>
              <Text style={{ color: theme.hint }}>{t('travel.groupSub', { defaultValue: 'Share your link. Each friend books and pays for their own seat. You can see who has joined.' })}</Text>
              {(grp?.members || []).map((m, i) => (<View key={i} style={s.row}><Text style={{ color: theme.foreground }}>{m.name}{m.seats > 1 ? ` +${m.seats - 1}` : ''}</Text><Text style={{ color: m.fullyPaid ? '#2e9e5b' : theme.hint, fontWeight: '700' }}>{m.fullyPaid ? t('travel.paidFull', { defaultValue: 'Paid in full' }) : t('travel.paying', { defaultValue: 'Paying' })}</Text></View>))}
              <TouchableOpacity onPress={invite} style={[s.cta, { backgroundColor: theme.accent, marginTop: 6 }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.inviteBtn', { defaultValue: 'Invite friends' })}</Text></TouchableOpacity>
            </View>)}
          {b.status === 'COMPLETED' && (
            <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={[s.h, { color: theme.foreground }]}>{t('travel.howWas', { defaultValue: 'How was it?' })}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>{[1, 2, 3, 4, 5].map((n) => (<TouchableOpacity key={n} disabled={!!b.rating} onPress={() => rate(n)} hitSlop={6}><Ionicons name={n <= (b.rating || 0) ? 'star' : 'star-outline'} size={32} color={theme.accent} /></TouchableOpacity>))}</View>
              <TouchableOpacity onPress={() => navigation.navigate('TravelPhotos', { eventId, title: b.event?.title, canAdd: true })}><Text style={{ color: theme.accent, fontWeight: '800', marginTop: 8 }}>{t('travel.addPhotos', { defaultValue: 'Add or see photos' })}</Text></TouchableOpacity>
            </View>)}
          <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{t('travel.history', { defaultValue: 'History' })}</Text>
            {(b.timeline || []).map((x, i) => (<View key={i} style={{ marginTop: 6 }}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{TL[x.type] || x.type}{x.data?.amount ? ` · ${money(x.data.amount, b.currency)}` : ''}</Text><Text style={{ color: theme.hint, fontSize: 12 }}>{dateText(x.at)}, {timeText(x.at)}</Text></View>))}
          </View>
        </ScrollView>)}
      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <View style={s.overlay}><View style={[s.sheet, { backgroundColor: theme.background, paddingBottom: insets.bottom + 20 }]}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('travel.transferTitle', { defaultValue: 'Transfer your seat' })}</Text>
          <Text style={{ color: theme.hint, marginVertical: 8 }}>{t('travel.transferSub', { defaultValue: 'Type the email, phone number or Runserv ID of the person. They must have a Runserv account and have opened Travel once. What you paid and what is still owed move with the seat.' })}</Text>
          <TextInput value={to} onChangeText={setTo} autoCapitalize="none" placeholder={t('travel.transferHint', { defaultValue: 'Email, phone or RS-…' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <TouchableOpacity onPress={() => setSheet(false)} style={[s.ghost, { borderColor: theme.border }]}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('travel.close', { defaultValue: 'Close' })}</Text></TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={transfer} style={[s.cta, { backgroundColor: theme.accent, flex: 1 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.transferGo', { defaultValue: 'Transfer' })}</Text>}</TouchableOpacity>
          </View>
        </View></View>
      </Modal>
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  block: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 }, h: { fontSize: 16, fontWeight: '800' }, row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 6 }, fill: { height: 8 },
  cta: { paddingVertical: 14, borderRadius: 14, alignItems: 'center', paddingHorizontal: 16 }, ghost: { flex: 1, paddingVertical: 12, borderRadius: 14, borderWidth: 1, alignItems: 'center', paddingHorizontal: 12 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }, sheet: { padding: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
