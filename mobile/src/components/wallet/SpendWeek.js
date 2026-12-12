// mobile/src/components/wallet/SpendWeek.js
//
// "Last 7 days": seven columns, one per day ending today. Each fills to what left the wallet that day, scaled to the
// busiest day, so the week reads at a glance. Tap a day to read its figure; today is always the bright one.
// Same pill tracks and spring fills as the Earnings Simulator's WeekStrip, so the two feel like one family.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing, TouchableOpacity, StyleSheet } from 'react-native';
import { useReduceMotion } from '../earn/EarnKit';

const MASK = '••••';
const hex = (c, a) => c + a;

function Bar({ ratio, active, today, color, theme, height, reduce }) {
  const h = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const to = ratio * height;
    const anim = reduce
      ? Animated.timing(h, { toValue: to, duration: 0, useNativeDriver: false })
      : Animated.spring(h, { toValue: to, tension: 90, friction: 12, useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [ratio, height, reduce, h]);
  return (
    <View style={[st.track, { height, backgroundColor: theme.pill, borderColor: active ? hex(color, '99') : theme.border }]}>
      {ratio > 0
        ? <Animated.View style={[st.fill, { height: h, backgroundColor: today || active ? color : hex(color, '66') }]} />
        : <View style={[st.stub, { backgroundColor: theme.border }]} />}
    </View>
  );
}

/**
 * days: [{ date, spent, isToday }] oldest first (from walletInsights.weekSpend)
 * labels: { title, spentOn(day, amount), total(amount), empty, dayName(date) -> string }
 */
export default function SpendWeek({ week, theme, color, formatMoney, hidden, labels, height = 92, best = -1 }) {
  const reduce = useReduceMotion();
  const [picked, setPicked] = useState(null);
  const day = picked != null ? week.days[picked] : null;
  const money = (n) => (hidden ? MASK : formatMoney(n));

  return (
    <View style={[st.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
      <View style={st.head}>
        <Text style={[st.kicker, { color: theme.hint }]}>{labels.title}</Text>
        <Text style={[st.total, { color: theme.foreground }]} numberOfLines={1}>
          {day ? labels.spentOn(labels.dayName(day.date), money(day.spent)) : labels.total(money(week.total))}
        </Text>
      </View>

      <View style={st.row}>
        {week.days.map((d, i) => {
          const ratio = week.peak > 0 ? Math.max(d.spent > 0 ? 0.08 : 0, Math.min(1, d.spent / week.peak)) : 0;
          const active = picked === i;
          return (
            <TouchableOpacity
              key={i} style={st.col} activeOpacity={0.8}
              onPress={() => setPicked((p) => (p === i ? null : i))}
              accessibilityRole="button" accessibilityState={{ selected: active }}
              accessibilityLabel={labels.spentOn(labels.dayName(d.date), hidden ? '' : formatMoney(d.spent))}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
            >
              <Bar ratio={ratio} active={active} today={d.isToday || i === best} color={color} theme={theme} height={height} reduce={reduce} />
              <Text style={[st.letter, { color: d.isToday || active || i === best ? color : theme.hint, fontWeight: d.isToday || active || i === best ? '900' : '600' }]}>
                {labels.dayLetter(d.date)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {week.total === 0 ? <Text style={[st.note, { color: theme.muted }]}>{labels.empty}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 16 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 14 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  total: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
  row: { flexDirection: 'row', gap: 7 },
  col: { flex: 1, alignItems: 'center' },
  track: { width: '100%', borderRadius: 12, borderWidth: 1, justifyContent: 'flex-end', overflow: 'hidden' },
  fill: { width: '100%', borderBottomLeftRadius: 11, borderBottomRightRadius: 11, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  stub: { width: '100%', height: 3 },
  letter: { marginTop: 7, fontSize: 12 },
  note: { fontSize: 12, marginTop: 12, textAlign: 'center' },
});
