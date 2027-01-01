// mobile/src/components/TripChatButton.js
// Small round "Chat" button for the active ride / delivery screens. It hides itself unless chat is live and open for this trip
// (the server answers 404/410 otherwise), and shows a red dot when the other person has written.
import React, { useEffect, useState, useCallback } from 'react';
import { TouchableOpacity, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { chatAPI } from '../services/api';
import socketService from '../services/socket';

export default function TripChatButton({ kind, tripId, counterpartName, navigation, style }) {
  const [state, setState] = useState({ show: false, unread: 0 });
  const check = useCallback(async () => {
    if (!tripId) return;
    try { const r = await chatAPI.list(kind, tripId); const d = r?.data?.data ?? r?.data; setState({ show: !!d, unread: d?.unread || 0 }); }
    catch { setState({ show: false, unread: 0 }); }
  }, [kind, tripId]);
  useEffect(() => {
    check();
    const onMsg = (p) => { if (p?.tripId === tripId) check(); };
    socketService.on('chat:message', onMsg);
    const unsub = navigation?.addListener?.('focus', check);
    return () => { socketService.off('chat:message', onMsg); unsub?.(); };
  }, [check, tripId, navigation]);
  if (!state.show) return null;
  return (
    <TouchableOpacity style={[s.btn, style]} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Chat"
      onPress={() => navigation.navigate('TripChat', { kind, tripId, counterpartName })}>
      <Ionicons name="chatbubble-ellipses" size={20} color="#FFFFFF" />
      {state.unread > 0 && <View style={s.dot} />}
    </TouchableOpacity>
  );
}
const s = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#0092F5', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  dot: { position: 'absolute', top: 6, right: 6, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FF3B30', borderWidth: 2, borderColor: '#0092F5' },
});
