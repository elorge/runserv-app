// mobile/src/screens/TagAlong/TagTermsScreen.js
// Rider or host terms: read, tick every box, accept. Shown the first time someone books, applies, offers a route or starts a trip,
// and again whenever the text version changes. After accepting the person goes back and repeats what they were doing.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { tagAPI } from '../../services/api';

export default function TagTermsScreen({ navigation, route: nav }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const role = nav?.params?.role === 'HOST' ? 'HOST' : 'RIDER';
  const [terms, setTerms] = useState(null);
  const [ticks, setTicks] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    tagAPI.terms(role).then((r) => { setTerms(r?.data?.terms); setTicks((r?.data?.terms?.checks || []).map(() => false)); })
      .catch((e) => setError(e?.message || 'Could not load the terms.'));
  }, [role]);

  const all = ticks.length > 0 && ticks.every(Boolean);
  const accept = async () => {
    setBusy(true);
    try { await tagAPI.acceptTerms(role, terms.version); navigation.goBack(); }
    catch (e) {
      Alert.alert(t('tag.title', { defaultValue: 'Tag along' }), e?.message || 'Could not save your answer.');
      if (e?.code === 'TAG_TERMS_OUTDATED') { setTerms(null); tagAPI.terms(role).then((r) => { setTerms(r?.data?.terms); setTicks((r?.data?.terms?.checks || []).map(() => false)); }).catch(() => {}); }
    } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[s.head, { paddingTop: insets.top + 8, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="close" size={26} color={theme.text} /></TouchableOpacity>
        <Text style={[s.title, { color: theme.text }]}>{terms?.title || t('tag.terms', { defaultValue: 'Terms' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      {!terms && !error && <ActivityIndicator style={{ marginTop: 40 }} color={theme.accent} />}
      {!!error && <Text style={{ color: theme.error || '#c00', padding: 20 }}>{error}</Text>}
      {terms && (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}>
          <Text style={{ color: theme.text, lineHeight: 21, marginBottom: 12 }}>{terms.intro}</Text>
          {terms.sections.map((sec) => (
            <View key={sec.h} style={{ marginTop: 14 }}>
              <Text style={{ color: theme.text, fontWeight: '700', fontSize: 16, marginBottom: 6 }}>{sec.h}</Text>
              {sec.p.map((para, i) => <Text key={i} style={{ color: theme.hint, lineHeight: 20, marginBottom: 6 }}>{para}</Text>)}
            </View>
          ))}
          <View style={{ marginTop: 22 }}>
            {terms.checks.map((c, i) => (
              <TouchableOpacity key={i} style={s.row} onPress={() => setTicks((a) => a.map((v, j) => (j === i ? !v : v)))} accessibilityRole="checkbox" accessibilityState={{ checked: !!ticks[i] }}>
                <Ionicons name={ticks[i] ? 'checkbox' : 'square-outline'} size={24} color={ticks[i] ? theme.accent : theme.hint} />
                <Text style={{ color: theme.text, flex: 1, marginLeft: 10, lineHeight: 20 }}>{c}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity disabled={!all || busy} onPress={accept} style={[s.btn, { backgroundColor: theme.accent, opacity: !all || busy ? 0.5 : 1 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('tag.iAccept', { defaultValue: 'I accept' })}</Text>}
          </TouchableOpacity>
          <Text style={{ color: theme.hint, fontSize: 12, marginTop: 10 }}>{t('tag.termsVersion', { defaultValue: 'Version' })} {terms.version}</Text>
        </ScrollView>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 14 },
  btn: { marginTop: 8, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  btnTxt: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
