// mobile/src/screens/TagAlong/HostTripRunScreen.js
// Running one trip: start (location sharing begins), tap "I have arrived" at each pickup, type each rider's 4-digit code,
// mark a no-show after the wait, complete the trip. Keep this screen open while driving.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SosButton, ReportButton, ShareTripButton, StarRow } from '../../components/TagSafety';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';
import useShareTripLocation from '../../hooks/useShareTripLocation';
import { useActiveTrip } from '../../hooks/useActiveTrip';

import { timeText, dateText } from './tagFormat';

const RUNNING = ['EN_ROUTE', 'IN_PROGRESS'];

export default function HostTripRunScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { id } = nav.params;
  const [trip, setTrip] = useState(null);
  const [busy, setBusy] = useState(null);
  const [codes, setCodes] = useState({});
  const [error, setError] = useState('');

  const load = useCallback(() => tagAPI.hostTrips().then((r) => { setTrip((r?.data?.trips || []).find((x) => x.id === id) || false); }).catch((e) => setError(e?.message || 'Could not load this trip.')), [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { const h = setInterval(load, 20000); return () => clearInterval(h); }, [load]);

  const running = !!trip && RUNNING.includes(trip.status);
  const share = useShareTripLocation(id, running);
  // Awake + background sharing (see services/backgroundTrip): riders keep seeing the car and alerts keep working when the phone locks.
  useActiveTrip('tag-host', running, { bg: { kind: 'tag', tripId: id } });

  const call = async (key, fn, okMsg) => {
    setBusy(key);
    try { await fn(); await load(); if (okMsg) setError(''); }
    catch (e) {
      if (e?.code === 'TAG_TERMS_REQUIRED') { navigation.navigate('TagTerms', { role: 'HOST' }); return; }
      const extra = e?.code === 'TAG_CODE_WRONG' && e?.details?.attemptsLeft !== undefined ? ` (${e.details.attemptsLeft} tries left)` : '';
      Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), `${e?.message || 'Something went wrong.'}${extra}`);
    } finally { setBusy(null); }
  };
  const start = () => Alert.alert(t('tag.startTitle', { defaultValue: 'Start this trip?' }),
    t('tag.startBody', { defaultValue: 'Your riders will see where your car is until the trip ends. You can lock your phone, but keep the app running. Location points are kept for a limited time for safety.' }),
    [{ text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' }, { text: t('tag.start', { defaultValue: 'Start' }), onPress: () => call('start', () => tagAPI.startTrip(id)) }]);

  const cancelTrip = () => {
    const riders = (trip?.riders || []).filter((r) => r.status === 'HELD').length;
    Alert.alert(t('tag.cancelTripTitle', { defaultValue: 'Cancel this trip?' }),
      riders ? t('tag.cancelTripBody', { defaultValue: 'Your riders will be refunded in full and told. Cancelling trips that have riders counts as a strike, and too many strikes suspend your host account.' }) : t('tag.cancelTripNone', { defaultValue: 'Nobody has booked this trip, so nothing is refunded.' }),
      [{ text: t('tag.keepTrip', { defaultValue: 'Keep trip' }), style: 'cancel' },
        { text: t('tag.cancelTrip', { defaultValue: 'Cancel trip' }), style: 'destructive', onPress: async () => {
          setBusy('cancel');
          try { await tagAPI.hostCancelTrip(id); navigation.goBack(); }
          catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not cancel this trip.'); }
          finally { setBusy(null); }
        } }]);
  };

  // Riders grouped by pickup, so "I have arrived" is one tap per stop.
  const groups = useMemo(() => {
    const m = new Map();
    (trip?.riders || []).forEach((r) => { const k = r.pickup.id || 'start'; if (!m.has(k)) m.set(k, { key: k, pickupId: r.pickup.id, label: r.pickup.label, riders: [] }); m.get(k).riders.push(r); });
    return [...m.values()];
  }, [trip]);

  const sharingText = { sharing: t('tag.sharing', { defaultValue: 'Sharing your location' }), starting: t('tag.sharingStart', { defaultValue: 'Starting location…' }), denied: t('tag.sharingDenied', { defaultValue: 'Location is off. Allow location for Runserv in your phone settings.' }), error: t('tag.sharingError', { defaultValue: 'Cannot reach Runserv. Check your data connection.' }), idle: '' }[share.state];

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.foreground }]}>{t('tag.runTrip', { defaultValue: 'Your trip' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {trip === null && !error && <ActivityIndicator color={theme.accent} style={{ marginTop: 40 }} />}
      {(trip === false || !!error) && <Text style={{ color: '#E05555', padding: 20 }}>{error || t('tag.tripGone', { defaultValue: 'This trip is no longer on your list.' })}</Text>}
      {!!trip && (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: theme.hint }}>{dateText(trip.departAt)}</Text>
          <Text style={{ color: theme.foreground, fontSize: 30, fontWeight: '800' }}>{timeText(trip.departAt)}</Text>
          <Text style={{ color: theme.foreground, marginTop: 2 }}>{trip.from} → {trip.to}</Text>

          {running && !!sharingText && (
            <View style={[s.banner, { backgroundColor: share.state === 'sharing' ? `${theme.accent}22` : '#E0555522' }]}>
              <Ionicons name={share.state === 'sharing' ? 'radio' : 'warning'} size={16} color={share.state === 'sharing' ? theme.accent : '#E05555'} />
              <Text style={{ color: theme.foreground, flex: 1 }}>{sharingText}</Text>
            </View>
          )}

          {['SCHEDULED', 'FULL'].includes(trip.status) && (
            <TouchableOpacity disabled={!!busy} onPress={start} style={[s.btn, { backgroundColor: theme.accent, marginTop: 16, opacity: busy ? 0.7 : 1 }]}>
              {busy === 'start' ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('tag.startTrip', { defaultValue: 'Start trip' })}</Text>}
            </TouchableOpacity>
          )}

          {['SCHEDULED', 'FULL'].includes(trip.status) && (
            <TouchableOpacity disabled={!!busy} onPress={cancelTrip} style={[s.small, { borderColor: '#E05555', alignSelf: 'center', marginTop: 12 }]}>
              <Text style={{ color: '#E05555', fontWeight: '700' }}>{t('tag.cancelTrip', { defaultValue: 'Cancel trip' })}</Text>
            </TouchableOpacity>
          )}

          {running && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
              <ReportButton tripId={id} theme={theme} />
              <SosButton tripId={id} theme={theme} />
            </View>
          )}

          {groups.map((g) => {
            const waiting = g.riders.filter((r) => r.status === 'HELD');
            const arrived = waiting.length > 0 && waiting.every((r) => r.arrivedAt);
            return (
              <View key={g.key} style={[s.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <View style={s.row}><Text style={[s.h, { color: theme.foreground }]} numberOfLines={1}>{g.label}</Text>
                  {running && waiting.length > 0 && !arrived && (
                    <TouchableOpacity disabled={!!busy} onPress={() => call(`a-${g.key}`, () => tagAPI.arrive(id, g.pickupId))} style={[s.small, { borderColor: theme.accent }]}>
                      {busy === `a-${g.key}` ? <ActivityIndicator color={theme.accent} /> : <Text style={{ color: theme.accent, fontWeight: '800' }}>{t('tag.arrived', { defaultValue: 'I have arrived' })}</Text>}
                    </TouchableOpacity>)}
                </View>
                {g.riders.map((r) => (
                  <View key={r.bookingId} style={s.rider}>
                    <View style={s.row}>
                      <Text style={{ color: theme.foreground, fontWeight: '700' }}>{r.name}</Text>
                      <Text style={{ color: r.status === 'NO_SHOW' ? '#E05555' : r.status === 'HELD' ? theme.hint : theme.accent, fontWeight: '700' }}>{{ HELD: t('tag.waiting', { defaultValue: 'Waiting' }), BOARDED: t('tag.onBoard', { defaultValue: 'On board' }), COMPLETED: t('tag.done', { defaultValue: 'Done' }), NO_SHOW: t('tag.noShow', { defaultValue: 'No-show' }) }[r.status]}</Text>
                    </View>
                    {!!r.dropOff && <Text style={{ color: theme.hint, fontSize: 12 }}>{t('tag.getOffAt', { defaultValue: 'Get off at' })}: {r.dropOff}</Text>}
                    {r.status === 'COMPLETED' && <StarRow bookingId={r.bookingId} value={r.rated} theme={theme} label={t('tag.rateRider', { defaultValue: 'Rate this rider' })} />}
                    {running && r.status === 'HELD' && (
                      <View style={[s.row, { marginTop: 8, gap: 8 }]}>
                        <TextInput value={codes[r.bookingId] || ''} onChangeText={(v) => setCodes((c) => ({ ...c, [r.bookingId]: v.replace(/\D/g, '').slice(0, 4) }))} keyboardType="number-pad" maxLength={4} placeholder={t('tag.code', { defaultValue: 'Rider\'s code' })} placeholderTextColor={theme.hint}
                          style={[s.input, { borderColor: theme.border, color: theme.foreground }]} />
                        <TouchableOpacity disabled={!!busy || (codes[r.bookingId] || '').length !== 4} onPress={() => call(`b-${r.bookingId}`, async () => { await tagAPI.board(r.bookingId, codes[r.bookingId]); setCodes((c) => ({ ...c, [r.bookingId]: '' })); })}
                          style={[s.small, { backgroundColor: theme.accent, borderColor: theme.accent, opacity: (codes[r.bookingId] || '').length === 4 ? 1 : 0.5 }]}>
                          {busy === `b-${r.bookingId}` ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.board', { defaultValue: 'Board' })}</Text>}
                        </TouchableOpacity>
                        {!!r.arrivedAt && (
                          <TouchableOpacity disabled={!!busy} onPress={() => call(`n-${r.bookingId}`, () => tagAPI.noShow(r.bookingId))} style={[s.small, { borderColor: '#E05555' }]}>
                            <Text style={{ color: '#E05555', fontWeight: '800' }}>{t('tag.markNoShow', { defaultValue: 'No-show' })}</Text>
                          </TouchableOpacity>)}
                      </View>
                    )}
                  </View>
                ))}
              </View>
            );
          })}
          {trip.riders.length === 0 && <Text style={{ color: theme.hint, marginTop: 20, textAlign: 'center' }}>{t('tag.noRidersYet', { defaultValue: 'No riders have booked this trip yet.' })}</Text>}

          {running && (
            <TouchableOpacity disabled={!!busy} onPress={() => Alert.alert(t('tag.completeTitle', { defaultValue: 'End this trip?' }), t('tag.completeBody', { defaultValue: 'Every rider must be on board or marked as a no-show. You are paid shortly after you end the trip.' }), [{ text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' }, { text: t('tag.endTrip', { defaultValue: 'End trip' }), onPress: () => call('done', () => tagAPI.completeTrip(id)) }])}
              style={[s.btn, { backgroundColor: '#1A1A2E', marginTop: 20, opacity: busy ? 0.7 : 1 }]}>
              {busy === 'done' ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('tag.endTrip', { defaultValue: 'End trip' })}</Text>}
            </TouchableOpacity>
          )}
          {trip.status === 'COMPLETED' && <Text style={{ color: theme.accent, fontWeight: '700', marginTop: 20, textAlign: 'center' }}>{trip.payoutDoneAt ? t('tag.paid', { defaultValue: 'Trip complete. You have been paid.' }) : t('tag.payLater', { defaultValue: 'Trip complete. Your payment is added to your wallet shortly.' })}</Text>}
          <Text style={{ color: theme.hint, fontSize: 12, textAlign: 'center', marginTop: 16 }}>{t('tag.noCash', { defaultValue: 'Riders have already paid in the app. Never collect cash from a rider.' })}</Text>
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 18, fontWeight: '800' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 10, marginTop: 14 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  h: { flex: 1, fontSize: 16, fontWeight: '800' },
  rider: { paddingTop: 12 },
  input: { flex: 1, height: 42, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, letterSpacing: 4 },
  small: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, height: 42, alignItems: 'center', justifyContent: 'center' },
  btn: { height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
