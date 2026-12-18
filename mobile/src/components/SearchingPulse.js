// mobile/src/components/SearchingPulse.js
// Small animated radar for the rider while a driver is being found: the Runserv pulse dot with rings spreading out, and three
// dots that light up as the search widens (5 nearest drivers, then 10, then everyone in range). `step` is 0 to 3 from the server.
import React, { useEffect, useRef } from 'react';
import { View, Image, Animated, Easing, StyleSheet } from 'react-native';

const BLUE = '#0092F5';
const PULSE = require('../../assets/vehicles/pulse_dot.png');

const Ring = ({ delay }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(v, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, delay]);
  return <Animated.View pointerEvents="none" style={[s.ring, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1.5] }) }] }]} />;
};

export default function SearchingPulse({ step = 0, color = BLUE }) {
  return (
    <View style={s.wrap} accessibilityRole="progressbar" accessibilityLabel="Finding a driver">
      <View style={s.box}>
        <Ring delay={0} /><Ring delay={730} /><Ring delay={1460} />
        <Image source={PULSE} style={s.dot} resizeMode="contain" />
      </View>
      <View style={s.steps}>
        {[1, 2, 3].map((n) => <View key={n} style={[s.step, { backgroundColor: step >= n ? color : 'rgba(150,160,180,0.35)' }]} />)}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', width: 64 },
  box: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 64, height: 64, borderRadius: 32, backgroundColor: BLUE },
  dot: { width: 28, height: 28 },
  steps: { flexDirection: 'row', gap: 5, marginTop: 4 },
  step: { width: 8, height: 8, borderRadius: 4 },
});
