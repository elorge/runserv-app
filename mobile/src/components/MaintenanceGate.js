// mobile/src/components/MaintenanceGate.js
// Full-screen "under maintenance" page, shown over every screen (sign-in included) while the platform is in maintenance.
// It appears when the app starts, when it returns to the foreground, or the moment any request is refused with the maintenance
// reply, and it removes itself (checking every 20 s) as soon as maintenance ends.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, AppState, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { checkMaintenance } from '../utils/maintenanceCheck';
import { onMaintenanceHit } from '../utils/maintenanceBus';

const POLL_MS = 20 * 1000;

const backAt = (endsAt) => {
  if (!endsAt) return null;
  const d = new Date(endsAt);
  if (Number.isNaN(d.getTime()) || d <= new Date()) return null;
  return d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
};

export default function MaintenanceGate() {
  const { t } = useTranslation();
  const [state, setState] = useState(null);       // null = not in maintenance
  const [checking, setChecking] = useState(false);
  const timer = useRef(null);

  const refresh = useCallback(async () => {
    setChecking(true);
    const s = await checkMaintenance();
    setState(s.isOn ? s : null);
    setChecking(false);
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refresh(); });
    const off = onMaintenanceHit((hit) => setState((cur) => cur || { isOn: true, message: hit?.message, endsAt: hit?.endsAt }));
    return () => { sub.remove(); off(); };
  }, [refresh]);

  useEffect(() => {
    clearInterval(timer.current);
    if (state) timer.current = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer.current);
  }, [state, refresh]);

  if (!state) return null;
  const when = backAt(state.endsAt);
  return (
    <View style={st.cover} pointerEvents="auto">
      <LinearGradient colors={['#01152B', '#062A4D']} style={StyleSheet.absoluteFill} />
      <View style={st.icon}><Ionicons name="construct" size={38} color="#FFC21A" /></View>
      <Text style={st.title}>{t('maintenance.title', 'We are under maintenance')}</Text>
      <Text style={st.msg}>{state.message || t('maintenance.body', 'Runserv is being improved. Please try again shortly.')}</Text>
      {when ? <Text style={st.when}>{t('maintenance.backAt', 'Back around {{time}}', { time: when })}</Text> : null}
      <TouchableOpacity onPress={refresh} disabled={checking} style={st.btn}>
        {checking ? <ActivityIndicator color="#01152B" /> : <Text style={st.btnTxt}>{t('maintenance.tryAgain', 'Try again')}</Text>}
      </TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999, alignItems: 'center', justifyContent: 'center', padding: 32 },
  icon: { width: 84, height: 84, borderRadius: 42, backgroundColor: 'rgba(255,194,26,0.14)', alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  title: { color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center' },
  msg: { color: '#9FB3C8', fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 12 },
  when: { color: '#FFC21A', fontSize: 15, fontWeight: '700', marginTop: 16 },
  btn: { marginTop: 28, backgroundColor: '#FFC21A', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 36, minWidth: 150, alignItems: 'center' },
  btnTxt: { color: '#01152B', fontSize: 16, fontWeight: '800' },
});
