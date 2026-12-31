// mobile/src/components/home/EarnerHome.js
// The small building blocks of the driver and courier Home screen (one layout, two roles). Each is a plain presentational
// component: it gets values and callbacks, and holds no business logic of its own.
//   HomeHeader · OnlineSwitch · EarningsHero · CompactMap · RequestCard · ModeTab · StatsRow · WalletRow · QuickLinks
import MailButton from '../MailButton';
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, TouchableOpacity, StyleSheet, Animated, ActivityIndicator, Easing,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import MapView from '../SmartMapView';
import LanguageToggle from '../LanguageToggle';
import * as Location from '../../shims/Location';
import { regionAround } from '../../utils/countryGeo';

export const NAVY_A = '#0A2A6B';
export const NAVY_B = '#0F3F95';
export const GREEN  = '#12A36B';
export const RED    = '#E5484D';
const LOGO_DARK  = require('../../../assets/runserv_dark.png');    // dark "S" for light backgrounds
const LOGO_LIGHT = require('../../../assets/runserv_light.png');   // white "S" for dark backgrounds
const CAR_PHOTO  = require('../../../assets/vehicles/car_blue_sm.png');

const cardStyle = (theme) => ({ backgroundColor: theme.backgroundAlt, borderColor: theme.border });

// ── Header: brand row + greeting row ─────────────────────────────────────────
export function OnlineSwitch({ isOnline, toggling, onToggle, theme, darkMode, t }) {
  const label = isOnline ? t('earnerHome.online') : t('earnerHome.offline');
  return (
    <TouchableOpacity
      onPress={onToggle} disabled={toggling} activeOpacity={0.85}
      accessibilityRole="switch" accessibilityState={{ checked: isOnline, busy: toggling }} accessibilityLabel={label}
      style={[s.switch, { backgroundColor: isOnline ? GREEN : (darkMode ? '#2C2C2E' : '#DADDE3'), flexDirection: isOnline ? 'row' : 'row-reverse' }]}
    >
      <View style={s.switchLabelWrap}>
        <View style={[s.switchDot, { backgroundColor: isOnline ? 'rgba(255,255,255,0.85)' : theme.hint }]} />
        <Text style={[s.switchTxt, { color: isOnline ? '#fff' : theme.hint }]} numberOfLines={1}>{label.toUpperCase()}</Text>
      </View>
      <View style={s.knob}>{toggling ? <ActivityIndicator size="small" color={GREEN} /> : null}</View>
    </TouchableOpacity>
  );
}

export function HomeHeader({
  theme, darkMode, t, user, greeting, badge, isApproved, isOnline, toggling, onToggle, onBell, onProfile,
}) {
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase();
  return (
    <View>
      <View style={s.brandRow}>
        <View style={s.brand}>
          <Image source={darkMode ? LOGO_LIGHT : LOGO_DARK} style={s.logo} resizeMode="contain" accessible={false} />
          <Text style={[s.brandTxt, { color: theme.foreground }]} accessibilityRole="header">RUNSERV</Text>
        </View>
        <View style={s.brandRight}>
          <LanguageToggle theme={theme} darkMode={darkMode} size={40} variant="icon" />
          <MailButton theme={theme} />
          <TouchableOpacity
            onPress={onBell} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('earnerHome.notifications')}
            style={[s.iconBtn, cardStyle(theme)]}
          >
            <Ionicons name="notifications-outline" size={20} color={theme.foreground} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={s.greetRow}>
        <TouchableOpacity onPress={onProfile} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('earnerHome.profile')}>
          <View style={[s.avatarRing, { borderColor: NAVY_B }]}>
            {user?.profileImage
              ? <Image source={{ uri: user.profileImage }} style={s.avatar} />
              : <View style={[s.avatar, s.avatarFallback, { backgroundColor: theme.backgroundAlt }]}><Text style={[s.initials, { color: theme.accent }]}>{initials}</Text></View>}
          </View>
          {isApproved ? <View style={s.tick}><Ionicons name="checkmark" size={12} color="#fff" /></View> : null}
        </TouchableOpacity>
        <View style={s.greetText}>
          <Text style={[s.greet, { color: theme.hint }]} numberOfLines={1}>{greeting}</Text>
          <Text style={[s.name, { color: theme.foreground }]} numberOfLines={1}>{user?.firstName || ''}</Text>
          <View style={{ marginTop: 4 }}>{badge}</View>
        </View>
        <OnlineSwitch isOnline={isOnline} toggling={toggling} onToggle={onToggle} theme={theme} darkMode={darkMode} t={t} />
      </View>
    </View>
  );
}

// ── Navy summary strip ───────────────────────────────────────────────────────
function Stat({ icon, label, value, note, last }) {
  return (
    <View style={[s.heroCol, !last && s.heroDivider]}>
      <View style={s.heroLabelRow}>
        <Ionicons name={icon} size={16} color="rgba(255,255,255,0.85)" />
        <Text style={s.heroLabel} numberOfLines={2}>{label}</Text>
      </View>
      <Text style={s.heroValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{value}</Text>
      {note ? <Text style={s.heroNote} numberOfLines={2}>{note}</Text> : null}
    </View>
  );
}

export function EarningsHero({ t, earningsLabel, earningsValue, earningsNote, tripsLabel, tripsValue, onlineLabel, onlineValue, onViewEarnings }) {
  return (
    <LinearGradient colors={[NAVY_A, NAVY_B]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.heroRow}>
        <Stat icon="wallet-outline" label={earningsLabel} value={earningsValue} note={earningsNote} />
        <Stat icon="car-outline" label={tripsLabel} value={tripsValue} />
        <Stat icon="time-outline" label={onlineLabel} value={onlineValue} last />
      </View>
      <TouchableOpacity onPress={onViewEarnings} activeOpacity={0.85} accessibilityRole="button" style={s.heroBtn}>
        <Text style={s.heroBtnTxt}>{t('earnerHome.viewEarnings')}</Text>
        <Ionicons name="chevron-forward" size={16} color="#fff" />
      </TouchableOpacity>
    </LinearGradient>
  );
}

// ── Compact map strip (tap to expand), hidden while offline ──────────────────
const MAP_SMALL = 112;
const MAP_BIG = 300;

export function CompactMap({ visible, center, theme, t }) {
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const h = useRef(new Animated.Value(MAP_SMALL)).current;
  const mapRef = useRef(null);

  useEffect(() => {
    Animated.timing(h, { toValue: expanded ? MAP_BIG : MAP_SMALL, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [expanded, h]);

  // Fly to the real position, but only if permission was already granted: Home never prompts for it (going online does).
  const recenter = React.useCallback(async () => {
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const pos = (await Location.getLastKnownPositionAsync?.()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      if (!pos?.coords) return;
      mapRef.current?.animateToRegion({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, latitudeDelta: 0.03, longitudeDelta: 0.03 }, 600);
    } catch { /* keep the country-centred view */ }
  }, []);
  useEffect(() => { if (visible && ready) recenter(); }, [visible, ready, recenter]);

  if (!visible) return null;
  return (
    <Animated.View style={[s.mapBox, { height: h, borderColor: theme.border, backgroundColor: theme.backgroundAlt }]}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
        <MapView
          ref={mapRef} onMapReady={() => setReady(true)} style={StyleSheet.absoluteFill}
          initialRegion={regionAround(center, 0.03)} showsUserLocation showsMyLocationButton={false} scrollEnabled={false} zoomEnabled={false}
        />
      </View>
      <TouchableOpacity
        activeOpacity={1} onPress={() => setExpanded((v) => !v)} style={StyleSheet.absoluteFill}
        accessibilityRole="button" accessibilityLabel={expanded ? t('earnerHome.collapseMap') : t('earnerHome.expandMap')}
      />
      <TouchableOpacity
        onPress={recenter} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('earnerHome.recenter')}
        style={[s.mapBtn, { left: 10, top: 10, backgroundColor: theme.background, borderColor: theme.border }]}
      >
        <Ionicons name="locate" size={18} color={theme.foreground} />
      </TouchableOpacity>
      <View pointerEvents="none" style={[s.mapChevron, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={theme.foreground} />
      </View>
    </Animated.View>
  );
}

// ── Incoming request card ────────────────────────────────────────────────────
export function RequestCard({ t, theme, request, count, offline, busy, formatMoney, onAccept, onDecline, onSeeAll }) {
  const delivery = request?.kind === 'delivery';
  return (
    <View style={[s.card, cardStyle(theme)]}>
      <View style={s.cardHead}>
        <View style={s.cardTitleRow}>
          <Ionicons name="flash" size={18} color={NAVY_B} />
          <Text style={[s.cardTitle, { color: theme.foreground }]}>{t('earnerHome.incomingRequests')}</Text>
        </View>
        {count > 0 ? (
          <TouchableOpacity onPress={onSeeAll} activeOpacity={0.8} style={s.seeAll} accessibilityRole="button">
            <Text style={[s.seeAllTxt, { color: GREEN }]}>{t('earnerHome.seeAll')}{count > 1 ? ` (${count})` : ''}</Text>
            <Ionicons name="chevron-forward" size={14} color={GREEN} />
          </TouchableOpacity>
        ) : null}
      </View>

      {!request ? (
        <Text style={[s.emptyTxt, { color: theme.hint }]}>{offline ? t('earnerHome.goOnlineForRequests') : t('earnerHome.noRequests')}</Text>
      ) : (
        <>
          <View style={s.reqBody}>
            <View style={[s.thumb, { backgroundColor: theme.background }]}>
              {delivery ? <Ionicons name="cube-outline" size={34} color="#D97706" /> : <Image source={CAR_PHOTO} style={s.thumbImg} resizeMode="contain" />}
            </View>
            <View style={s.reqMid}>
              <Text style={[s.reqKind, { color: theme.foreground }]}>{delivery ? t('earnerHome.deliveryRequest') : t('earnerHome.rideRequest')}</Text>
              <View style={s.addrRow}><View style={[s.pin, { backgroundColor: GREEN }]} /><Text style={[s.addr, { color: theme.foreground }]} numberOfLines={1}>{request.pickup}</Text></View>
              <View style={s.addrRow}><View style={[s.pin, { backgroundColor: RED }]} /><Text style={[s.addr, { color: theme.foreground }]} numberOfLines={1}>{request.dropoff}</Text></View>
            </View>
            <View style={[s.reqRight, { borderLeftColor: theme.border }]}>
              {request.pickupEtaMin ? (
                <View style={[s.kmPill, { backgroundColor: theme.background }]}>
                  <Ionicons name="time-outline" size={12} color={theme.hint} />
                  <Text style={[s.kmTxt, { color: theme.hint }]}>{t('earnerHome.minAway', { min: request.pickupEtaMin, defaultValue: '{{min}} min away' })}</Text>
                </View>
              ) : null}
              {request.distanceKm ? (
                <View style={[s.kmPill, { backgroundColor: theme.background }]}>
                  <Ionicons name="location-outline" size={12} color={theme.hint} />
                  <Text style={[s.kmTxt, { color: theme.hint }]}>{t('earnerHome.km', { km: request.distanceKm.toFixed(1) })}</Text>
                </View>
              ) : null}
              <Text style={[s.amount, { color: theme.foreground }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatMoney(request.amount)}</Text>
            </View>
          </View>
          <View style={s.btnRow}>
            <TouchableOpacity
              onPress={() => onAccept(request)} disabled={busy} activeOpacity={0.85} accessibilityRole="button"
              style={[s.accept, busy && { opacity: 0.6 }]}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <><Ionicons name="checkmark" size={20} color="#fff" /><Text style={s.acceptTxt}>{t('earnerHome.accept')}</Text></>}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onDecline(request)} disabled={busy} activeOpacity={0.85} accessibilityRole="button"
              style={[s.decline, busy && { opacity: 0.6 }]}
            >
              <Ionicons name="close" size={20} color={RED} /><Text style={s.declineTxt}>{t('earnerHome.decline')}</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}

// ── The one mode this person works in (drivers: Ride, couriers: Deliveries) ──
export function ModeTab({ icon, label, theme, darkMode }) {
  return (
    <View style={[s.modeWrap, cardStyle(theme)]} accessibilityRole="tablist">
      <View style={[s.modeOn, { backgroundColor: darkMode ? NAVY_B : NAVY_A }]} accessibilityRole="tab" accessibilityState={{ selected: true }}>
        <Ionicons name={icon} size={20} color="#fff" />
        <Text style={s.modeTxt}>{label}</Text>
      </View>
    </View>
  );
}

// ── Rating · Completed · Acceptance ──────────────────────────────────────────
function StatCell({ children, label, value, theme, last }) {
  return (
    <View style={[s.statCell, !last && { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: theme.border }]}>
      <View style={s.statTop}>{children}<Text style={[s.statLabel, { color: theme.hint }]} numberOfLines={2}>{label}</Text></View>
      <Text style={[s.statValue, { color: theme.foreground }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}
export function StatsRow({ theme, ratingLabel, ratingValue, completedLabel, completedValue, rateLabel, rateValue }) {
  return (
    <View style={[s.statsRow, cardStyle(theme)]}>
      <StatCell theme={theme} label={ratingLabel} value={ratingValue}><Ionicons name="star" size={18} color="#F5A623" /></StatCell>
      <StatCell theme={theme} label={completedLabel} value={completedValue}><Ionicons name="checkmark-circle" size={18} color={GREEN} /></StatCell>
      <StatCell theme={theme} label={rateLabel} value={rateValue} last><Ionicons name="stats-chart" size={16} color={GREEN} /></StatCell>
    </View>
  );
}

// ── Wallet line (keeps Top up / Withdraw one tap away) ───────────────────────
export function WalletRow({ theme, t, balance, onTopUp, onWithdraw }) {
  return (
    <View style={[s.walletRow, cardStyle(theme)]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.walletLbl, { color: theme.hint }]}>{t('earnerHome.walletBalance')}</Text>
        <Text style={[s.walletAmt, { color: theme.foreground }]} numberOfLines={1}>{balance}</Text>
      </View>
      <TouchableOpacity onPress={onTopUp} activeOpacity={0.85} accessibilityRole="button" style={[s.walletBtn, { borderColor: theme.border }]}>
        <Ionicons name="add-circle-outline" size={15} color={theme.foreground} /><Text style={[s.walletBtnTxt, { color: theme.foreground }]}>{t('earnerHome.topUp')}</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={onWithdraw} activeOpacity={0.85} accessibilityRole="button" style={[s.walletBtn, { backgroundColor: GREEN, borderColor: GREEN }]}>
        <Ionicons name="arrow-up-circle-outline" size={15} color="#fff" /><Text style={[s.walletBtnTxt, { color: '#fff' }]}>{t('earnerHome.withdraw')}</Text>
      </TouchableOpacity>
    </View>
  );
}

// ── Shortcuts that used to be the quick-actions grid ─────────────────────────
export function QuickLinks({ theme, items }) {
  return (
    <View style={s.quickRow}>
      {items.map((it) => (
        <TouchableOpacity key={it.key} onPress={it.onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={it.label} style={[s.quick, cardStyle(theme)]}>
          <Ionicons name={it.icon} size={20} color={it.color || theme.accent} />
          <Text style={[s.quickTxt, { color: theme.foreground }]} numberOfLines={2}>{it.label}</Text>
          {it.badge ? <Text style={[s.quickBadge, { color: theme.hint }]} numberOfLines={1}>{it.badge}</Text> : null}
        </TouchableOpacity>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  logo: { width: 36, height: 25 },
  brandTxt: { fontSize: 22, fontWeight: '900', letterSpacing: 0.5 },
  brandRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  greetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  avatarRing: { width: 66, height: 66, borderRadius: 33, borderWidth: 2, padding: 2 },
  avatar: { width: '100%', height: '100%', borderRadius: 31 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 20, fontWeight: '800' },
  tick: { position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  greetText: { flex: 1, minWidth: 0 },
  greet: { fontSize: 15 },
  name: { fontSize: 26, fontWeight: '900', letterSpacing: -0.3 },

  switch: { width: 128, height: 44, borderRadius: 22, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'space-between' },
  switchLabelWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  switchDot: { width: 7, height: 7, borderRadius: 4 },
  switchTxt: { fontSize: 13, fontWeight: '900', letterSpacing: 0.6 },
  knob: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },

  hero: { borderRadius: 22, padding: 14, marginBottom: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'stretch', marginBottom: 12 },
  heroCol: { flex: 1, paddingHorizontal: 8, minWidth: 0 },
  heroDivider: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: 'rgba(255,255,255,0.28)' },
  heroLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  heroLabel: { color: 'rgba(255,255,255,0.88)', fontSize: 12, flexShrink: 1 },
  heroValue: { color: '#fff', fontSize: 26, fontWeight: '900' },
  heroNote: { color: 'rgba(255,255,255,0.75)', fontSize: 11, marginTop: 2 },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  heroBtnTxt: { color: '#fff', fontSize: 15, fontWeight: '700' },

  mapBox: { borderRadius: 18, borderWidth: 1, overflow: 'hidden', marginBottom: 14 },
  mapBtn: { position: 'absolute', width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  mapChevron: { position: 'absolute', right: 10, bottom: 10, width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  card: { borderRadius: 20, borderWidth: 1, padding: 14, marginBottom: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  cardTitle: { fontSize: 17, fontWeight: '800' },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  seeAllTxt: { fontSize: 14, fontWeight: '700' },
  emptyTxt: { fontSize: 14, lineHeight: 20, paddingVertical: 6 },
  reqBody: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  thumb: { width: 76, height: 66, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  thumbImg: { width: 66, height: 50 },
  reqMid: { flex: 1, minWidth: 0, gap: 4 },
  reqKind: { fontSize: 17, fontWeight: '800' },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pin: { width: 8, height: 8, borderRadius: 4 },
  addr: { fontSize: 14, flexShrink: 1 },
  reqRight: { alignItems: 'flex-end', justifyContent: 'center', gap: 6, paddingLeft: 10, borderLeftWidth: StyleSheet.hairlineWidth, maxWidth: '34%' },
  kmPill: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 },
  kmTxt: { fontSize: 12, fontWeight: '600' },
  amount: { fontSize: 22, fontWeight: '900' },
  btnRow: { flexDirection: 'row', gap: 10 },
  accept: { flex: 1, height: 48, borderRadius: 24, backgroundColor: GREEN, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  acceptTxt: { color: '#fff', fontSize: 16, fontWeight: '800' },
  decline: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: RED, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  declineTxt: { color: RED, fontSize: 16, fontWeight: '800' },

  modeWrap: { borderRadius: 26, borderWidth: 1, padding: 5, marginBottom: 14 },
  modeOn: { height: 46, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  modeTxt: { color: '#fff', fontSize: 17, fontWeight: '800' },

  statsRow: { flexDirection: 'row', borderRadius: 20, borderWidth: 1, paddingVertical: 12, marginBottom: 14 },
  statCell: { flex: 1, paddingHorizontal: 12, minWidth: 0 },
  statTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  statLabel: { fontSize: 13, flexShrink: 1 },
  statValue: { fontSize: 26, fontWeight: '900' },

  walletRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 18, borderWidth: 1, padding: 12, marginBottom: 14 },
  walletLbl: { fontSize: 12 },
  walletAmt: { fontSize: 18, fontWeight: '900' },
  walletBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, height: 36 },
  walletBtnTxt: { fontSize: 12, fontWeight: '800' },

  quickRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  quick: { flex: 1, borderRadius: 16, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center', gap: 4, minHeight: 74 },
  quickTxt: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  quickBadge: { fontSize: 10, fontWeight: '700' },
});
