// mobile/src/components/wallet/WalletPass.js
//
// The Wallet Pass: the wallet drawn as the same boarding-pass ticket the Driver and Courier passes use.
//   head  – brand gradient with faint "signal rings", the pass code, the balance (rolls up when it loads) and this month's flow
//   perf  – the perforation, with the two notches that make it a ticket
//   stub  – the four things you do with money: add, send, withdraw, statement
//   strip – the barcode and a quiet "encrypted" line
// Purely presentational: the screen computes every figure and string and passes them in.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { BRAND } from '../../theme/theme';
import { CountUp } from '../earn/EarnKit';
import { barsFor } from '../earn/EarnerPass';

const MASK = '••••••';

function Rings() {
  // Three arcs radiating from the top-right corner - the same ripple the progress rings and the map pulse use.
  return (
    <Svg width={220} height={220} style={st.rings} pointerEvents="none">
      {[56, 92, 128].map((r, i) => (
        <Circle key={r} cx={196} cy={24} r={r} stroke="#FFFFFF" strokeOpacity={0.16 - i * 0.04} strokeWidth={1.5} fill="none" />
      ))}
    </Svg>
  );
}

function FlowChip({ icon, label, value, hidden, tone }) {
  return (
    <View style={st.chip} accessible accessibilityLabel={`${label} ${hidden ? '' : value}`}>
      <Ionicons name={icon} size={12} color={tone} />
      <Text style={st.chipLabel} numberOfLines={1}>{label}</Text>
      <Text style={st.chipValue} numberOfLines={1}>{hidden ? MASK : value}</Text>
    </View>
  );
}

function Action({ a, theme }) {
  const primary = !!a.primary;
  return (
    <TouchableOpacity
      style={st.action} onPress={a.onPress} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel={a.label}
    >
      <View
        style={[
          st.actionIcon,
          primary
            ? { backgroundColor: theme.accent, shadowColor: theme.accent, shadowOpacity: 0.4 }
            : { backgroundColor: theme.pill, borderColor: theme.border, borderWidth: 1 },
        ]}
      >
        <Ionicons name={a.icon} size={22} color={primary ? theme.accentFg : theme.foreground} />
      </View>
      <Text style={[st.actionLabel, { color: primary ? theme.foreground : theme.muted }]} numberOfLines={1}>{a.label}</Text>
    </TouchableOpacity>
  );
}

export default function WalletPass({
  theme, loading, balance, currency, formatMoney, hidden, onToggleHidden,
  code, flow, actions, labels,
}) {
  const bars = barsFor(code || 'RS-0000');
  return (
    <View style={[st.ticket, { backgroundColor: theme.backgroundAlt, borderColor: theme.border, shadowColor: BRAND.blue }]}>
      <LinearGradient colors={[BRAND.navy, '#0A2A5E', BRAND.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.head}>
        <Rings />

        <View style={st.headTop}>
          <View style={st.brandRow}>
            <Ionicons name="wallet" size={16} color="#BAE6FD" />
            <Text style={st.brand} numberOfLines={1}>{labels.brand}</Text>
          </View>
          <Text style={st.code}>{code}</Text>
        </View>

        <View style={st.balHead}>
          <Text style={st.balLabel}>{labels.balance}</Text>
          <TouchableOpacity
            onPress={onToggleHidden} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button" accessibilityLabel={hidden ? labels.show : labels.hide}
          >
            <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={18} color="#BAE6FD" />
          </TouchableOpacity>
          <View style={st.cur}><Text style={st.curTxt}>{currency}</Text></View>
        </View>

        {loading ? (
          <View style={st.skeleton} />
        ) : hidden ? (
          <Text style={st.balance} accessibilityLabel={labels.hidden}>{MASK}</Text>
        ) : (
          <CountUp value={Number(balance) || 0} format={(n) => formatMoney(n, { decimals: 2 })} style={st.balance} />
        )}

        <View style={st.chips}>
          <FlowChip icon="arrow-down" tone="#34D399" label={labels.in} value={formatMoney(flow.in)} hidden={hidden} />
          <FlowChip icon="arrow-up" tone="#FDE68A" label={labels.out} value={formatMoney(flow.out)} hidden={hidden} />
        </View>
      </LinearGradient>

      <View style={st.perf}>
        <View style={[st.notch, { left: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
        <View style={[st.perfLine, { borderColor: theme.border }]} />
        <View style={[st.notch, { right: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
      </View>

      <View style={st.stub}>
        {actions.map((a) => <Action key={a.key} a={a} theme={theme} />)}
      </View>

      <View style={st.strip}>
        <View style={st.bars} accessible={false} importantForAccessibility="no-hide-descendants">
          {bars.map((w, i) => (
            <View key={i} style={{ width: w, height: i % 5 === 0 ? 20 : 15, marginRight: 1.5, backgroundColor: theme.foreground, opacity: 0.28 }} />
          ))}
        </View>
        <View style={st.secure}>
          <Ionicons name="lock-closed" size={11} color={theme.hint} />
          <Text style={[st.secureTxt, { color: theme.hint }]} numberOfLines={1}>{labels.secure}</Text>
        </View>
      </View>

      <LinearGradient colors={[BRAND.blue, BRAND.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={st.edge} />
    </View>
  );
}

const st = StyleSheet.create({
  ticket: { borderRadius: 24, borderWidth: 1, overflow: 'hidden', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.22, shadowRadius: 24, elevation: 9 },
  head: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, overflow: 'hidden' },
  rings: { position: 'absolute', top: 0, right: 0 },
  headTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  brand: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 1.8, flexShrink: 1 },
  code: { color: '#BAE6FD', fontSize: 14, fontWeight: '800', letterSpacing: 2 },
  balHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  balLabel: { color: '#BAE6FD', fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  balance: { color: '#FFFFFF', fontSize: 38, fontWeight: '900', letterSpacing: -1, marginTop: 4 },
  skeleton: { height: 38, width: '58%', borderRadius: 10, marginTop: 6, marginBottom: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  chipLabel: { color: '#BAE6FD', fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  chipValue: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  cur: { marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(1,21,43,0.45)' },
  curTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', letterSpacing: 1.6 },

  perf: { height: 24, justifyContent: 'center' },
  perfLine: { marginHorizontal: 18, borderTopWidth: 1.5, borderStyle: 'dashed' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },

  stub: { flexDirection: 'row', paddingHorizontal: 10, paddingTop: 6, paddingBottom: 14 },
  action: { flex: 1, alignItems: 'center', gap: 7 },
  actionIcon: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center', shadowOffset: { width: 0, height: 6 }, shadowRadius: 12, shadowOpacity: 0, elevation: 0 },
  actionLabel: { fontSize: 11.5, fontWeight: '700' },

  strip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingBottom: 14 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', maxWidth: 150, overflow: 'hidden' },
  secure: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  secureTxt: { fontSize: 10.5, fontWeight: '600', flexShrink: 1 },
  edge: { height: 4 },
});
