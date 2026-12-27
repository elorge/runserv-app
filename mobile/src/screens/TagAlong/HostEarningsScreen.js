// mobile/src/screens/TagAlong/HostEarningsScreen.js
// What the host has been paid, what is waiting for the payout delay, and what is booked for later.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import { dateText, money } from './tagFormat';

const RANGES = [7, 30, 90];

export default function HostEarningsScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [days, setDays] = useState(30);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback((n) => { setError(''); return tagAPI.hostEarnings(n).then((r) => setD(r?.data || null)).catch((e) => setError(e?.message || 'Could not load your earnings.')); }, []);
  useFocusEffect(useCallback(() => { load(days); }, [load, days]));

  const cur = 'NGN';
  const max = Math.max(1, ...(d?.weekly || []).map((w) => w.amount));
  const Box = ({ label, v, sub, strong }) => (
    <View style={[s.box, { backgroundColor: theme.card, borderColor: strong ? theme.accent : theme.border }]}>
      <Text style={{ color: theme.hint, fontSize: 12 }}>{label}</Text>
      <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800', marginTop: 2 }}>{money(v, cur)}</Text>
      <Text style={{ color: theme.hint, fontSize: 12 }}>{sub}</Text>
    </View>
  );

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.earnings', { defaultValue: 'My earnings' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(days); setRefreshing(false); }} tintColor={theme.accent} />}>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
          {RANGES.map((n) => (
            <TouchableOpacity key={n} onPress={() => setDays(n)} style={[s.chip, { borderColor: n === days ? theme.accent : theme.border, backgroundColor: n === days ? theme.accent : 'transparent' }]}>
              <Text style={{ color: n === days ? '#fff' : theme.foreground, fontWeight: '700' }}>{n} {t('tag.days', { defaultValue: 'days' })}</Text>
            </TouchableOpacity>))}
        </View>
        {!d && !error && <ActivityIndicator color={theme.accent} />}
        {!!error && <Text style={{ color: '#E05555' }}>{error}</Text>}
        {d && (<>
          <Box strong label={t('tag.paidToYou', { defaultValue: 'Paid to your wallet' })} v={d.paid.amount} sub={`${d.paid.seats} ${t('tag.seats', { defaultValue: 'seats' })} · ${d.paid.trips} ${t('tag.tripsDone', { defaultValue: 'trips' })}`} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <View style={{ flex: 1 }}><Box label={t('tag.waiting', { defaultValue: 'Waiting to be paid' })} v={d.waiting.amount} sub={`${d.waiting.seats} ${t('tag.seats', { defaultValue: 'seats' })}`} /></View>
            <View style={{ flex: 1 }}><Box label={t('tag.upcomingBooked', { defaultValue: 'Booked, not yet driven' })} v={d.upcoming.amount} sub={`${d.upcoming.seats} ${t('tag.seats', { defaultValue: 'seats' })}`} /></View>
          </View>
          <Text style={{ color: theme.hint, fontSize: 12, marginTop: 8 }}>{t('tag.payoutNote', { defaultValue: 'Money is paid to your wallet a short while after each trip is completed, once riders have had time to raise a problem.' })}</Text>

          <Text style={[s.h, { color: theme.foreground }]}>{t('tag.lastWeeks', { defaultValue: 'Last 8 weeks' })}</Text>
          <View style={[s.chart, { borderColor: theme.border, backgroundColor: theme.card }]}>
            {d.weekly.map((w) => (
              <View key={w.weekStart} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
                <View style={{ width: 16, height: Math.max(3, (w.amount / max) * 90), borderRadius: 4, backgroundColor: theme.accent }} />
                <Text style={{ color: theme.hint, fontSize: 9, marginTop: 4 }}>{dateText(w.weekStart).split(' ').slice(-2).join(' ')}</Text>
              </View>))}
          </View>

          <Text style={[s.h, { color: theme.foreground }]}>{t('tag.recentTrips', { defaultValue: 'Recent trips' })}</Text>
          {d.recent.length === 0 && <Text style={{ color: theme.hint }}>{t('tag.noEarnings', { defaultValue: 'Nothing paid yet in this period.' })}</Text>}
          {d.recent.map((r) => (
            <View key={r.tripId} style={[s.line, { borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.foreground, fontWeight: '700' }}>{r.from} → {r.to}</Text>
                <Text style={{ color: theme.hint, fontSize: 12 }}>{dateText(r.departAt)} · {r.seats} {t('tag.seats', { defaultValue: 'seats' })}</Text>
              </View>
              <Text style={{ color: theme.foreground, fontWeight: '800' }}>{money(r.amount, cur)}</Text>
            </View>))}
        </>)}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  box: { borderWidth: 1, borderRadius: 16, padding: 14 },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  h: { fontSize: 15, fontWeight: '800', marginTop: 22, marginBottom: 8 },
  chart: { borderWidth: 1, borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'flex-end', height: 130 },
  line: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingVertical: 10 },
});
