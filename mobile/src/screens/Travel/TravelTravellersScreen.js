// mobile/src/screens/Travel/TravelTravellersScreen.js
// International trips: passport details for each traveller and the documents the trip needs (visa, vaccine card, ...).
// Details are sent over the secure connection and stored encrypted; documents go to a private folder. Both are deleted after the trip.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI, uploadAPI } from '../../services/api';
import { dateText } from '../TagAlong/tagFormat';

const EMPTY = { fullName: '', passportNumber: '', nationality: 'NG', dateOfBirth: '', expiryDate: '' };
const STATUS = { MISSING: 'Not added', SUBMITTED: 'Waiting for review', APPROVED: 'Approved', REJECTED: 'Needs fixing' };

export default function TravelTravellersScreen({ navigation, route }) {
  const { bookingId, title: eventTitle } = route.params;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const load = useCallback(() => travelAPI.travellers(bookingId).then((r) => setData(r?.data || null)).catch(() => setData({ travellers: [], checklist: [] })), [bookingId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async (seat) => {
    setBusy(true);
    try { await travelAPI.saveTraveller(bookingId, seat, form); setOpen(null); setForm(EMPTY); await load(); Alert.alert(title, t('travel.passportSaved', { defaultValue: 'Saved. We keep it private and delete it after your trip.' })); }
    catch (x) { Alert.alert(title, x?.message || 'Could not save.'); } finally { setBusy(false); }
  };
  const upload = async (seat, key) => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert(title, t('travel.photoPerm', { defaultValue: 'Allow access to your photos to add one.' })); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8 });
      if (res.canceled) return;
      setBusy(true);
      const ref = await uploadAPI.uploadTagFile(res.assets[0], 'runserv/travel/docs');
      await travelAPI.travellerDoc(bookingId, seat, key, ref);
      await load();
    } catch (x) { Alert.alert(title, x?.message || 'Could not upload.'); } finally { setBusy(false); }
  };
  const inp = { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, color: theme.foreground, marginTop: 8 };
  const field = (k, ph, extra = {}) => <TextInput value={form[k]} onChangeText={(v) => setForm({ ...form, [k]: v })} placeholder={ph} placeholderTextColor={theme.hint} style={inp} autoCapitalize="characters" {...extra} />;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800', flex: 1, textAlign: 'center' }} numberOfLines={1}>{eventTitle || t('travel.passports', { defaultValue: 'Passport details' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!data ? <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} /> : (
        <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: theme.hint }}>{t('travel.passportHelp', { defaultValue: 'Add one traveller at a time, exactly as on the passport. Your passport should be valid for at least 6 months after you return.' })}</Text>
          {(data.travellers || []).map((p) => (
            <View key={p.seatNo} style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
              <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 16 }}>{t('travel.traveller', { defaultValue: 'Traveller' })} {p.seatNo}{p.name ? ` · ${p.name}` : ''}</Text>
              <Text style={{ color: p.detailsSaved ? '#2e9e5b' : theme.hint, marginTop: 2 }}>{p.detailsSaved ? `${t('travel.passportOnFile', { defaultValue: 'Passport on file, ends' })} ${p.last3}${p.deleteAfter ? ` · ${t('travel.deletedOn', { defaultValue: 'deleted after' })} ${dateText(p.deleteAfter)}` : ''}` : t('travel.passportMissing', { defaultValue: 'Passport details not added yet' })}</Text>
              {data.canEdit && (open === p.seatNo ? (
                <View>
                  {field('fullName', t('travel.fullName', { defaultValue: 'Full name as on passport' }), { autoCapitalize: 'words' })}
                  {field('passportNumber', t('travel.passportNo', { defaultValue: 'Passport number' }))}
                  {field('nationality', t('travel.nationality', { defaultValue: 'Nationality code, e.g. NG' }), { maxLength: 2 })}
                  {field('dateOfBirth', t('travel.dob', { defaultValue: 'Date of birth (YYYY-MM-DD)' }), { keyboardType: 'numbers-and-punctuation' })}
                  {field('expiryDate', t('travel.expiry', { defaultValue: 'Passport expiry (YYYY-MM-DD)' }), { keyboardType: 'numbers-and-punctuation' })}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                    <TouchableOpacity disabled={busy} onPress={() => save(p.seatNo)} style={[s.cta, { backgroundColor: theme.accent, flex: 1 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.save', { defaultValue: 'Save' })}</Text>}</TouchableOpacity>
                    <TouchableOpacity onPress={() => { setOpen(null); setForm(EMPTY); }} style={[s.cta, { borderWidth: 1, borderColor: theme.border }]}><Text style={{ color: theme.foreground, fontWeight: '700' }}>{t('travel.cancel', { defaultValue: 'Cancel' })}</Text></TouchableOpacity>
                  </View>
                </View>) : (
                <TouchableOpacity onPress={() => { setOpen(p.seatNo); setForm(EMPTY); }} style={{ marginTop: 8 }}><Text style={{ color: theme.accent, fontWeight: '800' }}>{p.detailsSaved ? t('travel.replace', { defaultValue: 'Replace details' }) : t('travel.add', { defaultValue: 'Add details' })}</Text></TouchableOpacity>))}
              {p.detailsSaved && (p.docs || []).map((d) => (
                <View key={d.key} style={s.row}>
                  <View style={{ flex: 1 }}><Text style={{ color: theme.foreground }}>{d.label}</Text><Text style={{ color: d.status === 'REJECTED' ? '#c0392b' : d.status === 'APPROVED' ? '#2e9e5b' : theme.hint, fontSize: 12 }}>{STATUS[d.status] || d.status}{d.note ? `: ${d.note}` : ''}</Text></View>
                  {data.canEdit && d.status !== 'APPROVED' && <TouchableOpacity disabled={busy} onPress={() => upload(p.seatNo, d.key)}><Text style={{ color: theme.accent, fontWeight: '800' }}>{d.status === 'MISSING' ? t('travel.upload', { defaultValue: 'Upload' }) : t('travel.reupload', { defaultValue: 'Replace' })}</Text></TouchableOpacity>}
                </View>))}
            </View>))}
        </ScrollView>)}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  block: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 4 },
  cta: { borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#8883' },
});
