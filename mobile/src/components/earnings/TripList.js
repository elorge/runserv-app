// mobile/src/components/earnings/TripList.js
//
// Trips grouped by day. Each row shows the route and, on the right, what the earner KEPT, with the fare and platform fee
// underneath so the split is visible trip by trip. Trips done on a fleet vehicle are tagged and show no take-home.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const short = (a) => String(a || '').split(',')[0].trim();

function Row({ t, theme, role, formatMoney, locale, labels, last }) {
  const time = t.at ? new Date(t.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '';
  const route = [short(t.from), short(t.to)].filter(Boolean).join(' → ') || labels.trip;
  const sub = [t.note, time].filter(Boolean).join(' • ');
  return (
    <View style={[st.row, !last && { borderBottomWidth: 1, borderBottomColor: theme.border }]}>
      <View style={[st.icon, { backgroundColor: role.accent + '22' }]}>
        <Ionicons name={role.tripIcon} size={17} color={role.accent} />
      </View>
      <View style={st.mid}>
        <Text style={[st.route, { color: theme.foreground }]} numberOfLines={1}>{route}</Text>
        <Text style={[st.sub, { color: theme.hint }]} numberOfLines={1}>{sub}</Text>
      </View>
      <View style={st.right}>
        {t.fleet ? (
          <View style={[st.tag, { backgroundColor: theme.pill, borderColor: theme.border }]}>
            <Text style={[st.tagTxt, { color: theme.muted }]} numberOfLines={1}>{labels.fleet}</Text>
          </View>
        ) : (
          <Text style={[st.net, { color: role.accent }]} numberOfLines={1}>+{formatMoney(t.net)}</Text>
        )}
        <Text style={[st.split, { color: theme.hint }]} numberOfLines={1}>
          {t.fleet ? formatMoney(t.gross) : labels.split(formatMoney(t.gross), formatMoney(t.fee))}
        </Text>
      </View>
    </View>
  );
}

export default function TripList({ sections, theme, role, formatMoney, locale, labels }) {
  if (!sections.length) {
    return (
      <View style={[st.empty, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
        <Ionicons name={role.tripIcon} size={30} color={theme.hint} />
        <Text style={[st.emptyTxt, { color: theme.hint }]}>{labels.empty}</Text>
      </View>
    );
  }
  return (
    <View>
      {sections.map((s) => {
        const title = s.kind === 'today' ? labels.today : s.kind === 'yesterday' ? labels.yesterday
          : s.date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
        return (
          <View key={s.key} style={st.section}>
            <View style={st.dayHead}>
              <Text style={[st.dayTitle, { color: theme.hint }]}>{title}</Text>
              <Text style={[st.dayNet, { color: theme.muted }]}>{formatMoney(s.net)}</Text>
            </View>
            <View style={[st.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              {s.items.map((t, i) => (
                <Row key={t.id} t={t} theme={theme} role={role} formatMoney={formatMoney} locale={locale} labels={labels} last={i === s.items.length - 1} />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  section: { marginBottom: 14 },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, marginBottom: 8 },
  dayTitle: { fontSize: 10, fontWeight: '800', letterSpacing: 2 },
  dayNet: { fontSize: 12, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  mid: { flex: 1, minWidth: 0 },
  route: { fontSize: 13, fontWeight: '700', marginBottom: 3 },
  sub: { fontSize: 11 },
  right: { alignItems: 'flex-end', flexShrink: 0, maxWidth: '42%' },
  net: { fontSize: 14, fontWeight: '900', marginBottom: 3 },
  split: { fontSize: 10.5 },
  tag: { borderWidth: 1, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2, marginBottom: 3 },
  tagTxt: { fontSize: 10, fontWeight: '800' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 32, borderWidth: 1, borderRadius: 18 },
  emptyTxt: { fontSize: 13 },
});
