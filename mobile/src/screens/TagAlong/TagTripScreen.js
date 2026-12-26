// mobile/src/screens/TagAlong/TagTripScreen.js
// Trip detail and booking: pickup choice, price breakdown, wallet balance, book (payment held) or join the waitlist.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI, walletAPI } from '../../services/api';
import { withTxnPin } from '../../utils/pinFlow';
import { timeText, dateText, money } from './tagFormat';

export default function TagTripScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { id, nearestPickupId } = nav.params;
  const [trip, setTrip] = useState(null);
  const [balance, setBalance] = useState(null);
  const [pickup, setPickup] = useState(nearestPickupId || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    tagAPI.trip(id).then((r) => { const tr = r?.data?.trip; setTrip(tr); setPickup((p) => p || tr?.pickups?.[0]?.id || null); }).catch((e) => setError(e?.message || 'Could not load this trip.'));
    walletAPI.getWallet().then((r) => setBalance(Number(r?.data?.wallet?.balance ?? r?.data?.balance ?? 0))).catch(() => {});
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const book = async () => {
    setBusy(true);
    try {
      await withTxnPin((txnPin) => tagAPI.book(id, { pickupPointId: pickup, txnPin }));
      navigation.replace('MyTagBookings', { justBooked: true });
    } catch (e) {
      if (e?.cancelled) { /* closed the PIN prompt */ }
      else if (e?.code === 'TAG_TERMS_REQUIRED') navigation.navigate('TagTerms', { role: 'RIDER' });
      else if (e?.code === 'TAG_INSUFFICIENT_FUNDS') Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e.message, [{ text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' }, { text: t('tag.topUp', { defaultValue: 'Top up' }), onPress: () => navigation.navigate('WalletTab', { screen: 'WalletTopUp' }) }]);
      else { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not book this seat.'); load(); }
    } finally { setBusy(false); }
  };
  const waitlist = async () => {
    setBusy(true);
    try { await (trip.onWaitlist ? tagAPI.leaveWaitlist(id) : tagAPI.joinWaitlist(id)); load(); }
    catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Something went wrong.'); }
    finally { setBusy(false); }
  };

  const Row = ({ k, v, bold }) => (<View style={s.row}><Text style={{ color: theme.hint }}>{k}</Text><Text style={{ color: theme.foreground, fontWeight: bold ? '800' : '500' }}>{v}</Text></View>);
  const short = trip && balance !== null && balance < trip.total;

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.trip', { defaultValue: 'Trip' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!trip && !error && <ActivityIndicator color={theme.accent} style={{ marginTop: 40 }} />}
      {!!error && <Text style={{ color: '#E05555', padding: 20 }}>{error}</Text>}
      {trip && (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 120 }}>
          <Text style={{ color: theme.hint }}>{dateText(trip.departAt)}</Text>
          <Text style={[s.big, { color: theme.foreground }]}>{timeText(trip.departAt)}</Text>
          <Text style={{ color: theme.foreground, fontSize: 16, marginTop: 4 }}>{trip.from.label} → {trip.to.label}</Text>
          {trip.distanceKm ? <Text style={{ color: theme.hint }}>{trip.distanceKm} km</Text> : null}

          <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{t('tag.driver', { defaultValue: 'Your driver' })}</Text>
            <Text style={{ color: theme.foreground }}>{trip.host?.firstName} {trip.host?.initial}.</Text>
            <Text style={{ color: theme.hint }}>{trip.host?.rating ? `★ ${trip.host.rating.toFixed(1)} (${trip.host.ratingCount}) · ` : ''}{trip.host?.completedTrips} {t('tag.tripsDone', { defaultValue: 'trips' })}</Text>
            <Text style={{ color: theme.hint }}>{trip.vehicle?.colour} {trip.vehicle?.make} {trip.vehicle?.model}. {t('tag.plateAfter', { defaultValue: 'The plate number is shown after you book.' })}</Text>
          </View>

          {trip.direction === 'OUTBOUND' && trip.pickups.length > 0 && (
            <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={[s.h, { color: theme.foreground }]}>{t('tag.pickupAt', { defaultValue: 'Where you will be picked up' })}</Text>
              {trip.pickups.map((p) => { const on = p.id === pickup; return (
                <TouchableOpacity key={p.id} onPress={() => setPickup(p.id)} style={s.pick}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? theme.accent : theme.hint} />
                  <Text style={{ flex: 1, color: theme.foreground }}>{p.label}{p.offsetMinutes ? ` (+${p.offsetMinutes} min)` : ''}</Text>
                </TouchableOpacity>); })}
            </View>
          )}

          <View style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{t('tag.price', { defaultValue: 'Price' })}</Text>
            <Row k={t('tag.seat', { defaultValue: 'Seat' })} v={money(trip.seatPrice, trip.currency)} />
            <Row k={t('tag.serviceFee', { defaultValue: 'Service fee' })} v={money(trip.serviceFee, trip.currency)} />
            <Row k={t('tag.total', { defaultValue: 'Total' })} v={money(trip.total, trip.currency)} bold />
            {balance !== null && <Row k={t('tag.walletBalance', { defaultValue: 'Wallet balance' })} v={money(balance, trip.currency)} />}
            <Text style={{ color: theme.hint, fontSize: 12, marginTop: 8 }}>{t('tag.heldNote', { defaultValue: 'You pay now from your wallet. The money is held by Runserv and goes to the driver after the trip. The driver never collects cash. The price is the same wherever you get off.' })}</Text>
          </View>
        </ScrollView>
      )}
      {trip && !trip.isHost && (
        <View style={[s.bar, { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: insets.bottom + 12 }]}>
          {trip.myBooking ? (
            <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('MyTagBookings')}><Text style={s.btnTxt}>{t('tag.youHaveSeat', { defaultValue: 'You have a seat. View booking' })}</Text></TouchableOpacity>
          ) : trip.full ? (
            <TouchableOpacity disabled={busy} style={[s.btn, { backgroundColor: trip.onWaitlist ? '#8A8A8A' : theme.accent }]} onPress={waitlist}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{trip.onWaitlist ? t('tag.leaveWait', { defaultValue: 'On the waitlist. Tap to leave' }) : t('tag.joinWait', { defaultValue: 'Full. Join the waitlist' })}</Text>}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity disabled={busy || short} style={[s.btn, { backgroundColor: theme.accent, opacity: busy || short ? 0.6 : 1 }]} onPress={book}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{short ? t('tag.topUpFirst', { defaultValue: 'Top up your wallet to book' }) : `${t('tag.bookFor', { defaultValue: 'Book seat for' })} ${money(trip.total, trip.currency)}`}</Text>}
            </TouchableOpacity>
          )}
          {short && !trip.full && !trip.myBooking && <TouchableOpacity style={{ alignItems: 'center', paddingTop: 10 }} onPress={() => navigation.navigate('WalletTab', { screen: 'WalletTopUp' })}><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('tag.topUp', { defaultValue: 'Top up' })}</Text></TouchableOpacity>}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  big: { fontSize: 34, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: 14 },
  h: { fontSize: 15, fontWeight: '800', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, padding: 16 },
  btn: { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
