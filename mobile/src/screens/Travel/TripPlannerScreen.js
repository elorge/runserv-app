// My Trip Planner: the customer's own plans and budgets. Not a booking.
import React, { useCallback, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View, ScrollView, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { InlineHeader } from '../../components/ui/RunservKit';
import { travelAPI } from '../../services/api';

const why = (e) => e?.response?.data?.message || 'Something went wrong. Please try again.';
const YEAR = new Date().getFullYear();
const EMPTY = { destination: '', travellers: '1', budget: '', notes: '', year: YEAR, quarter: 0, groupType: 'SOLO' };

export default function TripPlannerScreen({ navigation }) {
  const { theme } = useTheme();
  const [plans, setPlans] = useState([]);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => travelAPI.plans().then((r) => setPlans(r.data.plans)).catch((e) => Alert.alert('My Trip Planner', why(e))), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const run = async (job) => { if (busy) return; setBusy(true); try { await job(); await load(); } catch (e) { Alert.alert('My Trip Planner', why(e)); } finally { setBusy(false); } };

  const fg = { color: theme.foreground };
  const box = { borderWidth: 1, borderColor: theme.border, borderRadius: 14, padding: 12, marginBottom: 10 };
  const input = (key, placeholder, keyboardType) => <TextInput style={[box, fg]} placeholder={placeholder} placeholderTextColor={theme.hint} keyboardType={keyboardType} value={f[key]} onChangeText={(v) => setF((c) => ({ ...c, [key]: v }))} />;
  const pick = (key, options) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>{options.map(([v, label]) => (
      <TouchableOpacity key={v} accessibilityRole="button" accessibilityState={{ selected: f[key] === v }} onPress={() => setF((c) => ({ ...c, [key]: v }))} style={{ borderWidth: 2, borderRadius: 12, padding: 10, borderColor: f[key] === v ? theme.accent : theme.border }}><Text style={fg}>{label}</Text></TouchableOpacity>
    ))}</View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <InlineHeader title="My Trip Planner" onBack={() => navigation.goBack()} role="CUSTOMER" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {input('destination', 'Where to?')}
        {pick('year', [[YEAR, String(YEAR)], [YEAR + 1, String(YEAR + 1)]])}
        {pick('quarter', [[0, 'Any time'], [1, 'Jan–Mar'], [2, 'Apr–Jun'], [3, 'Jul–Sep'], [4, 'Oct–Dec']])}
        {pick('groupType', [['SOLO', 'Just me'], ['FAMILY', 'Family'], ['GROUP', 'Group']])}
        {input('travellers', 'How many people?', 'number-pad')}
        {input('budget', 'Your total budget', 'decimal-pad')}
        {input('notes', 'Anything else? (optional)')}
        <Text style={{ color: theme.hint, marginBottom: 10 }}>Not a booking, and no money is taken. Travel partners see destination, dates, group size and budget, but not your name, phone or notes.</Text>
        <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => run(async () => { await travelAPI.addPlan(f); setF(EMPTY); })} style={{ backgroundColor: theme.accent, borderRadius: 14, padding: 14, alignItems: 'center', marginBottom: 16, opacity: busy ? 0.5 : 1 }}><Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Add to my plan</Text></TouchableOpacity>
        {plans.map((p) => (
          <View key={p.id} style={box}>
            <Text style={[fg, { fontWeight: '800', fontSize: 16 }]}>{p.destination}</Text>
            <Text style={fg}>{p.quarter ? `Quarter ${p.quarter}, ` : ''}{p.year} · {p.travellers} travelling</Text>
            <Text style={fg}>Budget: {p.currency} {Number(p.budget).toLocaleString()}</Text>
            <TouchableOpacity accessibilityRole="button" onPress={() => run(() => travelAPI.removePlan(p.id))}><Text style={{ color: theme.accent, paddingTop: 8 }}>Remove</Text></TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
