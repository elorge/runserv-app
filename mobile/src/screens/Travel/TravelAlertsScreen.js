// mobile/src/screens/Travel/TravelAlertsScreen.js
// "Notify me": get a message when a new trip of a type you like, or in a city you like, is published.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';

const LABEL = { TOUR: 'Tours', WEEKEND_TRIP: 'Weekend trips', EXPERIENCE: 'Experiences', EVENT: 'Events', FESTIVAL: 'Festivals', RETREAT: 'Retreats', SPORTS: 'Sports', INTERNATIONAL: 'International' };

export default function TravelAlertsScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [cats, setCats] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [city, setCity] = useState('');
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const fail = (x) => Alert.alert(title, x?.message || 'Could not do that.');
  useEffect(() => { travelAPI.categories().then((r) => setCats(r?.data?.categories || [])).catch(() => {}); travelAPI.alerts().then((r) => setAlerts(r?.data?.alerts || [])).catch(() => {}); }, []);
  const add = useCallback(async (body) => { try { const r = await travelAPI.addAlert(body); setAlerts(r?.data?.alerts || []); setCity(''); } catch (x) { fail(x); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (id) => { try { const r = await travelAPI.removeAlert(id); setAlerts(r?.data?.alerts || []); } catch (x) { fail(x); } };
  const name = (a) => [a.category ? LABEL[a.category] || a.category : null, a.city].filter(Boolean).join(' in ');
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{t('travel.alerts', { defaultValue: 'Notify me' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: insets.bottom + 40 }}>
        <Text style={{ color: theme.hint }}>{t('travel.alertsSub', { defaultValue: 'Pick what you like. We will message you the moment a matching trip opens for booking.' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {cats.map((c) => (<TouchableOpacity key={c} onPress={() => add({ category: c })} style={[s.chip, { borderColor: theme.border, backgroundColor: theme.card }]}><Text style={{ color: theme.foreground, fontWeight: '600' }}>+ {LABEL[c] || c}</Text></TouchableOpacity>))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput value={city} onChangeText={setCity} placeholder={t('travel.alertCity', { defaultValue: 'A city, for example Lagos' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border, flex: 1 }]} />
          <TouchableOpacity disabled={city.trim().length < 2} onPress={() => add({ city: city.trim() })} style={[s.btn, { backgroundColor: city.trim().length < 2 ? theme.border : theme.accent }]}><Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.add', { defaultValue: 'Add' })}</Text></TouchableOpacity>
        </View>
        <Text style={{ color: theme.foreground, fontWeight: '800', marginTop: 6 }}>{t('travel.yourAlerts', { defaultValue: 'Your alerts' })}</Text>
        {alerts.length === 0 && <Text style={{ color: theme.hint }}>{t('travel.noAlerts', { defaultValue: 'None yet.' })}</Text>}
        {alerts.map((a) => (<View key={a.id} style={[s.row, { borderColor: theme.border, backgroundColor: theme.card }]}><Text style={{ color: theme.foreground, flex: 1, fontWeight: '600' }}>{name(a)}</Text><TouchableOpacity onPress={() => remove(a.id)} hitSlop={10}><Ionicons name="close-circle" size={22} color={theme.hint} /></TouchableOpacity></View>))}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  btn: { paddingHorizontal: 18, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 14 },
});
