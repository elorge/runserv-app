// Runserv Mail: messages worth keeping. A reply opens a support ticket.
import React, { useCallback, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, Switch } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { InlineHeader } from '../../components/ui/RunservKit';
import { mailAPI } from '../../services/api';

export default function MailScreen({ navigation }) {
  const { theme } = useTheme();
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  useFocusEffect(useCallback(() => { mailAPI.list().then((r) => { setItems(r.data.items); setMarketing(!!r.data.marketing); }).catch(() => setItems([])); }, []));
  const fg = { color: theme.foreground };
  const show = (m) => {
    setOpen(open === m.id ? null : m.id); setReply('');
    if (!m.readAt) { mailAPI.read(m.id).catch(() => {}); setItems((all) => all.map((x) => (x.id === m.id ? { ...x, readAt: new Date().toISOString() } : x))); }
  };
  const send = async (id) => {
    setBusy(true);
    try { await mailAPI.reply(id, reply.trim()); setReply(''); Alert.alert('Sent', 'Our support team will answer you.'); }
    catch (e) { Alert.alert('Mail', e?.response?.data?.message || 'Could not send. Please try again.'); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <InlineHeader title="Mail" onBack={() => navigation.goBack()} role={user?.role} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <Switch value={marketing} onValueChange={(v) => { setMarketing(v); mailAPI.consent(v).catch(() => setMarketing(!v)); }} />
          <Text style={[fg, { flex: 1 }]}>Send me trip offers and news by email</Text>
        </View>
        {items && !items.length && <Text style={fg}>No messages yet.</Text>}
        {items?.map((m) => (
          <View key={m.id} style={{ borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, borderRadius: 16, padding: 14, marginBottom: 10 }}>
            <TouchableOpacity accessibilityRole="button" onPress={() => show(m)}>
              <Text style={[fg, { fontWeight: m.readAt ? '500' : '800' }]}>{m.subject}</Text>
              <Text style={{ color: theme.hint, fontSize: 12 }}>{new Date(m.createdAt).toLocaleString()}</Text>
            </TouchableOpacity>
            {open === m.id && <>
              <Text style={[fg, { marginTop: 10 }]} selectable>{m.body}</Text>
              <TextInput style={[fg, { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 10, marginTop: 12 }]} placeholder="Reply to support" placeholderTextColor={theme.hint} multiline maxLength={2000} value={reply} onChangeText={setReply} />
              <TouchableOpacity accessibilityRole="button" disabled={busy || reply.trim().length < 5} onPress={() => send(m.id)} style={{ backgroundColor: theme.accent, borderRadius: 12, padding: 12, alignItems: 'center', marginTop: 8, opacity: busy || reply.trim().length < 5 ? 0.5 : 1 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Send reply</Text>
              </TouchableOpacity>
            </>}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
