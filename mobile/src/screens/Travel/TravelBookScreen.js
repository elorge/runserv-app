// mobile/src/screens/Travel/TravelBookScreen.js
// Choose how many seats, who is going, and any extras. Tapping Continue holds the seats for a few minutes and moves to payment.
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Alert, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { travelAPI } from '../../services/api';
import { money } from '../TagAlong/tagFormat';

export default function TravelBookScreen({ navigation, route }) {
  const e = route.params.event;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const maxQty = Math.max(1, Math.min(10, e.seatsLeft));
  const [qty, setQty] = useState(1);
  const [names, setNames] = useState(['']);
  const [pickup, setPickup] = useState('');

  const extras = e.extras || [];
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const points = e.pickupPoints || [];
  const [pickupId, setPickupId] = useState('');
  const needsPickup = points.length > 0 && extras.some((x) => x.transport && picked.includes(x.name));
  const [group, setGroup] = useState(route.params?.inviteCode || '');

  const setCount = (n) => { const q = Math.min(maxQty, Math.max(1, n)); setQty(q); setNames((old) => Array.from({ length: q }, (_, i) => old[i] || '')); };
  const extrasTotal = extras.filter((x) => picked.includes(x.name)).reduce((a, x) => a + Number(x.price) * qty, 0);
  const total = Number(e.price) * qty + extrasTotal;

  const go = async () => {
    if (names.some((n) => n.trim().length < 2)) { Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), t('travel.needNames', { defaultValue: 'Type the name of each person going.' })); return; }
    if (needsPickup && !pickupId) { Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), t('travel.needPickup', { defaultValue: 'Choose where we should pick you up.' })); return; }
    setBusy(true);
    try {
      const r = await travelAPI.hold(e.id, { qty, attendees: names.map((n) => ({ name: n.trim() })), extras: picked.map((name) => ({ name })), pickupId: pickupId || undefined, pickupPoint: pickupId ? undefined : (pickup.trim() || undefined), inviteCode: group.trim() || undefined });
      navigation.replace('TravelPay', { bookingId: r?.data?.booking?.id });
    } catch (x) {
      if (x?.code === 'TRAVEL_TERMS_REQUIRED') navigation.navigate('TravelTerms');
      else if (x?.code === 'TRAVEL_ALREADY_HELD' && x?.details?.bookingId) navigation.replace('TravelPay', { bookingId: x.details.bookingId });
      else if (x?.code === 'TRAVEL_ALREADY_BOOKED' && x?.details?.bookingId) navigation.replace('TravelTrip', { id: x.details.bookingId });
      else Alert.alert(t('travel.title', { defaultValue: 'Travel and Tours' }), x?.message || 'Could not hold your seats.');
    } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={[s.head, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}><Ionicons name="chevron-back" size={26} color={theme.foreground} /></TouchableOpacity>
        <Text style={{ color: theme.foreground, fontSize: 18, fontWeight: '800' }}>{t('travel.book', { defaultValue: 'Book now' })}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 120, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: theme.foreground, fontSize: 20, fontWeight: '800' }}>{e.title}</Text>
        <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('travel.howMany', { defaultValue: 'How many seats?' })}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
            <TouchableOpacity onPress={() => setCount(qty - 1)} style={[s.step, { borderColor: theme.border }]}><Ionicons name="remove" size={22} color={theme.foreground} /></TouchableOpacity>
            <Text style={{ color: theme.foreground, fontSize: 22, fontWeight: '800' }}>{qty}</Text>
            <TouchableOpacity onPress={() => setCount(qty + 1)} style={[s.step, { borderColor: theme.border }]}><Ionicons name="add" size={22} color={theme.foreground} /></TouchableOpacity>
            <Text style={{ color: theme.hint }}>{e.seatsLeft} {t('travel.left', { defaultValue: 'left' })}</Text>
          </View>
        </View>
        <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('travel.whoGoing', { defaultValue: 'Who is going?' })}</Text>
          {names.map((n, i) => (<TextInput key={i} value={n} onChangeText={(v) => setNames(names.map((x, j) => (j === i ? v : x)))} placeholder={i === 0 ? t('travel.yourName', { defaultValue: 'Your full name' }) : t('travel.guestName', { defaultValue: 'Guest {{n}} full name', n: i + 1 })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />))}
        </View>
        {extras.length > 0 && (
          <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{t('travel.extras', { defaultValue: 'Extras (per person)' })}</Text>
            {extras.map((x) => (<TouchableOpacity key={x.name} onPress={() => setPicked(picked.includes(x.name) ? picked.filter((n) => n !== x.name) : [...picked, x.name])} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
              <Ionicons name={picked.includes(x.name) ? 'checkbox' : 'square-outline'} size={22} color={picked.includes(x.name) ? theme.accent : theme.hint} /><Text style={{ color: theme.foreground, flex: 1 }}>{x.name}</Text><Text style={{ color: theme.hint }}>{money(x.price, e.currency)}</Text></TouchableOpacity>))}
          </View>)}
        {points.length > 0 ? (
          <View style={[s.block, { borderColor: needsPickup && !pickupId ? '#c0392b' : theme.border, backgroundColor: theme.card }]}>
            <Text style={[s.h, { color: theme.foreground }]}>{needsPickup ? t('travel.pickupPick', { defaultValue: 'Where should we pick you up?' }) : t('travel.pickupOpt', { defaultValue: 'Pickup point (optional)' })}</Text>
            {points.map((p) => (<TouchableOpacity key={p.id} onPress={() => setPickupId(pickupId === p.id ? '' : p.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
              <Ionicons name={pickupId === p.id ? 'radio-button-on' : 'radio-button-off'} size={22} color={pickupId === p.id ? theme.accent : theme.hint} />
              <View style={{ flex: 1 }}><Text style={{ color: theme.foreground, fontWeight: '600' }}>{p.name}{p.time ? ` · ${p.time}` : ''}</Text>{!!p.address && <Text style={{ color: theme.hint, fontSize: 12 }}>{p.address}</Text>}</View></TouchableOpacity>))}
          </View>
        ) : (
          <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('travel.pickup', { defaultValue: 'Pickup point (optional)' })}</Text>
          <TextInput value={pickup} onChangeText={setPickup} placeholder={t('travel.pickupHint', { defaultValue: 'Where should we pick you up?' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />
          </View>
        )}
        <View style={[s.block, { borderColor: theme.border, backgroundColor: theme.card }]}>
          <Text style={[s.h, { color: theme.foreground }]}>{t('travel.groupCode', { defaultValue: 'Group code (optional)' })}</Text>
          <TextInput value={group} onChangeText={(v) => setGroup(v.toUpperCase())} autoCapitalize="characters" placeholder={t('travel.groupHint', { defaultValue: 'From a friend who is already going' })} placeholderTextColor={theme.hint} style={[s.input, { color: theme.foreground, borderColor: theme.border }]} />
        </View>
        <Text style={{ color: theme.hint }}>{t('travel.holdNote', { defaultValue: 'Next we hold your seats for a few minutes while you pay. You pay a deposit now and the rest later, or everything now.' })}</Text>
      </ScrollView>
      <View style={[s.bar, { paddingBottom: insets.bottom + 12, backgroundColor: theme.background, borderTopColor: theme.border }]}>
        <View style={{ flex: 1 }}><Text style={{ color: theme.hint, fontSize: 12 }}>{t('travel.total', { defaultValue: 'Total' })}</Text><Text style={{ color: theme.foreground, fontWeight: '800', fontSize: 18 }}>{money(total, e.currency)}</Text></View>
        <TouchableOpacity disabled={busy} onPress={go} style={[s.cta, { backgroundColor: theme.accent }]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{t('travel.continue', { defaultValue: 'Continue' })}</Text>}</TouchableOpacity>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 8 },
  block: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 8 }, h: { fontSize: 16, fontWeight: '800' },
  step: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  cta: { paddingHorizontal: 24, paddingVertical: 14, borderRadius: 14, minWidth: 120, alignItems: 'center' },
});
