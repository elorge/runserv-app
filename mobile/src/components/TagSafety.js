// mobile/src/components/TagSafety.js
// Tag Along safety bits shared by the rider and host screens: SOS, report a problem, share my trip, star rating.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, Alert, Linking, Share, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Location from '../shims/Location';
import { tagAPI } from '../services/api';

const msg = (e, d) => e?.message || d;

/** SOS: the emergency number comes first, then Runserv is told (with where you are). */
export function SosButton({ tripId, theme, emergencyNumber = '112', style }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const press = () => Alert.alert(
    t('tag.sosTitle', { defaultValue: 'Do you need help now?' }),
    t('tag.sosBody', { defaultValue: 'Call the emergency number first if you are in danger. We can also alert the Runserv team with your location.' }),
    [
      { text: t('tag.sosCall', { defaultValue: 'Call {{n}}', n: emergencyNumber }), onPress: () => { Linking.openURL(`tel:${emergencyNumber}`).catch(() => {}); alertTeam(false); } },
      { text: t('tag.sosAlert', { defaultValue: 'Alert Runserv only' }), onPress: () => alertTeam(true) },
      { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
    ],
  );
  const alertTeam = async (showResult) => {
    setBusy(true);
    let lat; let lng;
    try { const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy?.High ?? 4 }); lat = p?.coords?.latitude; lng = p?.coords?.longitude; } catch (_) { /* the car's last position is used */ }
    try {
      const r = (await tagAPI.sos(tripId, { lat, lng }))?.data;
      if (showResult) Alert.alert(t('tag.sosSent', { defaultValue: 'Runserv has been alerted' }), `${t('tag.sosSentBody', { defaultValue: 'Our team can see your trip. If you are in danger, call {{n}}.', n: r?.emergencyNumber || emergencyNumber })}${r?.staffPhone ? `\n${r.staffPhone}` : ''}`);
    } catch (e) { Alert.alert(t('tag.sosFail', { defaultValue: 'Could not alert Runserv' }), `${msg(e, '')}\n${t('tag.sosCallNow', { defaultValue: 'Please call {{n}}.', n: emergencyNumber })}`); }
    finally { setBusy(false); }
  };
  return (
    <TouchableOpacity onPress={press} disabled={busy} style={[s.sos, style]}>
      {busy ? <ActivityIndicator color="#fff" /> : <><Ionicons name="warning" size={18} color="#fff" /><Text style={s.sosTxt}>SOS</Text></>}
    </TouchableOpacity>
  );
}

const KINDS = [['UNSAFE_DRIVING', 'Unsafe driving'], ['BEHAVIOUR', 'Behaviour'], ['VEHICLE_MISMATCH', 'Car did not match'], ['PAYMENT', 'Payment problem'], ['HOST_DID_NOT_COME', 'Driver did not come'], ['OTHER', 'Something else']];

/** A button that opens a small form to report a problem with this trip. */
export function ReportButton({ tripId, theme, label }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false); const [kind, setKind] = useState(''); const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await tagAPI.report(tripId, { kind, details: text }); setOpen(false); setKind(''); setText(''); Alert.alert(t('tag.reportSent', { defaultValue: 'Thank you' }), t('tag.reportSentBody', { defaultValue: 'Our team will look at your report.' })); }
    catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), msg(e, 'Could not send the report.')); }
    finally { setBusy(false); }
  };
  return (
    <>
      <TouchableOpacity onPress={() => setOpen(true)} style={{ paddingVertical: 6 }}><Text style={{ color: theme.hint, fontWeight: '700' }}>{label || t('tag.report', { defaultValue: 'Report a problem' })}</Text></TouchableOpacity>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}><View style={[s.sheet, { backgroundColor: theme.card }]}>
          <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800', marginBottom: 10 }}>{t('tag.report', { defaultValue: 'Report a problem' })}</Text>
          <View style={s.chips}>{KINDS.map(([k, l]) => (
            <TouchableOpacity key={k} onPress={() => setKind(k)} style={[s.chip, { borderColor: kind === k ? theme.accent : theme.border, backgroundColor: kind === k ? theme.accent : 'transparent' }]}>
              <Text style={{ color: kind === k ? '#fff' : theme.foreground, fontWeight: '600' }}>{t(`tag.kind.${k}`, { defaultValue: l })}</Text>
            </TouchableOpacity>))}</View>
          <TextInput value={text} onChangeText={setText} multiline maxLength={1000} placeholder={t('tag.reportPlaceholder', { defaultValue: 'What happened? (optional)' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />
          <Text style={{ color: theme.hint, fontSize: 12, marginTop: 8 }}>{t('tag.reportSos', { defaultValue: 'In danger now? Close this and use SOS.' })}</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <TouchableOpacity onPress={() => setOpen(false)} style={[s.btn, { borderColor: theme.border, borderWidth: 1 }]}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Text></TouchableOpacity>
            <TouchableOpacity disabled={!kind || busy} onPress={send} style={[s.btn, { backgroundColor: theme.accent, opacity: !kind || busy ? 0.5 : 1 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('tag.send', { defaultValue: 'Send' })}</Text>}</TouchableOpacity>
          </View>
        </View></View>
      </Modal>
    </>
  );
}

/** Share my trip: opens the phone's share sheet with the live link. */
export function ShareTripButton({ bookingId, theme }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = (await tagAPI.shareLink(bookingId))?.data;
      await Share.share({ message: `${t('tag.shareMsg', { defaultValue: 'Follow my Runserv Tag Along trip live:' })} ${r.url}` });
    } catch (e) { if (e?.message && !/dismiss|cancel/i.test(e.message)) Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), msg(e, 'Could not make the link.')); }
    finally { setBusy(false); }
  };
  return (
    <TouchableOpacity onPress={go} disabled={busy} style={[s.share, { borderColor: theme.accent }]}>
      {busy ? <ActivityIndicator color={theme.accent} /> : <><Ionicons name="share-outline" size={18} color={theme.accent} /><Text style={{ color: theme.accent, fontWeight: '800' }}>{t('tag.shareTrip', { defaultValue: 'Share my trip' })}</Text></>}
    </TouchableOpacity>
  );
}

/** Five stars. `value` shows an existing rating (read only); otherwise a tap sends it. */
export function StarRow({ bookingId, value, theme, onDone, label }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false); const [mine, setMine] = useState(value || null);
  const rate = async (n) => {
    if (mine || busy) return;
    setBusy(true);
    try { await tagAPI.rate(bookingId, n); setMine(n); onDone && onDone(n); }
    catch (e) { Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), msg(e, 'Could not save your rating.')); }
    finally { setBusy(false); }
  };
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={{ color: theme.hint, fontSize: 12 }}>{mine ? t('tag.yourRating', { defaultValue: 'Your rating' }) : (label || t('tag.rateRide', { defaultValue: 'How was it?' }))}</Text>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <TouchableOpacity key={n} disabled={!!mine || busy} onPress={() => rate(n)} hitSlop={6}>
            <Ionicons name={mine && n <= mine ? 'star' : 'star-outline'} size={28} color={mine && n <= mine ? '#F5B301' : theme.hint} />
          </TouchableOpacity>))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  sos: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#D32F2F', borderRadius: 14, height: 44, paddingHorizontal: 18 },
  sosTxt: { color: '#fff', fontWeight: '900', letterSpacing: 1 },
  share: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.5, borderRadius: 14, height: 44, paddingHorizontal: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  input: { borderWidth: 1, borderRadius: 12, minHeight: 80, padding: 10, marginTop: 12, textAlignVertical: 'top' },
  btn: { flex: 1, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
