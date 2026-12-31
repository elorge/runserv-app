// mobile/src/screens/Travel/TravelHomeScreen.js
// Travel and Tours: browse live trips, tours and events by category, or search by name or city.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Image, TextInput, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money, dateText } from '../TagAlong/tagFormat';

const LABEL = { TOUR: 'Tours', WEEKEND_TRIP: 'Weekend trips', EXPERIENCE: 'Experiences', EVENT: 'Events', FESTIVAL: 'Festivals', RETREAT: 'Retreats', SPORTS: 'Sports', INTERNATIONAL: 'International' };

export default function TravelHomeScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const seq = useRef(0);

  useEffect(() => { travelAPI.categories().then((r) => setCats(r?.data?.categories || [])).catch(() => {}); }, []);
  const run = useCallback(() => {
    const n = ++seq.current; setError('');
    travelAPI.events({ category: cat || undefined, q: q.trim() || undefined })
      .then((r) => { if (n === seq.current) setEvents(r?.data?.events || []); })
      .catch((e) => { if (n === seq.current) { setEvents([]); setError(e?.message || 'Could not load.'); } });
  }, [cat, q]);
  useEffect(() => { const h = setTimeout(run, q ? 350 : 0); return () => clearTimeout(h); }, [run, q]);

  const chip = (value, text) => (
    <TouchableOpacity key={value || 'all'} onPress={() => setCat(value)} style={[s.chip, { borderColor: cat === value ? theme.accent : theme.border, backgroundColor: cat === value ? theme.accent : theme.card }]}>
      <Text style={{ color: cat === value ? '#fff' : theme.foreground, fontWeight: '600', fontSize: 13 }}>{text}</Text>
    </TouchableOpacity>
  );
  const card = ({ item: e }) => (
    <TouchableOpacity activeOpacity={0.88} onPress={() => navigation.navigate('TravelEvent', { id: e.id })} style={[s.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
      {e.coverUrl ? <Image source={{ uri: e.coverUrl }} style={s.cover} resizeMode="cover" /> : <View style={[s.cover, { backgroundColor: theme.border, alignItems: 'center', justifyContent: 'center' }]}><Ionicons name="image-outline" size={30} color={theme.hint} /></View>}
      <View style={{ padding: 14 }}>
        <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }} numberOfLines={2}>{e.title}</Text>
        <Text style={{ color: theme.hint, marginTop: 2 }}>{dateText(e.startAt)}{e.city ? ` · ${e.city}` : ''}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
          <Text style={{ color: theme.foreground, fontWeight: '800' }}>{t('travel.from', { defaultValue: 'From' })} {money(e.price, e.currency)}</Text>
          <Text style={{ color: e.soldOut ? '#c0392b' : theme.accent, fontWeight: '700', fontSize: 13 }}>{e.soldOut ? t('travel.soldOut', { defaultValue: 'Sold out' }) : e.seatsLeft <= 5 ? t('travel.fewLeft', { defaultValue: '{{n}} seats left', n: e.seatsLeft }) : e.planAvailable ? t('travel.payPlan', { defaultValue: 'Pay small small' }) : ''}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('travel.title', { defaultValue: 'Travel and Tours' })}</Text>
        <TouchableOpacity onPress={() => navigation.navigate('MyTrips')} hitSlop={12}><Ionicons name="ticket-outline" size={26} color={theme.foreground} /></TouchableOpacity>
      </View>
      <View style={[s.search, { borderColor: theme.border, backgroundColor: theme.card }]}>
        <Ionicons name="search" size={18} color={theme.hint} />
        <TextInput value={q} onChangeText={setQ} placeholder={t('travel.search', { defaultValue: 'Search a trip, event or city' })} placeholderTextColor={theme.hint} style={{ flex: 1, color: theme.foreground, paddingVertical: 10 }} returnKeyType="search" />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 20, marginBottom: 10 }}>
        <TouchableOpacity onPress={() => navigation.navigate('TravelIdeas')} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Ionicons name="compass-outline" size={16} color={theme.accent} /><Text style={{ color: theme.foreground, fontWeight: '600', fontSize: 13 }}>{t('travel.whereNext', { defaultValue: 'Where next?' })}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('TravelAlerts')} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Ionicons name="notifications-outline" size={16} color={theme.accent} /><Text style={{ color: theme.foreground, fontWeight: '600', fontSize: 13 }}>{t('travel.alerts', { defaultValue: 'Notify me' })}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('TripPlanner')} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card }]}><Text style={{ color: theme.foreground }}>My Trip Planner</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('TravelVacation')} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Ionicons name="airplane-outline" size={16} color={theme.accent} /><Text style={{ color: theme.foreground, fontWeight: '600', fontSize: 13 }}>{t('travel.vacation', { defaultValue: 'Plan my holiday' })}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('TravelCompanyCode')} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card, flexDirection: 'row', gap: 6, alignItems: 'center' }]}><Ionicons name="business-outline" size={16} color={theme.accent} /><Text style={{ color: theme.foreground, fontWeight: '600', fontSize: 13 }}>{t('travel.companyCode', { defaultValue: 'Company code' })}</Text></TouchableOpacity>
      </View>
      <View style={{ height: 46 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8, alignItems: 'center' }}>
          {chip('', t('travel.all', { defaultValue: 'All' }))}
          {cats.map((c) => chip(c, LABEL[c] || c))}
        </ScrollView>
      </View>
      {events === null ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} /> : (
        <FlatList data={events} keyExtractor={(e) => e.id} renderItem={card} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40, gap: 14 }}
          ListEmptyComponent={<Text style={{ color: theme.hint, textAlign: 'center', marginTop: 40 }}>{error || t('travel.empty', { defaultValue: 'No trips or events here yet. Check back soon.' })}</Text>} />)}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 20, fontWeight: '800' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginBottom: 10, paddingHorizontal: 12, borderWidth: 1, borderRadius: 14 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  cover: { width: '100%', height: 150 },
});
