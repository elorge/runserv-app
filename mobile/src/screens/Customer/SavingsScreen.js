// Locked savings pots. The server holds the money and enforces the lock; this screen only asks it.
import React, { useCallback, useState, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { InlineHeader } from '../../components/ui/RunservKit';
import { walletAPI } from '../../services/api';
import { withTxnPin } from '../../utils/pinFlow';

const DAY = 86400000;
const TERMS = [1, 3, 6, 12];
const why = (e) => e?.response?.data?.message || 'Something went wrong. Please try again.';

export default function SavingsScreen({ navigation }) {
  const { theme } = useTheme();
  const { formatMoney } = useCurrency();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [months, setMonths] = useState(3);
  const [amounts, setAmounts] = useState({});
  const keys = useRef({});   // one key per intended top-up, so a retry cannot save twice

  const load = useCallback(async () => {
    try { const r = await walletAPI.savings(); setData(r.data); setError(''); }
    catch (e) { setError(why(e)); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (job) => {
    if (busy) return;
    setBusy(true);
    try { await job(); await load(); }
    catch (e) { if (!e?.cancelled) Alert.alert('Savings', e?.response ? why(e) : 'We could not confirm this. Check your wallet history before trying again.'); }
    finally { setBusy(false); }
  };

  const create = () => run(async () => {
    const until = new Date(Date.now() + Math.min(months * 30, 365) * DAY);
    await walletAPI.createPot({ name, target: Number(target), unlockAt: until.toISOString() });
    setName(''); setTarget('');
  });
  const add = (pot) => run(async () => {
    const amount = Number(amounts[pot.id]);
    const intent = `${pot.id}:${amount}`;
    keys.current[intent] = keys.current[intent] || Crypto.randomUUID();
    await withTxnPin((txnPin) => walletAPI.addToPot(pot.id, { amount, key: keys.current[intent], txnPin }));
    delete keys.current[intent];
    setAmounts((a) => ({ ...a, [pot.id]: '' }));
  });
  const close = (pot) => Alert.alert('Close this pot?', `${formatMoney(Number(pot.saved))} goes back to your wallet.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Move to wallet', onPress: () => run(() => withTxnPin((txnPin) => walletAPI.releasePot(pot.id, { txnPin }))) },
  ]);

  const card = [s.card, { backgroundColor: theme.card, borderColor: theme.border }];
  const fg = { color: theme.foreground };
  const hint = { color: theme.hint };
  const input = [s.input, fg, { borderColor: theme.border }];
  const button = (label, onPress, off) => (
    <TouchableOpacity accessibilityRole="button" disabled={busy || off} onPress={onPress} style={[s.btn, { backgroundColor: theme.accent, opacity: busy || off ? 0.5 : 1 }]}>
      <Text style={s.btnText}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <InlineHeader title="Locked savings" onBack={() => navigation.goBack()} role="CUSTOMER" />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        {!!error && <Text style={[s.gap, fg]}>{error} Pull down to try again.</Text>}
        {data?.pots.map((p) => (
          <View key={p.id} style={card}>
            <Text style={[s.title, fg]}>{p.name}</Text>
            <Text style={fg}>{formatMoney(Number(p.saved))} of {formatMoney(Number(p.target))}</Text>
            <View style={[s.meter, { backgroundColor: theme.border }]}><View style={{ height: '100%', width: `${Math.min((p.saved / p.target) * 100, 100)}%`, backgroundColor: theme.accent }} /></View>
            <Text style={hint}>{p.unlocked ? 'Unlocked' : `Locked until ${new Date(p.unlockAt).toLocaleDateString()} or the target is reached`}</Text>
            {data.enabled && <>
              <TextInput style={input} placeholder="Amount to add" placeholderTextColor={theme.hint} keyboardType="decimal-pad" value={amounts[p.id] || ''} onChangeText={(v) => setAmounts((a) => ({ ...a, [p.id]: v }))} />
              {button('Add money', () => add(p), !(Number(amounts[p.id]) >= 50))}
            </>}
            {(p.unlocked || !Number(p.saved)) && button('Move to wallet and close', () => close(p))}
          </View>
        ))}
        {data && !data.enabled && <Text style={[s.gap, hint]}>New savings are not open yet.</Text>}
        {data?.enabled && (
          <View style={card}>
            <Text style={[s.title, fg]}>New pot</Text>
            <TextInput style={input} placeholder="What are you saving for?" placeholderTextColor={theme.hint} maxLength={40} value={name} onChangeText={setName} />
            <TextInput style={input} placeholder="Target amount" placeholderTextColor={theme.hint} keyboardType="number-pad" value={target} onChangeText={setTarget} />
            <Text style={hint}>Lock for</Text>
            <View style={s.terms}>{TERMS.map((m) => (
              <TouchableOpacity key={m} accessibilityRole="button" accessibilityState={{ selected: m === months }} onPress={() => setMonths(m)} style={[s.term, { borderColor: m === months ? theme.accent : theme.border }]}>
                <Text style={fg}>{m} mo</Text>
              </TouchableOpacity>
            ))}</View>
            <Text style={hint}>Money you add cannot be taken out until the date or until you reach the target. No interest is paid.</Text>
            {button('Create pot', create, !name.trim() || !(Number(target) >= 100))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  body: { padding: 16, paddingBottom: 40 }, gap: { marginBottom: 12 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 12, gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16 },
  btn: { borderRadius: 12, padding: 14, alignItems: 'center' }, btnText: { color: '#FFFFFF', fontWeight: '800' },
  meter: { height: 10, borderRadius: 5, overflow: 'hidden' },
  terms: { flexDirection: 'row', gap: 8 }, term: { flex: 1, borderWidth: 2, borderRadius: 12, padding: 10, alignItems: 'center' },
});
