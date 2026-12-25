// mobile/src/screens/TagAlong/HostTripsScreen.js
// The host's trips for today and the next two days. Tap one to run it.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import { timeText, dateText } from './tagFormat';

const LABEL = { SCHEDULED: 'Scheduled', FULL: 'Full', EN_ROUTE: 'On the way', IN_PROGRESS: 'In progress', COMPLETED: 'Completed' };

export default function HostTripsScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [trips, setTrips] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(() => { setError(''); return tagAPI.hostTrips().then((r) => setTrips(r?.data?.trips || [])).catch((e) => { setTrips([]); setError(e?.message || 'Could not load your trips.'); }); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.myTrips', { defaultValue: 'Today\'s trips' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={theme.accent} />}>
        {trips === null && <ActivityIndicator color={theme.accent} />}
        {!!error && <Text style={{ color: '#E05555' }}>{error}</Text>}
        {trips?.length === 0 && !error && <Text style={{ color: theme.hint, textAlign: 'center', marginTop: 30 }}>{t('tag.noTrips2', { defaultValue: 'No trips in the next two days. Trips appear here once a route is approved.' })}</Text>}
        {trips?.map((x) => (
          <TouchableOpacity key={x.id} onPress={() => navigation.navigate('HostTripRun', { id: x.id })} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={s.row}>
              <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 18 }}>{dateText(x.departAt)} · {timeText(x.departAt)}</Text>
              <Text style={{ color: ['EN_ROUTE', 'IN_PROGRESS'].includes(x.status) ? theme.accent : theme.hint, fontWeight: '700' }}>{LABEL[x.status] || x.status}</Text>
            </View>
            <Text style={{ color: theme.foreground, marginTop: 4 }} numberOfLines={1}>{x.from} → {x.to}</Text>
            <Text style={{ color: theme.hint }}>{x.riders.length} {t('tag.riders', { defaultValue: 'rider(s)' })} · {x.seatsTaken}/{x.seats} {t('tag.seats', { defaultValue: 'seats' })}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
