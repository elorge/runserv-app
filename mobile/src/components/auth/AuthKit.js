// mobile/src/components/auth/AuthKit.js
// Shared pieces for Login / Register / Forgot password. Same look as the guest "Boarding Pass" screens:
// accent glow, tracked eyebrow, bold title, accent CTA with white text, and a dark-tile brand mark.
import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, ActivityIndicator, StyleSheet, Dimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { APP_VARIANT } from '../../config/variant';

const { width: W } = Dimensions.get('window');
const MARK = require('../../../assets/runserv_light.png');          // white "S": needs a DARK background
const HERO = {
  customer: { src: require('../../../assets/brand/hero_customer.jpg'), ratio: 852 / 1100, show: 0.80 },
  driver:   { src: require('../../../assets/brand/hero_driver.jpg'),   ratio: 530 / 1100, show: 1 },
};

/** Logo on a dark rounded tile (the old white tile hid the silver "S"). */
export const BrandMark = ({ size = 56 }) => (
  <View style={[k.mark, { width: size, height: size, borderRadius: size * 0.3 }]}>
    <Image source={MARK} style={{ width: size * 0.74, height: size * 0.5 }} resizeMode="contain" />
  </View>
);

/** Soft accent glow behind the page, like the guest screens. */
export const Glow = ({ theme }) => (
  <View pointerEvents="none" style={[k.glow, { backgroundColor: theme.accent }]} />
);

/** Eyebrow + title + subtitle block. */
export const AuthHead = ({ theme, eyebrow, title, sub }) => (
  <View style={{ marginTop: 18, marginBottom: 14 }}>
    {eyebrow ? <Text style={[k.eyebrow, { color: theme.accent }]}>{String(eyebrow).toUpperCase()}</Text> : null}
    <Text accessibilityRole="header" style={[k.title, { color: theme.foreground }]}>{title}</Text>
    {sub ? <Text style={[k.sub, { color: theme.hint }]}>{sub}</Text> : null}
  </View>
);

/** Brand photo card. Variant follows the app (customer / driver) unless given. */
export const HeroCard = ({ theme, variant = APP_VARIANT.id, slim = false, style }) => {
  const h = HERO[variant === 'driver' ? 'driver' : 'customer'];
  const [w, setW] = useState(W - 40);
  const full = w * h.ratio;
  const height = slim ? Math.min(full, 120) : full * h.show;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={[k.hero, { height, borderColor: theme.border, backgroundColor: theme.backgroundAlt }, style]}>
      <Image source={h.src} accessible={false} style={{ position: 'absolute', top: 0, left: 0, width: w, height: full }} resizeMode="cover" />
      <LinearGradient pointerEvents="none" colors={['transparent', theme.background]} style={k.fade} />
    </View>
  );
};

/** Main action. Accent background + accent-foreground text, so it reads in every theme. */
export const PrimaryButton = ({ theme, label, onPress, busy, disabled, icon = 'arrow-forward', style }) => {
  const off = disabled || busy;
  return (
    <TouchableOpacity onPress={onPress} disabled={off} activeOpacity={0.88} accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={[k.cta, { backgroundColor: theme.accent, shadowColor: theme.accent, opacity: off ? 0.55 : 1 }, style]}>
      {busy
        ? <ActivityIndicator color={theme.accentFg} />
        : (<><Text style={[k.ctaTxt, { color: theme.accentFg }]}>{label}</Text>{icon ? <Ionicons name={icon} size={18} color={theme.accentFg} /> : null}</>)}
    </TouchableOpacity>
  );
};

/** Secondary bordered button. */
export const GhostButton = ({ theme, onPress, children, style }) => (
  <TouchableOpacity onPress={onPress} activeOpacity={0.85} accessibilityRole="button"
    style={[k.ghost, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }, style]}>
    {children}
  </TouchableOpacity>
);

const k = StyleSheet.create({
  mark: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#06142B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  glow: { position: 'absolute', width: W * 1.3, height: W * 1.3, borderRadius: W * 0.65, top: -W * 0.85, alignSelf: 'center', opacity: 0.08 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 3 },
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.5, marginTop: 6 },
  sub: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  hero: { width: '100%', borderRadius: 20, borderWidth: 1, overflow: 'hidden', marginBottom: 18 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '38%' },
  cta: { height: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  ctaTxt: { fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
  ghost: { height: 52, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
});
