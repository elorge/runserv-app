// mobile/src/screens/Travel/TravelCompanyCodeScreen.js
// Staff type the code their company gave them. Check it, then claim the seat: no payment, the company has already paid.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { dateText } from '../TagAlong/tagFormat';

export default function TravelCompanyCodeScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState('');
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const title = t('travel.title', { defaultValue: 'Travel and Tours' });
  const fail = (x) => Alert.alert(title, x?.message || 'Something went wrong. Try again.');

  const check = async () => {
    setBusy(true); setInfo(null);
    try { const r = await travelAPI.sponsorPreview(code.trim()); setInfo(r?.data?.code || null); } catch (x) { fail(x); } finally { setBusy(false); }
  };
  const claim = async () => {
    setBusy(true);
    try {
      const r = await travelAPI.sponsorClaim(info.code);
      const b = r?.data?.booking;
      Alert.alert(title, t('travel.claimed', { defaultValue: 'Your seat is booked. Your company has paid.' }));
      if (b?.id) navigation.replace('TravelTrip', { id: b.id }); else navigation.goBack();
    } catch (x) { fail(x); } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={s.head}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{t('travel.companyCode', { defaultValue: 'Company code' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <View style={{ padding: 20, gap: 14 }}>
        <Text style={{ color: theme.hint }}>{t('travel.companyCodeSub', { defaultValue: 'Did your company buy you a seat? Type the code they gave you.' })}</Text>
        <TextInput value={code} onChangeText={(v) => { setCode(v.toUpperCase()); setInfo(null); }} autoCapitalize="characters" autoCorrect={false} placeholder="TS-XXXXXXXX" placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />
        {!info && (<TouchableOpacity disabled={busy || code.trim().length < 6} onPress={check} style={[s.cta, { backgroundColor: busy || code.trim().length < 6 ? theme.border : theme.accent }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.checkCode', { defaultValue: 'Check code' })}</Text>}</TouchableOpacity>)}
        {info && (
          <View style={[s.card, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={{ color: theme.hint }}>{info.company}</Text>
            <Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 18, marginTop: 2 }}>{info.title}</Text>
            <Text style={{ color: theme.hint, marginTop: 2 }}>{dateText(info.startAt)}{info.city ? ` · ${info.city}` : ''}</Text>
            {info.canClaim ? (
              <TouchableOpacity disabled={busy} onPress={claim} style={[s.cta, { backgroundColor: theme.accent, marginTop: 14 }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.claimSeat', { defaultValue: 'Claim my seat' })}</Text>}</TouchableOpacity>
            ) : (
              <Text style={{ color: '#c0392b', marginTop: 12, fontWeight: '600' }}>{info.notMember ? t('travel.notMember', { defaultValue: 'This code is for staff of another company, or you have not joined this company in Runserv yet.' }) : info.status !== 'AVAILABLE' ? t('travel.codeUsed', { defaultValue: 'This code has already been used.' }) : t('travel.codeClosed', { defaultValue: 'This event is no longer open.' })}</Text>
            )}
          </View>)}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, letterSpacing: 1 },
  cta: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
});
