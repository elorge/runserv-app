// mobile/src/components/earnings/EarningsPass.js
//
// The Earnings Pass: the earner's take-home drawn as the same boarding-pass ticket as the Wallet Pass and the Driver / Courier
// passes, in the role's own colour.
//   head   – role gradient + faint rings, pass code, Today/Week/Month/All switch, take-home (rolls up), change vs the previous period
//   perf   – perforation with notches
//   stub   – Fare / Platform fee / You keep, and a split bar showing where each fare goes
//   strip  – barcode + a quiet "protected" line
// Purely presentational: the screen computes every figure and string.
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { CountUp } from '../earn/EarnKit';
import { barsFor } from '../earn/EarnerPass';

const MASK = '••••••';

function Rings() {
  return (
    <Svg width={220} height={220} style={st.rings} pointerEvents="none">
      {[56, 92, 128].map((r, i) => (
        <Circle key={r} cx={196} cy={24} r={r} stroke="#FFFFFF" strokeOpacity={0.16 - i * 0.04} strokeWidth={1.5} fill="none" />
      ))}
    </Svg>
  );
}

function Stat({ label, value, color, theme, hidden, strong }) {
  return (
    <View style={st.stat} accessible accessibilityLabel={`${label} ${hidden ? '' : value}`}>
      <Text style={[st.statLabel, { color: theme.hint }]} numberOfLines={1}>{label}</Text>
      <Text style={[st.statValue, { color, fontSize: strong ? 16 : 14 }]} numberOfLines={1} adjustsFontSizeToFit>
        {hidden ? MASK : value}
      </Text>
    </View>
  );
}

export default function EarningsPass({
  theme, role, period, periods, onPeriod, loading, net, formatMoney, hidden, onToggleHidden,
  change, code, trips, avg, split, labels,
}) {
  const bars = barsFor(code || 'RS-0000');
  const up = change?.dir === 'up'; const down = change?.dir === 'down';
  const chipTone = up ? '#34D399' : down ? '#FCA5A5' : '#BAE6FD';
  const chipIcon = up ? 'trending-up' : down ? 'trending-down' : 'remove';
  const chipText = !change ? null
    : change.dir === 'new' ? labels.deltaNew
    : `${change.pct > 0 ? '+' : ''}${change.pct}% ${labels.vs}`;

  return (
    <View style={[st.ticket, { backgroundColor: theme.backgroundAlt, borderColor: theme.border, shadowColor: role.accent }]}>
      <LinearGradient colors={role.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.head}>
        <Rings />
        <View style={st.headTop}>
          <View style={st.brandRow}>
            <Ionicons name={role.icon} size={16} color="#FFFFFF" />
            <Text style={st.brand} numberOfLines={1}>{labels.eyebrow}</Text>
          </View>
          <Text style={st.code}>{code}</Text>
        </View>

        <View style={st.periods} accessibilityRole="tablist">
          {periods.map((p) => {
            const on = p.key === period;
            return (
              <TouchableOpacity
                key={p.key} onPress={() => onPeriod(p.key)} activeOpacity={0.8}
                style={[st.period, on && st.periodOn]}
                accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={p.label}
              >
                <Text style={[st.periodTxt, on && { color: '#0B1220' }]} numberOfLines={1}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={st.balHead}>
          <Text style={st.balLabel}>{labels.take}</Text>
          <TouchableOpacity
            onPress={onToggleHidden} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button" accessibilityLabel={hidden ? labels.show : labels.hide}
          >
            <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={18} color="#FFFFFF" style={{ opacity: 0.85 }} />
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={st.skeleton} />
        ) : hidden ? (
          <Text style={st.balance} accessibilityLabel={labels.hidden}>{MASK}</Text>
        ) : (
          <CountUp value={Number(net) || 0} format={(n) => formatMoney(n, { decimals: 2 })} style={st.balance} />
        )}

        <View style={st.chips}>
          {chipText && !loading ? (
            <View style={st.chip}>
              <Ionicons name={chipIcon} size={12} color={chipTone} />
              <Text style={[st.chipValue, { color: chipTone }]} numberOfLines={1}>{chipText}</Text>
            </View>
          ) : null}
          <View style={st.chip}>
            <Ionicons name="navigate" size={11} color="#FFFFFF" />
            <Text style={st.chipLabel}>{labels.trips}</Text>
            <Text style={st.chipValue}>{loading ? '–' : trips}</Text>
          </View>
          <View style={st.chip}>
            <Ionicons name="analytics" size={11} color="#FFFFFF" />
            <Text style={st.chipLabel}>{labels.avg}</Text>
            <Text style={st.chipValue} numberOfLines={1}>{loading || hidden ? (loading ? '–' : MASK) : formatMoney(avg)}</Text>
          </View>
        </View>
      </LinearGradient>

      <View style={st.perf}>
        <View style={[st.notch, { left: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
        <View style={[st.perfLine, { borderColor: theme.border }]} />
        <View style={[st.notch, { right: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
      </View>

      <View style={st.stub}>
        <View style={st.stats}>
          <Stat label={labels.fare} value={formatMoney(split.gross)} color={theme.foreground} theme={theme} hidden={hidden} />
          <View style={[st.sep, { backgroundColor: theme.border }]} />
          <Stat label={labels.fee} value={`-${formatMoney(split.fee)}`} color="#F87171" theme={theme} hidden={hidden} />
          <View style={[st.sep, { backgroundColor: theme.border }]} />
          <Stat label={labels.keep} value={formatMoney(split.net)} color={role.accent} theme={theme} hidden={hidden} strong />
        </View>
        <View style={[st.bar, { backgroundColor: theme.pill, borderColor: theme.border }]} accessible accessibilityLabel={labels.splitTitle}>
          <View style={{ flex: Math.max(split.netShare, 0.0001), backgroundColor: role.accent }} />
          <View style={{ flex: Math.max(split.feeShare, 0.0001), backgroundColor: '#F87171' }} />
        </View>
        <Text style={[st.barNote, { color: theme.hint }]}>{labels.splitTitle}</Text>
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

      <LinearGradient colors={[role.grad[1], role.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={st.edge} />
    </View>
  );
}

const st = StyleSheet.create({
  ticket: { borderRadius: 24, borderWidth: 1, overflow: 'hidden', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 9 },
  head: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, overflow: 'hidden' },
  rings: { position: 'absolute', top: 0, right: 0 },
  headTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  brand: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 1.8, flexShrink: 1 },
  code: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '800', letterSpacing: 2 },
  periods: { flexDirection: 'row', gap: 6, marginTop: 16, padding: 4, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.25)' },
  period: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10 },
  periodOn: { backgroundColor: '#FFFFFF' },
  periodTxt: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '800' },
  balHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  balLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  balance: { color: '#FFFFFF', fontSize: 38, fontWeight: '900', letterSpacing: -1, marginTop: 4 },
  skeleton: { height: 38, width: '58%', borderRadius: 10, marginTop: 6, marginBottom: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  chipLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  chipValue: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },

  perf: { height: 24, justifyContent: 'center' },
  perfLine: { marginHorizontal: 18, borderTopWidth: 1.5, borderStyle: 'dashed' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },

  stub: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 14 },
  stats: { flexDirection: 'row', alignItems: 'center' },
  stat: { flex: 1, alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  statLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  statValue: { fontWeight: '900' },
  sep: { width: 1, height: 30 },
  bar: { flexDirection: 'row', height: 10, borderRadius: 6, borderWidth: 1, overflow: 'hidden', marginTop: 14 },
  barNote: { fontSize: 10.5, fontWeight: '600', marginTop: 6, textAlign: 'center' },

  strip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingBottom: 14 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', maxWidth: 150, overflow: 'hidden' },
  secure: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  secureTxt: { fontSize: 10.5, fontWeight: '600', flexShrink: 1 },
  edge: { height: 4 },
});
