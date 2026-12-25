// mobile/src/screens/TagAlong/FindRideScreen.js
// Rider: choose from, to and a day; see trips heading that way with seats left and the price.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import LocationPickerSheet from '../../components/LocationPickerSheet';
import { timeText, money, nextDays } from './tagFormat';

export default function FindRideScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const days = useRef(nextDays(7)).current;
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [day, setDay] = useState(days[0].iso);
  const [picker, setPicker] = useState(null);
  const [trips, setTrips] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const run = useCallback(() => {
    if (!from || !to) { setTrips(null); return; }
    const n = ++seq.current; setLoading(true); setError('');
    tagAPI.search({ originLat: from.lat, originLng: from.lng, destLat: to.lat, destLng: to.lng, date: day })
      .then((r) => { if (n === seq.current) setTrips(r?.data?.trips || []); })
      .catch((e) => { if (n === seq.current) { setTrips([]); setError(e?.message || 'Could not search.'); } })
      .finally(() => { if (n === seq.current) setLoading(false); });
  }, [from, to, day]);
  useEffect(() => { run(); }, [run]);

  const place = (v, ph, onPress, icon) => (
    <TouchableOpacity onPress={onPress} style={[s.place, { borderColor: theme.border, backgroundColor: theme.card }]}>
      <Ionicons name={icon} size={18} color={theme.accent} />
      <Text style={{ flex: 1, color: v ? theme.foreground : theme.hint }} numberOfLines={1}>{v?.label || ph}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.findRide', { defaultValue: 'Find a ride' })}</Text>
        <TouchableOpacity onPress={() => navigation.navigate('MyTagBookings')} hitSlop={12}><Ionicons name="ticket-outline" size={24} color={theme.foreground} /></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
        {place(from, t('tag.whereFrom', { defaultValue: 'Where are you now?' }), () => setPicker('pickup'), 'radio-button-on')}
        <View style={{ height: 10 }} />
        {place(to, t('tag.whereTo', { defaultValue: 'Where are you going?' }), () => setPicker('dropoff'), 'location')}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 14 }}>
          {days.map((d) => { const on = d.iso === day; return (
            <TouchableOpacity key={d.iso} onPress={() => setDay(d.iso)} style={[s.chip, { borderColor: on ? theme.accent : theme.border, backgroundColor: on ? theme.accent : 'transparent' }]}>
              <Text style={{ color: on ? '#fff' : theme.foreground, fontWeight: '700' }}>{d.label}</Text>
            </TouchableOpacity>); })}
        </ScrollView>

        {loading && <ActivityIndicator color={theme.accent} style={{ marginTop: 20 }} />}
        {!!error && <Text style={{ color: '#E05555' }}>{error}</Text>}
        {!from || !to ? <Text style={{ color: theme.hint, textAlign: 'center', marginTop: 24 }}>{t('tag.pickBoth', { defaultValue: 'Choose where you are and where you are going to see trips.' })}</Text> : null}
        {trips?.length === 0 && !loading && !error && <Text style={{ color: theme.hint, textAlign: 'center', marginTop: 24 }}>{t('tag.noTrips', { defaultValue: 'No trips match this day yet. Try another day.' })}</Text>}
        {trips?.map((x) => (
          <TouchableOpacity key={x.id} onPress={() => navigation.navigate('TagTrip', { id: x.id, nearestPickupId: x.nearestPickupId })} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={s.row}>
              <Text style={[s.time, { color: theme.foreground }]}>{timeText(x.departAt)}</Text>
              <Text style={[s.price, { color: theme.foreground }]}>{money(x.total, x.currency)}</Text>
            </View>
            <Text style={{ color: theme.foreground, marginTop: 4 }} numberOfLines={1}>{x.from.label} → {x.to.label}</Text>
            <View style={[s.row, { marginTop: 8 }]}>
              <Text style={{ color: theme.hint }}>{x.host?.firstName} {x.host?.initial}.{x.host?.rating ? ` · ★ ${x.host.rating.toFixed(1)}` : ''} · {x.vehicle?.colour} {x.vehicle?.make}</Text>
              <Text style={{ color: x.full ? '#E05555' : theme.accent, fontWeight: '700' }}>{x.full ? t('tag.full', { defaultValue: 'Full' }) : `${x.seatsLeft} ${t('tag.left', { defaultValue: 'left' })}`}</Text>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <LocationPickerSheet visible={picker !== null} type={picker} onClose={() => setPicker(null)} theme={theme}
        onSelect={(sel) => { const p = { label: sel.description, lat: sel.lat, lng: sel.lng }; if (picker === 'pickup') setFrom(p); else setTo(p); setPicker(null); }} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  place: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, height: 50, paddingHorizontal: 14 },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, height: 38, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  time: { fontSize: 20, fontWeight: '800' },
  price: { fontSize: 17, fontWeight: '800' },
});
