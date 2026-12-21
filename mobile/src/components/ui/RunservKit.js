// mobile/src/components/ui/RunservKit.js
// One look for the shared screens (profile and the screens opened from it): a branded hero, a floating stat card, grouped rows with
// coloured icon tiles, and the "Trend income" bar chart. Each account type gets the same layout in its own colour:
//   customer = Runserv blue, driver = green, delivery partner = keke gold.
import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';

export const ROLE_LOOK = {
  CUSTOMER:         { accent: '#0092F5', grad: ['#01152B', '#0A3B7A', '#0092F5'], art: require('../../../assets/vehicles/car_blue.png'),   artLabel: 'car' },
  DRIVER:           { accent: '#10B981', grad: ['#01152B', '#064E3B', '#10B981'], art: require('../../../assets/vehicles/car_black.png'),  artLabel: 'car' },
  DELIVERY_PARTNER: { accent: '#FFC21A', grad: ['#1A1200', '#7A4B00', '#F59E0B'], art: require('../../../assets/vehicles/motorcycle.png'), artLabel: 'bike' },
};
export const lookFor = (role) => ROLE_LOOK[role] || ROLE_LOOK.CUSTOMER;
const LOGO = require('../../../assets/runserv_light.png');

/** Soft lift for list cards so they match the Profile cards. */
export const cardShadow = { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 };

// ── Hero ─────────────────────────────────────────────────────────────────────
export function HeroHeader({ role, user, topInset = 0, title, roleLabel, roleIcon, verified, verifiedLabel, idLabel, onBack, onEdit, children }) {
  const look = lookFor(role);
  const initials = `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`;
  return (
    <LinearGradient colors={look.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[k.hero, { paddingTop: topInset + 10 }]}>
      <Image source={look.art} style={k.art} resizeMode="contain" />
      <View style={k.topRow}>
        {onBack ? (
          <TouchableOpacity onPress={onBack} style={k.roundBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={k.spacer} />}
        <Image source={LOGO} style={k.logo} resizeMode="contain" />
        {onEdit ? (
          <TouchableOpacity onPress={onEdit} style={k.roundBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Edit profile">
            <Ionicons name="create-outline" size={19} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={k.spacer} />}
      </View>
      {title ? <Text style={k.title}>{title}</Text> : null}
      <View style={k.idRow}>
        <View style={k.avatarWrap}>
          {user?.profileImage
            ? <Image source={{ uri: user.profileImage }} style={k.avatar} resizeMode="cover" />
            : <View style={[k.avatar, k.avatarFallback]}><Text style={k.initials}>{initials}</Text></View>}
          <View style={[k.tick, { backgroundColor: verified ? '#22C55E' : '#94A3B8' }]}>
            <Ionicons name={verified ? 'checkmark' : 'time'} size={12} color="#FFFFFF" />
          </View>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={k.name} numberOfLines={1}>{user?.firstName} {user?.lastName}</Text>
          <View style={[k.pill, { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
            {roleIcon ? <Ionicons name={roleIcon} size={12} color="#FFFFFF" /> : null}
            <Text style={k.pillTxt} numberOfLines={1}>{roleLabel}</Text>
          </View>
          {verifiedLabel ? <Text style={k.sub} numberOfLines={1}>{verifiedLabel}</Text> : null}
          {idLabel ? <Text style={k.sub} numberOfLines={1}>{idLabel}</Text> : null}
        </View>
      </View>
      {children}
    </LinearGradient>
  );
}

// ── Shared header for the screens opened from Profile (Edit profile, Support, Notifications ...) ──────────────────────────────────
/** Put <HeaderBackdrop role=... /> as the FIRST child of a screen's existing header View and give that View `headerBox(role)`. */
export const headerBox = (role) => ({ backgroundColor: lookFor(role).grad[0], overflow: 'hidden', borderBottomLeftRadius: 24, borderBottomRightRadius: 24, borderBottomWidth: 0 });
export function HeaderBackdrop({ role }) {
  const { user } = useAuth();
  return <LinearGradient pointerEvents="none" colors={lookFor(role || user?.role).grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />;
}
/** Back and action buttons that sit on the gradient. */
export const onHeader = { btn: { backgroundColor: 'rgba(255,255,255,0.18)', borderColor: 'rgba(255,255,255,0.28)' }, text: '#FFFFFF', sub: 'rgba(255,255,255,0.8)' };

/** A header card for screens that scroll their own title: gradient band with a back button and the title. */
export function InlineHeader({ title, onBack, role }) {
  return (
    <View style={{ borderRadius: 20, overflow: 'hidden', marginBottom: 14 }}>
      <HeaderBackdrop role={role} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        <TouchableOpacity onPress={onBack} style={[k.roundBtn]} accessibilityRole="button" accessibilityLabel="Back" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800', flex: 1 }} numberOfLines={1}>{title}</Text>
      </View>
    </View>
  );
}

// ── Floating stat card ───────────────────────────────────────────────────────
export function StatCard({ items, theme, accent }) {
  return (
    <View style={[k.stats, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
      {items.map((it, i) => {
        const Body = it.onPress ? TouchableOpacity : View;
        return (
          <React.Fragment key={it.label}>
            {i > 0 && <View style={[k.statDiv, { backgroundColor: theme.border }]} />}
            <Body style={k.statItem} {...(it.onPress ? { onPress: it.onPress, activeOpacity: 0.75, accessibilityRole: 'button' } : {})}>
              <Ionicons name={it.icon} size={18} color={it.color || accent} />
              <Text style={[k.statVal, { color: theme.foreground }]} numberOfLines={1} adjustsFontSizeToFit>{it.value}</Text>
              <Text style={[k.statLbl, { color: theme.hint }]} numberOfLines={1}>{it.label}</Text>
            </Body>
          </React.Fragment>
        );
      })}
    </View>
  );
}

// ── Group + Row ──────────────────────────────────────────────────────────────
export function Group({ title, children, theme }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {title ? <Text style={[k.groupTitle, { color: theme.hint }]}>{title}</Text> : null}
      <View style={[k.group, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>{children}</View>
    </View>
  );
}

/** Icon-name to tile colour, so every row has its own colour like the reference design. */
const TINTS = {
  'create-outline': '#0092F5', 'wallet-outline': '#F59E0B', 'cash-outline': '#F59E0B', 'notifications-outline': '#EF4444',
  'lock-closed-outline': '#6366F1', 'trash-outline': '#E05555', 'help-circle-outline': '#0EA5E9', 'star-outline': '#FFC21A',
  'car-sport-outline': '#10B981', 'business-outline': '#8B5CF6', 'document-text-outline': '#64748B', 'globe-outline': '#06B6D4',
  'moon-outline': '#6366F1', 'finger-print-outline': '#14B8A6', 'shield-checkmark-outline': '#22C55E',
};
export const tintFor = (icon, fallback) => TINTS[icon] || fallback;

export function Row({ icon, label, sub, value, onPress, danger, last, theme, tint, right }) {
  const color = danger ? '#E05555' : tintFor(icon, tint || '#0092F5');
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} disabled={!onPress}
      style={[k.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }]} accessibilityRole="button">
      <View style={[k.tile, { backgroundColor: color + '1F' }]}><Ionicons name={icon} size={18} color={color} /></View>
      <View style={{ flex: 1 }}>
        <Text style={[k.rowLabel, { color: danger ? '#E05555' : theme.foreground }]}>{label}</Text>
        {sub ? <Text style={[k.rowSub, { color: theme.hint }]} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {value ? <Text style={[k.rowValue, { color: theme.hint }]}>{value}</Text> : null}
      {right || (onPress ? <Ionicons name="chevron-forward" size={16} color={theme.hint} /> : null)}
    </TouchableOpacity>
  );
}

// ── Trend income (bar chart) ─────────────────────────────────────────────────
/** Pure: a tidy top value for the y-axis (1, 2, 2.5, 5 or 10 times a power of ten) and four tick values from 0 to it. */
export const niceAxis = (peak) => {
  if (!(peak > 0)) return { max: 1, ticks: [0, 1] };
  const pow = 10 ** Math.floor(Math.log10(peak));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((v) => v * 4 >= peak) || 10 * pow;
  const max = step * 4;
  return { max, ticks: [0, 1, 2, 3, 4].map((i) => (max / 4) * i) };
};
export const compactMoney = (n) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${Math.round((n / 1e6) * 10) / 10}M`;
  if (a >= 1e3) return `${Math.round((n / 1e3) * 10) / 10}k`;
  return String(Math.round(n));
};

/** days: [{ date: Date, spent: number, isToday: bool }] oldest first (utils/earningsInsights.dailySeries().days). */
export function TrendIncome({ days, total, accent, theme, title, subtitle, dayLetter, formatMoney, onPress, empty, symbol = '' }) {
  const peak = Math.max(0, ...days.map((d) => d.spent));
  const { max, ticks } = niceAxis(peak);
  const H = 120;
  const best = peak > 0 ? days.findIndex((d) => d.spent === peak) : -1;
  const Body = onPress ? TouchableOpacity : View;
  return (
    <Body style={[k.trend, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]} {...(onPress ? { onPress, activeOpacity: 0.85, accessibilityRole: 'button' } : {})}>
      <View style={k.trendHead}>
        <View style={{ flex: 1 }}>
          <Text style={[k.trendTitle, { color: theme.foreground }]}>{title}</Text>
          {subtitle ? <Text style={[k.rowSub, { color: theme.hint }]}>{subtitle}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[k.trendTotal, { color: accent }]}>{formatMoney(total)}</Text>
          {onPress ? <Ionicons name="stats-chart" size={16} color={theme.hint} /> : null}
        </View>
      </View>
      {peak === 0 ? (
        <Text style={[k.rowSub, { color: theme.hint, textAlign: 'center', paddingVertical: 28 }]}>{empty}</Text>
      ) : (
        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={{ height: H, justifyContent: 'space-between', alignItems: 'flex-end', paddingRight: 6 }}>
            {[...ticks].reverse().map((v) => <Text key={v} style={[k.axis, { color: theme.hint }]}>{symbol}{compactMoney(v)}</Text>)}
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
              {ticks.slice(1).map((v) => <View key={v} pointerEvents="none" style={[k.grid, { bottom: (v / max) * H, backgroundColor: theme.border }]} />)}
              {days.map((d, i) => (
                <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: H }}>
                  <View style={{ width: '58%', height: Math.max(d.spent > 0 ? 4 : 0, (d.spent / max) * H), borderRadius: 6, backgroundColor: accent, opacity: i === best || d.isToday ? 1 : 0.55 }} />
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', marginTop: 6 }}>
              {days.map((d, i) => <Text key={i} style={[k.axis, { flex: 1, textAlign: 'center', color: d.isToday ? theme.foreground : theme.hint, fontWeight: d.isToday ? '800' : '500' }]}>{dayLetter(d.date)}</Text>)}
            </View>
          </View>
        </View>
      )}
    </Body>
  );
}

const k = StyleSheet.create({
  hero: { paddingHorizontal: 16, paddingBottom: 48, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden' },
  art: { position: 'absolute', right: -24, bottom: 6, width: 190, height: 110, opacity: 0.32 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  spacer: { width: 38, height: 38 },
  logo: { width: 96, height: 34 },
  title: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', letterSpacing: 2, textAlign: 'center', marginTop: 2, opacity: 0.8 },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 14 },
  avatarWrap: { width: 84, height: 84 },
  avatar: { width: 84, height: 84, borderRadius: 42, borderWidth: 3, borderColor: '#FFFFFF' },
  avatarFallback: { backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#FFFFFF', fontSize: 28, fontWeight: '800' },
  tick: { position: 'absolute', right: 0, bottom: 2, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  name: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, marginTop: 6 },
  pillTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  sub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 4 },
  stats: { flexDirection: 'row', marginHorizontal: 16, marginTop: -30, borderRadius: 20, borderWidth: 1, paddingVertical: 14, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  statItem: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 4 },
  statDiv: { width: StyleSheet.hairlineWidth, marginVertical: 4 },
  statVal: { fontSize: 17, fontWeight: '900' },
  statLbl: { fontSize: 11, fontWeight: '600' },
  groupTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 1, marginBottom: 8, marginLeft: 4, textTransform: 'uppercase' },
  group: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  tile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 15, fontWeight: '700' },
  rowSub: { fontSize: 12, marginTop: 1 },
  rowValue: { fontSize: 13, fontWeight: '600' },
  trend: { borderRadius: 20, borderWidth: 1, padding: 16, marginHorizontal: 0, marginBottom: 14 },
  trendHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  trendTitle: { fontSize: 17, fontWeight: '900' },
  trendTotal: { fontSize: 18, fontWeight: '900' },
  axis: { fontSize: 10 },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
});
