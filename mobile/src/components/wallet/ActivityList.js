// mobile/src/components/wallet/ActivityList.js
//
// The wallet's activity feed: rows grouped under "Today / Yesterday / 8 Dec".
// Money in is green with a +, money out is plain text with a -. A completed row shows just its time; anything that has
// not settled (pending, failed, rejected) wears a small status chip so nothing is ambiguous. Provider names are removed
// from descriptions (utils/paymentRails.cleanTxText) so history reads the same whoever carried the payment.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getTxStatus } from '../../utils/txStatus';
import { cleanTxText } from '../../utils/paymentRails';
import { isInflow, isSettled, txMeta } from '../../utils/walletInsights';

const MASK = '••••';

function Row({ item, theme, mode, formatMoney, locale, t, hidden, last }) {
  const meta = txMeta(item);
  const inflow = isInflow(item);
  const settled = isSettled(item);
  const status = getTxStatus(item, t);
  const dead = ['FAILED', 'REJECTED', 'CANCELLED'].includes(String(item.status || '').toUpperCase());
  const green = mode === 'dark' ? '#34D399' : '#047857';
  const tone = meta.tone === 'in' ? green : theme.foreground;
  const title = cleanTxText(item.description) || (inflow ? t('wallet.moneyIn') : t('wallet.moneyOut'));
  const time = new Date(item.createdAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const amount = `${inflow ? '+' : '-'} ${hidden ? MASK : formatMoney(item.amount, { decimals: 2 })}`;

  return (
    <View
      style={[st.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]}
      accessible accessibilityLabel={`${title}. ${hidden ? '' : amount}. ${settled ? time : status.label}`}
    >
      <View style={[st.icon, meta.tone === 'in' ? { backgroundColor: green + '1A' } : { backgroundColor: theme.pill, borderColor: theme.border, borderWidth: 1 }]}>
        <Ionicons name={meta.icon} size={19} color={tone} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[st.title, { color: theme.foreground }]} numberOfLines={1}>{title}</Text>
        <View style={st.sub}>
          <Text style={[st.time, { color: theme.hint }]}>{time}</Text>
          {!settled && (
            <View style={[st.chip, { backgroundColor: status.color + '22' }]}>
              <Text style={[st.chipTxt, { color: status.color }]}>{status.label}</Text>
            </View>
          )}
        </View>
      </View>
      <Text
        style={[st.amount, { color: settled ? tone : theme.hint }, dead && { textDecorationLine: 'line-through' }]}
        numberOfLines={1}
      >
        {amount}
      </Text>
    </View>
  );
}

/** sections: from walletInsights.groupByDay. dayLabel(section) -> string. */
export default function ActivityList({ sections, theme, mode, formatMoney, locale, t, hidden, dayLabel }) {
  return (
    <View>
      {sections.map((s) => (
        <View key={s.key} style={st.section}>
          <Text style={[st.day, { color: theme.hint }]}>{dayLabel(s)}</Text>
          <View style={[st.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            {s.items.map((item, i) => (
              <Row
                key={item.id ?? `${s.key}-${i}`} item={item} theme={theme} mode={mode} formatMoney={formatMoney}
                locale={locale} t={t} hidden={hidden} last={i === s.items.length - 1}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  section: { marginBottom: 14 },
  day: { fontSize: 10, fontWeight: '800', letterSpacing: 2.2, marginBottom: 8, marginLeft: 4 },
  card: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14, fontWeight: '700' },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  time: { fontSize: 11.5, fontWeight: '500' },
  chip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  chipTxt: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },
  amount: { fontSize: 14.5, fontWeight: '800', maxWidth: '40%' },
});
