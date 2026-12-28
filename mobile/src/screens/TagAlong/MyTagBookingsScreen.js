// mobile/src/screens/TagAlong/MyTagBookingsScreen.js
// A rider's seats: upcoming (with the boarding code and car plate) and past.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import { SosButton, ReportButton, ShareTripButton, StarRow } from '../../components/TagSafety';
import { timeText, dateText, money } from './tagFormat';

const LABEL = { HELD: 'Booked', BOARDED: 'On board', COMPLETED: 'Completed', CANCELLED_FREE: 'Cancelled', CANCELLED_LATE: 'Cancelled', NO_SHOW: 'Missed', REFUNDED: 'Refunded' };

export default function MyTagBookingsScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState('upcoming');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    setError('');
    return tagAPI.myBookings(scope).then((r) => setList(r?.data?.bookings || [])).catch((e) => { setList([]); setError(e?.message || 'Could not load your bookings.'); });
  }, [scope]);
  useFocusEffect(useCallback(() => { setList(null); load(); }, [load]));

  const cancel = async (b) => {
    let q;
    try { q = (await tagAPI.cancelQuote(b.id))?.data?.quote; } catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not check the cancellation.'); return; }
    const body = q?.free
      ? t('tag.cancelFreeBody', { defaultValue: 'You will get {{amt}} back in your wallet.', amt: money(q.refund, q.currency) })
      : t('tag.cancelLateBody', { defaultValue: 'This is close to departure, so a charge of {{fee}} applies. You will get {{amt}} back.', fee: money(q?.fee, q?.currency), amt: money(q?.refund, q?.currency) });
    Alert.alert(t('tag.cancelBookingTitle', { defaultValue: 'Cancel this seat?' }), body, [
      { text: t('tag.keepSeat', { defaultValue: 'Keep seat' }), style: 'cancel' },
      { text: t('tag.cancelSeat', { defaultValue: 'Cancel seat' }), style: 'destructive', onPress: async () => {
        try { await tagAPI.cancelBooking(b.id); await load(); } catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not cancel.'); }
      } },
    ]);
  };

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.myBookings', { defaultValue: 'My bookings' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <View style={s.tabs}>
        {['upcoming', 'past'].map((k) => (
          <TouchableOpacity key={k} onPress={() => setScope(k)} style={[s.tab, { borderColor: scope === k ? theme.accent : theme.border, backgroundColor: scope === k ? theme.accent : 'transparent' }]}>
            <Text style={{ color: scope === k ? '#fff' : theme.foreground, fontWeight: '700' }}>{k === 'upcoming' ? t('tag.upcoming', { defaultValue: 'Upcoming' }) : t('tag.past', { defaultValue: 'Past' })}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={theme.accent} />}>
        {nav?.params?.justBooked && <Text style={{ color: theme.accent, fontWeight: '700', marginBottom: 12 }}>{t('tag.booked', { defaultValue: 'Seat booked. Show the boarding code to your driver.' })}</Text>}
        {list === null && <ActivityIndicator color={theme.accent} />}
        {!!error && <Text style={{ color: '#E05555' }}>{error}</Text>}
        {list?.length === 0 && !error && <Text style={{ color: theme.hint, textAlign: 'center', marginTop: 30 }}>{t('tag.noBookings', { defaultValue: 'Nothing here yet.' })}</Text>}
        {list?.map((b) => (
          <View key={b.id} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={s.row}>
              <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }}>{dateText(b.trip.departAt)} · {timeText(b.trip.departAt)}</Text>
              <Text style={{ color: theme.accent, fontWeight: '700' }}>{LABEL[b.status] || b.status}</Text>
              {!!b.bundleId && <Text style={{ color: theme.hint, fontSize: 12 }}>{b.bundleId.startsWith('WP-') ? 'Weekly pass' : 'Round trip'}</Text>}
            </View>
            <Text style={{ color: theme.foreground, marginTop: 4 }} numberOfLines={1}>{b.trip.from?.label} → {b.trip.to?.label}</Text>
            {b.pickup && <Text style={{ color: theme.hint }}>{t('tag.pickupAt', { defaultValue: 'Pickup' })}: {b.pickup.label}</Text>}
            {b.paidByCompany && <Text style={{ color: theme.hint, fontSize: 12 }}>{t('tag.paidByCompany', { defaultValue: 'Paid by your company' })}</Text>}
            {b.dropOff && b.dropOff.id && <Text style={{ color: theme.hint }}>{t('tag.getOffAt', { defaultValue: 'Get off at' })}: {b.dropOff.label}</Text>}
            <Text style={{ color: theme.hint }}>{b.trip.host?.firstName} {b.trip.host?.initial}. · {b.trip.vehicle?.colour} {b.trip.vehicle?.make} · <Text style={{ color: theme.foreground, fontWeight: '700' }}>{b.trip.vehicle?.plate}</Text></Text>
            <Text style={{ color: theme.hint }}>{money(b.total, b.currency)} · {b.reference}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('SubmitTicket', { category: 'tag_along', refType: 'TAG_BOOKING', refId: b.id, refLabel: b.reference, subject: 'Help with booking ' + b.reference })} style={{ marginTop: 8 }}><Text style={{ color: theme.accent, fontWeight: '700' }}>{t('support.getHelpBooking', { defaultValue: 'Get help with this booking' })}</Text></TouchableOpacity>
            {['EN_ROUTE', 'IN_PROGRESS'].includes(b.trip.status) && ['HELD', 'BOARDED'].includes(b.status) && (
              <TouchableOpacity onPress={() => navigation.navigate('TrackDriver', { id: b.id })} style={[s.track, { backgroundColor: theme.accent }]}>
                <Ionicons name="navigate" size={18} color="#fff" /><Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.trackDriver', { defaultValue: 'Follow your driver' })}</Text>
              </TouchableOpacity>
            )}
            {['HELD', 'BOARDED'].includes(b.status) && ['EN_ROUTE', 'IN_PROGRESS'].includes(b.trip.status) && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <ShareTripButton bookingId={b.id} theme={theme} />
                <SosButton tripId={b.tripId} theme={theme} style={{ flex: 1 }} />
              </View>
            )}
            {b.status === 'COMPLETED' && <StarRow bookingId={b.id} value={b.ratedByMe} theme={theme} label={t('tag.rateHost', { defaultValue: 'Rate your driver' })} />}
            {['COMPLETED', 'NO_SHOW', 'BOARDED'].includes(b.status) && <ReportButton tripId={b.tripId} theme={theme} />}
            {b.status === 'HELD' && ['SCHEDULED', 'FULL'].includes(b.trip.status) && (
              <TouchableOpacity onPress={() => cancel(b)} style={{ alignSelf: 'flex-start', marginTop: 10 }}>
                <Text style={{ color: '#E05555', fontWeight: '700' }}>{t('tag.cancelSeat', { defaultValue: 'Cancel seat' })}</Text>
              </TouchableOpacity>
            )}
            {!!b.boardingCode && (
              <View style={[s.code, { borderColor: theme.accent }]}>
                <Text style={{ color: theme.hint, fontSize: 12 }}>{t('tag.boardingCode', { defaultValue: 'Boarding code. Show it to your driver.' })}</Text>
                <Text style={{ color: theme.foreground, fontSize: 32, fontWeight: '800', letterSpacing: 8 }}>{b.boardingCode}</Text>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
  tab: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, height: 36, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  track: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, borderRadius: 14, marginTop: 12 },
  code: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: 12, alignItems: 'center', marginTop: 12 },
});
