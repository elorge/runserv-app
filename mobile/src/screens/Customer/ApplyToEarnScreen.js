// mobile/src/screens/Customer/ApplyToEarnScreen.js
// Customer app: "Own a car, bike or van? Apply to be a Runserv driver." Same account; finishes in the Driver app.
import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StatusBar, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import ApplyToEarn from '../../components/earn/ApplyToEarn';

import { useTranslation } from 'react-i18next';
export default function ApplyToEarnScreen({ navigation }) {
  const { t } = useTranslation();
  const { theme, mode } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 28, paddingHorizontal: 20 }} showsVerticalScrollIndicator={false}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('ui.ApplyToEarnScreen.back')} style={s.back}>
          <Ionicons name="chevron-back" size={24} color={theme.foreground} />
        </TouchableOpacity>
        <Text style={[s.eyebrow, { color: theme.accent }]}>{t('ui.ApplyToEarnScreen.earnWithRunserv')}</Text>
        <Text style={[s.title, { color: theme.foreground }]}>{t('ui.ApplyToEarnScreen.ownACarBikeOr')}</Text>
        <Text style={[s.sub, { color: theme.hint }]}>{t('ui.ApplyToEarnScreen.applyToBeARunserv')}</Text>
        <View style={{ height: 18 }} />
        <ApplyToEarn />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  back:    { width: 40, height: 40, justifyContent: 'center', marginBottom: 6 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 3 },
  title:   { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 6 },
  sub:     { fontSize: 14, lineHeight: 20, marginTop: 6 },
});
