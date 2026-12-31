// The mail icon beside the bell, with the unread count.
import React, { useCallback, useRef, useState } from 'react';
import { TouchableOpacity, Text, Animated, Vibration } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { mailAPI } from '../services/api';

export default function MailButton({ theme }) {
  const navigation = useNavigation();
  const [unread, setUnread] = useState(0);
  const last = useRef(null);
  const size = useRef(new Animated.Value(1)).current;
  useFocusEffect(useCallback(() => {
    const check = () => mailAPI.list().then((r) => {
      const n = r.data.unread;
      if (last.current !== null && n > last.current) {
        Vibration.vibrate(300);
        Animated.loop(Animated.sequence([Animated.timing(size, { toValue: 1.6, duration: 300, useNativeDriver: true }), Animated.timing(size, { toValue: 1, duration: 300, useNativeDriver: true })]), { iterations: 4 }).start();
      }
      last.current = n; setUnread(n);
    }).catch(() => {});
    check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [size]));
  return (
    <TouchableOpacity onPress={() => navigation.navigate('Mail')} accessibilityRole="button" accessibilityLabel={`Mail, ${unread} unread`}
      style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.backgroundAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="mail-outline" size={20} color={theme.foreground} />
      {unread > 0 && <Animated.View style={{ transform: [{ scale: size }],  position: 'absolute', top: -2, right: -2, minWidth: 18, borderRadius: 9, backgroundColor: '#E11D48', alignItems: 'center' }}><Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{unread > 99 ? '99+' : unread}</Text></Animated.View>}
    </TouchableOpacity>
  );
}
