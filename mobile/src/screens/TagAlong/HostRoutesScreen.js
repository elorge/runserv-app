// mobile/src/screens/TagAlong/HostRoutesScreen.js
// A host's routes: status (waiting / live / paused / declined with the reviewer's note), pause, resume, close, edit.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert, RefreshControl, Share } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const dayText = (mask) => DAY_NAMES.filter((_, i) => mask & (1 << i)).join(' ');
const STATUS = {
  PENDING_REVIEW: { label: 'Waiting for review', color: '#F5A623' }, ACTIVE: { label: 'Live', color: '#00C896' },
  PAUSED: { label: 'Paused', color: '#8A8A8A' }, REJECTED: { label: 'Not approved', color: '#E05555' },
};

export default function HostRoutesScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [routes, setRoutes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    setError('');
    return tagAPI.myRoutes().then((r) => setRoutes(r?.data?.routes || [])).catch((e) => { setRoutes([]); setError(e?.message || 'Could not load your routes.'); });
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = (route, action) => {
    const run = async () => {
      setBusy(route.id);
      try { await tagAPI.routeAction(route.id, action); await load(); }
      catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Something went wrong.'); }
      finally { setBusy(null); }
    };
    if (action !== 'close') return run();
    Alert.alert(t('tag.closeTitle', { defaultValue: 'Close this route?' }), t('tag.closeBody', { defaultValue: 'No new seats can be booked. People who already booked are not affected.' }),
      [{ text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' }, { text: t('tag.close', { defaultValue: 'Close route' }), style: 'destructive', onPress: run }]);
    return undefined;
  };

  const shareRoute = async (r) => {
    try {
      const l = (await tagAPI.routeLink(r.id))?.data;
      await Share.share({ message: `${l.message} ${l.url}`, url: l.url });
    } catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not share this route.'); }
  };
  const btn = (label, onPress, primary) => (
    <TouchableOpacity key={label} onPress={onPress} style={[s.smallBtn, { borderColor: primary ? theme.accent : theme.border, backgroundColor: primary ? theme.accent : 'transparent' }]}>
      <Text style={{ color: primary ? '#fff' : theme.foreground, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.myRoutes', { defaultValue: 'My routes' })}</Text>
        <TouchableOpacity onPress={() => navigation.navigate('CreateRoute')} hitSlop={12}><Ionicons name="add-circle" size={28} color={theme.accent} /></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={theme.accent} />}>
        {routes === null && <ActivityIndicator color={theme.accent} />}
        {!!error && <Text style={{ color: '#E05555', marginBottom: 12 }}>{error}</Text>}
        {routes?.length === 0 && !error && (
          <View style={{ alignItems: 'center', paddingVertical: 40 }}>
            <Text style={{ color: theme.hint, textAlign: 'center', marginBottom: 16 }}>{t('tag.noRoutes', { defaultValue: 'You have no routes yet. Add the trip you make regularly, for example home to work on weekdays.' })}</Text>
            <TouchableOpacity style={[s.btn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('CreateRoute')}><Text style={s.btnTxt}>{t('tag.addRoute', { defaultValue: 'Add a route' })}</Text></TouchableOpacity>
          </View>
        )}
        {routes?.map((r) => {
          const st = STATUS[r.status] || { label: r.status, color: theme.hint };
          return (
            <View key={r.id} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={s.row}>
                <Text style={[s.place, { color: theme.foreground }]} numberOfLines={2}>{r.origin.label} → {r.destination.label}</Text>
                <View style={[s.pill, { backgroundColor: `${st.color}22` }]}><Text style={{ color: st.color, fontWeight: '700', fontSize: 12 }}>{st.label}</Text></View>
              </View>
              <Text style={{ color: theme.hint, marginTop: 6 }}>{dayText(r.daysOfWeek)} · {r.outboundTime}{r.returnTime ? ` / ${r.returnTime}` : ''}</Text>
              <Text style={{ color: theme.hint }}>{r.seats} {t('tag.seats', { defaultValue: 'seats' })} · {r.currency} {Number(r.seatPrice).toLocaleString()}{r.distanceKm ? ` · ${r.distanceKm} km` : ''}</Text>
              {r.status === 'REJECTED' && !!r.reviewNote && <Text style={{ color: theme.foreground, marginTop: 8 }}>{t('tag.reviewerNote', { defaultValue: 'Note from Runserv:' })} {r.reviewNote}</Text>}
              <View style={[s.row, { marginTop: 12, justifyContent: 'flex-start', gap: 8, flexWrap: 'wrap' }]}>
                {busy === r.id ? <ActivityIndicator color={theme.accent} /> : <>
                  {btn(t('tag.edit', { defaultValue: 'Edit' }), () => navigation.navigate('CreateRoute', { route: r }), r.status === 'REJECTED')}
                  {r.status === 'ACTIVE' && btn(t('tag.share', { defaultValue: 'Share' }), () => shareRoute(r), true)}
                  {r.status === 'ACTIVE' && btn(t('tag.pause', { defaultValue: 'Pause' }), () => act(r, 'pause'))}
                  {r.status === 'PAUSED' && btn(t('tag.resume', { defaultValue: 'Resume' }), () => act(r, 'resume'), true)}
                  {btn(t('tag.close', { defaultValue: 'Close route' }), () => act(r, 'close'))}
                </>}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  place: { flex: 1, fontSize: 16, fontWeight: '800' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  smallBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  btn: { height: 50, borderRadius: 14, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
