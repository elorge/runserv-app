// mobile/src/screens/Travel/MyTripsScreen.js
// My trips: upcoming bookings (with how much is paid and the next due date) and past ones.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, ActivityIndicator, RefreshControl, Image } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money, dateText } from '../TagAlong/tagFormat';

export const STATUS_LABEL = { HELD: 'Waiting for payment', RESERVED: 'Deposit paid', PAID: 'Paid in full', COMPLETED: 'Completed', LAPSED: 'Lapsed', CANCELLED_BY_USER: 'Cancelled', CANCELLED_BY_EVENT: 'Event cancelled', EXPIRED: 'Hold expired', NO_SHOW: 'Missed' };

export default function MyTripsScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [scope, setScope] = useState('upcoming');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(() => travelAPI.bookings(scope).then((r) => { setList(r?.data?.bookings || []); setError(''); }).catch((e) => { setList([]); setError(e?.message || 'Could not load.'); }), [scope]);
  useFocusEffect(useCallback(() => { setList(null); load(); }, [load]));

  const tab = (k, label) => (<TouchableOpacity key={k} onPress={() => setScope(k)} style={[s.tab, { borderBottomColor: scope === k ? theme.accent : 'transparent' }]}><Text style={{ color: scope === k ? theme.foreground : theme.hint, fontWeight: '800' }}>{label}</Text></TouchableOpacity>);
  const card = ({ item: b }) => {
    const pct = b.total > 0 ? Math.min(100, Math.round((b.paidTotal / b.total) * 100)) : 0;
    return (
      <TouchableOpacity activeOpacity={0.88} onPress={() => navigation.navigate(b.status === 'HELD' ? 'TravelPay' : 'TravelTrip', b.status === 'HELD' ? { bookingId: b.id } : { id: b.id })} style={[s.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {b.event?.coverUrl ? <Image source={{ uri: b.event.coverUrl }} style={s.thumb} /> : <View style={[s.thumb, { backgroundColor: theme.border }]} />}
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }} numberOfLines={2}>{b.event?.title}</Text>
            <Text style={{ color: theme.hint }}>{dateText(b.event?.startAt)}{b.event?.city ? ` · ${b.event.city}` : ''} · {b.qty} {b.qty === 1 ? t('travel.seat', { defaultValue: 'seat' }) : t('travel.seatsWord', { defaultValue: 'seats' })}</Text>
            <Text style={{ color: ['PAID', 'COMPLETED'].includes(b.status) ? '#2e9e5b' : ['LAPSED', 'CANCELLED_BY_USER', 'CANCELLED_BY_EVENT', 'EXPIRED', 'NO_SHOW'].includes(b.status) ? '#c0392b' : theme.accent, fontWeight: '700', marginTop: 4 }}>{STATUS_LABEL[b.status] || b.status}</Text>
          </View>
        </View>
        {['RESERVED', 'PAID'].includes(b.status) && (
          <View style={{ marginTop: 10 }}>
            <View style={[s.bar, { backgroundColor: theme.border }]}><View style={[s.fill, { width: `${pct}%`, backgroundColor: theme.accent }]} /></View>
            <Text style={{ color: theme.hint, marginTop: 4 }}>{money(b.paidTotal, b.currency)} {t('travel.of', { defaultValue: 'of' })} {money(b.total, b.currency)}{b.status === 'RESERVED' && b.balanceDueAt ? ` · ${t('travel.dueBy', { defaultValue: 'due by' })} ${dateText(b.balanceDueAt)}` : ''}</Text>
          </View>)}
      </TouchableOpacity>
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{t('travel.myTrips', { defaultValue: 'My trips' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: 20, gap: 24 }}>{tab('upcoming', t('travel.upcoming', { defaultValue: 'Upcoming' }))}{tab('past', t('travel.past', { defaultValue: 'Past' }))}</View>
      {list === null ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} /> : (
        <FlatList data={list} keyExtractor={(b) => b.id} renderItem={card} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40, gap: 12 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Text style={{ color: theme.hint, textAlign: 'center', marginTop: 40 }}>{error || (scope === 'upcoming' ? t('travel.noTrips', { defaultValue: 'No trips yet. Find your next one in Travel and Tours.' }) : t('travel.noPast', { defaultValue: 'Nothing here yet.' }))}</Text>} />)}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  tab: { paddingVertical: 10, borderBottomWidth: 3 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14 }, thumb: { width: 70, height: 70, borderRadius: 12 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' }, fill: { height: 8 },
});
