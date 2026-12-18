// mobile/src/components/home/RequestRadar.js
// The driver's Request Radar: the driver is the pulsing dot in the middle, each waiting request is a blip placed by its real
// direction and distance (north is up). Tap a blip to select it; the card below it has Accept and Decline.
// Blips only appear for requests that came with a position (the waiting list does; a live alert appears after the next refresh).
import React, { useEffect, useMemo, useRef } from 'react';
import { View, Text, Image, Animated, Easing, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';

const NAVY = '#01152B';
const BLUE = '#0092F5';
const CYAN = '#02BDFE';
const KEKE = '#FFC21A';
const PULSE = require('../../../assets/vehicles/pulse_dot.png');

/** Pure: where a blip sits. Returns offsets from the centre in pixels; `rangeKm` is the distance at the outer ring. */
export const blipOffset = (bearingDeg, distanceKm, rangeKm, radiusPx) => {
  const frac = Math.min(1, Math.max(0, distanceKm / rangeKm));
  const a = (bearingDeg * Math.PI) / 180;
  return { x: Math.sin(a) * frac * radiusPx, y: -Math.cos(a) * frac * radiusPx };
};
/** Pure: the outer ring distance, rounded up to a tidy number so the rings read as 1/3, 2/3 and full. */
export const rangeFor = (requests) => {
  const far = Math.max(0, ...requests.map((r) => r.pickupDistanceKm || 0));
  return [2, 3, 5, 10, 15, 20, 30].find((v) => v >= far) || 30;
};

export default function RequestRadar({ requests, selectedId, onSelect, theme }) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 32, 360);
  const radius = size / 2 - 18;
  const placed = useMemo(() => requests.filter((r) => r.pickupBearingDeg != null), [requests]);
  const range = rangeFor(placed);
  const sweep = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 4000, easing: Easing.linear, useNativeDriver: true }));
    const b = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, [sweep, pulse]);
  const rotate = sweep.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const pScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.6] });
  const pOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });
  const rings = [1 / 3, 2 / 3, 1];

  return (
    <View style={[s.wrap, { backgroundColor: NAVY }]} accessibilityLabel={t('requestRadar.label', { defaultValue: 'Request radar' })}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {rings.map((f) => (
          <View key={f} style={[s.ring, { width: radius * 2 * f, height: radius * 2 * f, borderRadius: radius * f }]}>
            <Text style={[s.ringLabel, { top: -14 }]}>{`${Math.round(range * f * 10) / 10} km`}</Text>
          </View>
        ))}
        <Animated.View style={[s.sweepBox, { width: radius * 2, height: radius * 2, transform: [{ rotate }] }]} pointerEvents="none">
          <View style={[s.sweepLine, { height: radius }]} />
        </Animated.View>
        <Animated.View style={[s.pulseRing, { opacity: pOpacity, transform: [{ scale: pScale }] }]} pointerEvents="none" />
        <Image source={PULSE} style={s.centre} resizeMode="contain" />
        {placed.map((r) => {
          const { x, y } = blipOffset(r.pickupBearingDeg, r.pickupDistanceKm || 0, range, radius);
          const on = r.id === selectedId;
          return (
            <TouchableOpacity key={r.id} activeOpacity={0.8} onPress={() => onSelect(r.id)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button" accessibilityLabel={t('earnerHome.minAway', { min: r.pickupEtaMin || 1, defaultValue: '{{min}} min away' })}
              style={[s.blip, { transform: [{ translateX: x }, { translateY: y }], backgroundColor: r.targeted ? KEKE : CYAN, borderColor: on ? '#FFFFFF' : 'transparent', width: on ? 22 : 16, height: on ? 22 : 16, borderRadius: 11 }]} />
          );
        })}
      </View>
      <Text style={s.caption}>
        {placed.length > 0
          ? t('requestRadar.caption', { count: placed.length, defaultValue: '{{count}} waiting near you. Tap a dot.' })
          : t('requestRadar.scanning', { defaultValue: 'Scanning for riders near you…' })}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderRadius: 22, paddingVertical: 12, alignItems: 'center', marginBottom: 14 },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(2,189,254,0.28)', alignItems: 'center' },
  ringLabel: { position: 'absolute', color: 'rgba(191,211,234,0.7)', fontSize: 9 },
  sweepBox: { position: 'absolute', alignItems: 'center' },
  sweepLine: { width: 2, backgroundColor: 'rgba(2,189,254,0.55)', marginTop: 0 },
  pulseRing: { position: 'absolute', width: 70, height: 70, borderRadius: 35, backgroundColor: BLUE },
  centre: { width: 34, height: 34 },
  blip: { position: 'absolute', borderWidth: 2 },
  caption: { color: '#BFD3EA', fontSize: 12, marginTop: 4 },
});
