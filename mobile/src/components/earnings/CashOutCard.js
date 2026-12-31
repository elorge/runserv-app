// mobile/src/components/earnings/CashOutCard.js
//
// "Cash out": the wallet balance with the three things you do with it (Top up, Withdraw, History) and the newest wallet
// activity with translated statuses. Provider-free: it never names a payment processor.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const MASK = '••••••';
const TONE = { CREDIT: '#34D399', REFUND: '#A78BFA', DEBIT: '#F87171', WITHDRAWAL: '#F59E0B' };
const ICON = { CREDIT: 'arrow-down', REFUND: 'refresh', DEBIT: 'arrow-up', WITHDRAWAL: 'cash-outline' };
const IN = new Set(['CREDIT', 'REFUND']);

export default function CashOutCard({ theme, role, balance, formatMoney, hidden, actions, txns, locale, labels, onSeeAll, statusLabel }) {
  return (
    <View>
      <View style={[st.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
        <View style={st.top}>
          <View style={{ flex: 1 }}>
            <Text style={[st.kicker, { color: theme.hint }]}>{labels.title}</Text>
            <Text style={[st.bal, { color: theme.foreground }]} numberOfLines={1} adjustsFontSizeToFit>
              {hidden ? MASK : formatMoney(balance, { decimals: 2 })}
            </Text>
            <Text style={[st.sub, { color: theme.hint }]}>{labels.sub}</Text>
          </View>
          <View style={[st.badge, { backgroundColor: role.accent + '22' }]}>
            <Ionicons name="wallet-outline" size={22} color={role.accent} />
          </View>
        </View>
        <View style={[st.actions, actions.length > 4 && { flexWrap: 'wrap' }]}>
          {actions.map((a) => (
            <TouchableOpacity
              key={a.key} onPress={a.onPress} activeOpacity={0.85}
              style={[st.btn, actions.length > 4 && { flexBasis: '30%' }, a.primary ? { backgroundColor: role.accent } : { backgroundColor: theme.pill, borderColor: theme.border, borderWidth: 1 }]}
              accessibilityRole="button" accessibilityLabel={a.label}
            >
              <Ionicons name={a.icon} size={17} color={a.primary ? '#080C18' : theme.foreground} />
              <Text style={[st.btnTxt, { color: a.primary ? '#080C18' : theme.foreground }]} numberOfLines={1}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {txns.length > 0 ? (
        <View style={st.listWrap}>
          <View style={st.listHead}>
            <Text style={[st.kicker, { color: theme.hint }]}>{labels.activity}</Text>
            <TouchableOpacity onPress={onSeeAll} accessibilityRole="button" activeOpacity={0.7}>
              <Text style={[st.seeAll, { color: role.accent }]}>{labels.seeAll}</Text>
            </TouchableOpacity>
          </View>
          <View style={[st.list, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            {txns.map((tx, i) => {
              const type = String(tx.type || '').toUpperCase();
              const tone = TONE[type] || TONE.DEBIT;
              const inflow = IN.has(type);
              return (
                <View key={tx.id ?? i} style={[st.row, i < txns.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border }]}>
                  <View style={[st.ico, { backgroundColor: tone + '22' }]}>
                    <Ionicons name={ICON[type] || 'swap-vertical'} size={15} color={tone} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[st.desc, { color: theme.foreground }]} numberOfLines={1}>{tx.description || labels.wallet}</Text>
                    <Text style={[st.date, { color: theme.hint }]} numberOfLines={1}>
                      {[tx.createdAt ? new Date(tx.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '', statusLabel(tx.status)].filter(Boolean).join(' • ')}
                    </Text>
                  </View>
                  <Text style={[st.amt, { color: inflow ? '#34D399' : theme.foreground }]} numberOfLines={1}>
                    {hidden ? MASK : `${inflow ? '+' : '-'}${formatMoney(Math.abs(Number(tx.amount) || 0))}`}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  bal: { fontSize: 26, fontWeight: '900', letterSpacing: -0.5, marginTop: 6 },
  sub: { fontSize: 12, marginTop: 4 },
  badge: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 16 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14 },
  btnTxt: { fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
  listWrap: { marginTop: 16 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, marginBottom: 8 },
  seeAll: { fontSize: 12, fontWeight: '800' },
  list: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  ico: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  desc: { fontSize: 13, fontWeight: '600', marginBottom: 2 },
  date: { fontSize: 11 },
  amt: { fontSize: 13.5, fontWeight: '800', flexShrink: 0, maxWidth: '38%' },
});
