// mobile/src/screens/Shared/TripChatScreen.js
// In-app chat for one trip. Route params: { kind: 'ride' | 'delivery', tripId, counterpartName }.
// Quick replies are sent as codes, so each person reads them in their own language.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Image, TextInput, FlatList, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, Alert, ScrollView, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { chatAPI } from '../../services/api';
import socketService from '../../services/socket';

const BLUE = '#0092F5';
const makeId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export default function TripChatScreen({ route, navigation }) {
  const { kind, tripId, counterpartName } = route.params || {};
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState([]);
  const [meta, setMeta] = useState({ canSend: false, quickKeys: [], maxLength: 500 });
  const [text, setText] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const listRef = useRef(null);

  const merge = useCallback((incoming) => setMessages((cur) => {
    const byId = new Map(cur.map((m) => [m.clientId || m.id, m]));
    incoming.forEach((m) => byId.set(m.clientId || m.id, { ...m, pending: false }));
    return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }), []);

  const load = useCallback(async () => {
    try {
      const r = await chatAPI.list(kind, tripId); const d = r?.data?.data ?? r?.data;
      setMeta({ canSend: d.canSend, quickKeys: d.quickKeys || [], maxLength: d.maxLength || 500 });
      merge(d.messages || []);
      if (d.unread) chatAPI.read(kind, tripId).catch(() => {});
    } catch { setUnavailable(true); }
  }, [kind, tripId, merge]);

  useEffect(() => {
    load();
    const onMsg = (p) => { if (p?.tripId !== tripId) return; merge([p.message]); chatAPI.read(kind, tripId).catch(() => {}); };
    socketService.on('chat:message', onMsg);
    const poll = setInterval(load, 20000); // safety net if the socket drops
    return () => { socketService.off('chat:message', onMsg); clearInterval(poll); };
  }, [load, merge, kind, tripId]);

  useEffect(() => { navigation.setOptions?.({ title: counterpartName || t('tripChat.title') }); }, [navigation, counterpartName, t]);
  useEffect(() => { setTimeout(() => listRef.current?.scrollToEnd?.({ animated: true }), 50); }, [messages.length]);

  const send = async (payload) => {
    const clientId = makeId();
    const optimistic = { id: clientId, clientId, senderId: user?.id, body: payload.quickKey || payload.body, quickKey: payload.quickKey || null, createdAt: new Date().toISOString(), pending: true };
    merge([optimistic]);
    try { const r = await chatAPI.send(kind, tripId, { ...payload, clientId }); merge([{ ...(r.data.data ?? r.data).message, clientId }]); }
    catch (e) {
      setMessages((cur) => cur.filter((m) => m.clientId !== clientId));
      Alert.alert(t('tripChat.title'), e?.response?.data?.message || t('tripChat.couldNotSend'));
      if (payload.body) setText(payload.body);
    }
  };
  const submit = () => { const body = text.trim(); if (!body) return; setText(''); send({ body }); };

  const onLong = (m) => {
    if (m.senderId === user?.id) return;
    Alert.alert(t('tripChat.reportTitle'), t('tripChat.reportBody'), [
      { text: t('tripChat.cancel'), style: 'cancel' },
      { text: t('tripChat.report'), style: 'destructive', onPress: () => chatAPI.report(m.id).then(() => Alert.alert(t('tripChat.reportDone'))).catch(() => {}) },
    ]);
  };

  const label = (m) => (m.quickKey ? t(`tripChat.quick.${m.quickKey}`, { defaultValue: m.body }) : m.body);
  const renderItem = ({ item }) => {
    const mine = item.senderId === user?.id;
    return (
      <TouchableOpacity activeOpacity={0.9} onLongPress={() => onLong(item)} style={[s.row, mine ? s.rowMine : s.rowTheirs]}>
        <View style={[s.bubble, mine ? s.bubbleMine : { backgroundColor: theme.backgroundAlt, borderColor: theme.border, borderWidth: 1 }]}>
          <Text style={[s.msg, { color: mine ? '#fff' : theme.text }]}>{label(item)}</Text>
          <View style={s.metaRow}>
            <Text style={[s.time, { color: mine ? 'rgba(255,255,255,0.75)' : theme.hint }]}>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
            {mine && <Ionicons name={item.pending ? 'time-outline' : item.readAt ? 'checkmark-done' : 'checkmark'} size={13} color="rgba(255,255,255,0.8)" />}
          </View>
          {item.flagged && !mine && <Text style={[s.note, { color: theme.hint }]}>{t('tripChat.phoneNote')}</Text>}
        </View>
      </TouchableOpacity>
    );
  };

  if (unavailable) return <View style={[s.center, { backgroundColor: theme.background }]}><Text style={{ color: theme.text }}>{t('tripChat.unavailable')}</Text></View>;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle="light-content" />
      <View style={[s.head, { backgroundColor: '#01152B' }]}>
        {kind === 'delivery'
          ? <Ionicons name="cube-outline" size={30} color="#FFC21A" />
          : <Image source={require('../../../assets/vehicles/car_blue_sm.png')} style={s.headCar} resizeMode="contain" />}
        <View style={{ flex: 1 }}>
          <Text style={s.headName} numberOfLines={1}>{counterpartName || t('tripChat.title')}</Text>
          <Text style={s.headSub}>{kind === 'delivery' ? t('tripChat.headDelivery', { defaultValue: 'Delivery chat' }) : t('tripChat.headRide', { defaultValue: 'Ride chat' })}</Text>
        </View>
      </View>
      <FlatList ref={listRef} data={messages} keyExtractor={(m) => m.clientId || m.id} renderItem={renderItem}
        contentContainerStyle={{ padding: 14, flexGrow: 1 }}
        ListEmptyComponent={<View style={s.center}><Ionicons name="chatbubbles-outline" size={40} color={theme.hint} /><Text style={[s.empty, { color: theme.hint }]}>{t('tripChat.empty')}</Text></View>} />
      {meta.canSend ? (
        <View style={{ paddingBottom: Math.max(insets.bottom, 8), borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.backgroundAlt }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
            {meta.quickKeys.map((k) => (
              <TouchableOpacity key={k} style={[s.chip, { borderColor: BLUE }]} onPress={() => send({ quickKey: k })}><Text style={s.chipText}>{t(`tripChat.quick.${k}`)}</Text></TouchableOpacity>
            ))}
          </ScrollView>
          <View style={s.inputRow}>
            <TextInput style={[s.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]} value={text} onChangeText={setText}
              placeholder={t('tripChat.placeholder')} placeholderTextColor={theme.hint} maxLength={meta.maxLength} multiline />
            <TouchableOpacity style={[s.sendBtn, { opacity: text.trim() ? 1 : 0.4 }]} onPress={submit} disabled={!text.trim()} accessibilityLabel={t('tripChat.send')}>
              <Ionicons name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={{ padding: 14, paddingBottom: Math.max(insets.bottom, 14), backgroundColor: theme.backgroundAlt }}><Text style={{ color: theme.hint, textAlign: 'center' }}>{t('tripChat.closed')}</Text></View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  headCar: { width: 44, height: 44 }, headName: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' }, headSub: { color: '#02BDFE', fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  empty: { marginTop: 10, textAlign: 'center' },
  row: { flexDirection: 'row', marginBottom: 8 }, rowMine: { justifyContent: 'flex-end' }, rowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  bubbleMine: { backgroundColor: BLUE, borderBottomRightRadius: 4 },
  msg: { fontSize: 15 }, metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 2 }, time: { fontSize: 11 }, note: { fontSize: 11, marginTop: 4, fontStyle: 'italic' },
  chips: { paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8 }, chipText: { color: BLUE, fontSize: 13, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 12, gap: 8 },
  input: { flex: 1, maxHeight: 110, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, fontSize: 15 },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
});
