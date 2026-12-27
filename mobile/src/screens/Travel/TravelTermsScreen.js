// mobile/src/screens/Travel/TravelTermsScreen.js
// Travel terms: read, tick every box, accept. Shown the first time someone books and whenever the text version changes.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';

export default function TravelTermsScreen({ navigation }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [terms, setTerms] = useState(null);
  const [ticks, setTicks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => travelAPI.terms().then((r) => { setTerms(r?.data?.terms); setTicks((r?.data?.terms?.checks || []).map(() => false)); }).catch((e) => setError(e?.message || 'Could not load the terms.'));
  useEffect(() => { load(); }, []);
  const all = ticks.length > 0 && ticks.every(Boolean);
  const accept = async () => {
    setBusy(true);
    try { await travelAPI.acceptTerms(terms.version); navigation.goBack(); }
    catch (e) { Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), e?.message || 'Could not save your answer.'); if (e?.code === 'TRAVEL_TERMS_OUTDATED') { setTerms(null); load(); } }
    finally { setBusy(false); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[s.head, { paddingTop: insets.top + 8, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="close" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800' }}>{terms?.title || t('travel.terms', { defaultValue: 'Terms' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!terms && !error && <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} />}
      {!!error && <Text style={{ color: '#c00', padding: 20 }}>{error}</Text>}
      {terms && (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
          <Text style={{ color: theme.foreground, lineHeight: 21, marginBottom: 12 }}>{terms.intro}</Text>
          {terms.sections.map((sec) => (<View key={sec.h} style={{ marginTop: 14 }}><Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 15 }}>{sec.h}</Text>{sec.p.map((p, i) => <Text key={i} style={{ color: theme.hint, lineHeight: 20, marginTop: 4 }}>{p}</Text>)}</View>))}
          <View style={{ marginTop: 20, gap: 10 }}>
            {terms.checks.map((c, i) => (
              <TouchableOpacity key={c} onPress={() => setTicks(ticks.map((x, j) => (j === i ? !x : x)))} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <Ionicons name={ticks[i] ? 'checkbox' : 'square-outline'} size={22} color={ticks[i] ? theme.accent : theme.hint} /><Text style={{ color: theme.foreground, flex: 1 }}>{c}</Text>
              </TouchableOpacity>))}
          </View>
          <TouchableOpacity disabled={!all || busy} onPress={accept} style={[s.btn, { backgroundColor: all ? theme.accent : theme.border }]}><Text style={{ color: all ? '#fff' : theme.hint, fontWeight: '800' }}>{busy ? '…' : t('travel.accept', { defaultValue: 'I agree' })}</Text></TouchableOpacity>
        </ScrollView>)}
    </View>
  );
}
const s = StyleSheet.create({ head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1 }, btn: { marginTop: 24, paddingVertical: 14, borderRadius: 14, alignItems: 'center' } });
