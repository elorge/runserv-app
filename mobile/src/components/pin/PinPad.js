// mobile/src/components/pin/PinPad.js
// Dots + number keypad. Calls onComplete(pin) as soon as `length` digits are entered. Parent clears it by changing `resetKey`.
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Vibration } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export default function PinPad({ length = 4, onComplete, resetKey, disabled, error }) {
  const { theme } = useTheme();
  const [pin, setPin] = useState('');
  useEffect(() => { setPin(''); }, [resetKey]);
  useEffect(() => { if (error) Vibration.vibrate(120); }, [error]);

  const press = (k) => {
    if (disabled) return;
    if (k === 'del') { setPin((p) => p.slice(0, -1)); return; }
    if (!k) return;
    const next = (pin + k).slice(0, length);
    setPin(next);
    if (next.length === length) setTimeout(() => onComplete && onComplete(next), 60);
  };

  return (
    <View style={s.wrap}>
      <View style={s.dots}>
        {Array.from({ length }).map((_, i) => (
          <View key={i} style={[s.dot, { borderColor: error ? '#E05555' : theme.hint, backgroundColor: i < pin.length ? (error ? '#E05555' : theme.accent) : 'transparent' }]} />
        ))}
      </View>
      <View style={s.grid}>
        {KEYS.map((k, i) => (
          <TouchableOpacity key={i} style={s.key} activeOpacity={k ? 0.6 : 1} onPress={() => press(k)} disabled={!k || disabled}
            accessibilityRole="button" accessibilityLabel={k === 'del' ? 'Delete' : k || undefined}>
            {k === 'del'
              ? <Ionicons name="backspace-outline" size={26} color={theme.foreground} />
              : <Text style={[s.keyTxt, { color: theme.foreground }]}>{k}</Text>}
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', width: '100%' },
  dots: { flexDirection: 'row', gap: 14, marginBottom: 28, minHeight: 18 },
  dot:  { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 264, justifyContent: 'center' },
  key:  { width: 88, height: 64, alignItems: 'center', justifyContent: 'center' },
  keyTxt: { fontSize: 28, fontWeight: '600' },
});
