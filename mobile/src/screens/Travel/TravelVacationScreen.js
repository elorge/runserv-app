// mobile/src/screens/Travel/TravelVacationScreen.js
// "Plan my holiday": the customer describes a trip and Runserv (with its travel partner) replies with a quote.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money, dateText } from '../TagAlong/tagFormat';

export default function TravelVacationScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState(null);
  const [f, setF] = useState({ destination: '', travellers: '1', fromDate: '', toDate: '', budget: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const load = useCallback(() => travelAPI.vacations().then((r) => setList(r?.data?.requests || [])).catch(() => setList([])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const send = async () => {
    setBusy(true);
    try {
      await travelAPI.requestVacation({ destination: f.destination, travellers: Number(f.travellers) || 1, fromDate: f.fromDate || undefined, toDate: f.toDate || undefined, budget: f.budget || undefined, notes: f.notes || undefined });
      setF({ destination: '', travellers: '1', fromDate: '', toDate: '', budget: '', notes: '' }); await load();
      Alert.alert(title, t('travel.vacationSent', { defaultValue: 'Sent. We will reply here and send you a notification.' }));
    } catch (x) { Alert.alert(title, x?.message || 'Could not send.'); } finally { setBusy(false); }
  };
  const inp = { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, color: theme.foreground, marginTop: 8 };
  const set = (k) => (v) => setF({ ...f, [k]: v });
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800', flex: 1, textAlign: 'center' }}>{t('travel.vacation', { defaultValue: 'Plan my holiday' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: theme.hint }}>{t('travel.vacationHelp', { defaultValue: 'Tell us where you want to go. We reply with a price for flights, hotel and visa help where needed.' })}</Text>
        <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <TextInput value={f.destination} onChangeText={set('destination')} placeholder={t('travel.destination', { defaultValue: 'Where to? e.g. Dubai' })} placeholderTextColor={theme.hint} style={inp} />
          <TextInput value={f.travellers} onChangeText={set('travellers')} placeholder={t('travel.howMany', { defaultValue: 'How many travellers' })} placeholderTextColor={theme.hint} style={inp} keyboardType="number-pad" />
          <TextInput value={f.fromDate} onChangeText={set('fromDate')} placeholder={t('travel.leaving', { defaultValue: 'Leaving (YYYY-MM-DD, optional)' })} placeholderTextColor={theme.hint} style={inp} keyboardType="numbers-and-punctuation" />
          <TextInput value={f.toDate} onChangeText={set('toDate')} placeholder={t('travel.returning', { defaultValue: 'Returning (YYYY-MM-DD, optional)' })} placeholderTextColor={theme.hint} style={inp} keyboardType="numbers-and-punctuation" />
          <TextInput value={f.budget} onChangeText={set('budget')} placeholder={t('travel.budget', { defaultValue: 'Budget in naira (optional)' })} placeholderTextColor={theme.hint} style={inp} keyboardType="number-pad" />
          <TextInput value={f.notes} onChangeText={set('notes')} placeholder={t('travel.notes', { defaultValue: 'Anything else we should know' })} placeholderTextColor={theme.hint} style={[inp, { minHeight: 80, textAlignVertical: 'top' }]} multiline maxLength={1000} />
          <TouchableOpacity disabled={busy} onPress={send} style={[s.cta, { backgroundColor: theme.accent, marginTop: 12 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.sendRequest', { defaultValue: 'Send request' })}</Text>}</TouchableOpacity>
        </View>
        {list === null ? <ActivityIndicator color={theme.accent} /> : list.map((r) => (
          <View key={r.id} style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={{ color: theme.foreground, fontWeight: '800' }}>{r.destination} · {r.travellers}</Text>
            <Text style={{ color: theme.hint, fontSize: 12 }}>{dateText(r.createdAt)} · {r.status === 'OPEN' ? t('travel.waitingReply', { defaultValue: 'Waiting for our reply' }) : r.status === 'QUOTED' ? t('travel.replied', { defaultValue: 'We replied' }) : t('travel.closed', { defaultValue: 'Closed' })}</Text>
            {!!r.reply && <Text style={{ color: theme.foreground, marginTop: 6 }}>{r.reply}{r.replyAmount ? `\n${money(Number(r.replyAmount), 'NGN')}` : ''}</Text>}
          </View>))}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  block: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 2 },
  cta: { borderRadius: 14, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
});
