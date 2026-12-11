// mobile/src/components/PayLaterBanner.js — "Ride now, pay later" offers from partner banks, best rate first.
import React from 'react';
import { View, Text, FlatList, TouchableOpacity, Image, StyleSheet, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { feeLabel, termLabel } from '../utils/payLater';

import { useTranslation } from 'react-i18next';
const CARD_W = Dimensions.get('window').width - 72;

const Card = ({ o, best, theme, onPress, formatMoney }) => {
  const { t } = useTranslation();
  const eligible = o.state === 'ELIGIBLE';
  const no = o.state === 'INELIGIBLE';
  const waiting = o.state === 'PENDING';
  const code = o.state === 'OTP_REQUIRED';
  const cta = eligible ? 'Ride now' : (waiting || code) ? 'Continue' : no ? 'Check again' : 'Check eligibility';
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={() => onPress(o)} accessibilityRole="button"
      accessibilityLabel={`${o.bankName}. ${feeLabel(o)}. ${eligible ? 'You are eligible' : cta}`}
      style={[s.card, { width: CARD_W, backgroundColor: theme.backgroundAlt, borderColor: eligible ? theme.accent : theme.border }]}>
      <View style={s.top}>
        {o.logoUrl ? <Image source={{ uri: o.logoUrl }} style={s.logo} /> : (
          <View style={[s.logo, { backgroundColor: theme.accent + '22', alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 16 }}>{String(o.bankName).slice(0, 1)}</Text>
          </View>)}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.bank, { color: theme.foreground }]} numberOfLines={1}>{o.bankName}</Text>
          <Text style={[s.sub, { color: theme.hint }]} numberOfLines={1}>{o.title}</Text>
        </View>
        {best && <View style={[s.chip, { backgroundColor: theme.accent }]}><Text style={[s.chipTxt, { color: theme.accentFg }]}>{t('ui.PayLaterBanner.bestRate')}</Text></View>}
        {o.isTest && <View style={[s.chip, { backgroundColor: '#E0A800' }]}><Text style={[s.chipTxt, { color: '#111' }]}>TEST</Text></View>}
      </View>
      <View style={s.meta}>
        <Text style={[s.fee, { color: theme.foreground }]}>{feeLabel(o)}</Text>
        <Text style={[s.sub, { color: theme.hint }]}>{termLabel(o)}</Text>
      </View>
      <View style={s.bottom}>
        <Text style={[s.status, { color: eligible ? theme.accent : theme.hint }]} numberOfLines={1}>
          {eligible ? `Eligible${o.available != null ? ` · ${formatMoney(o.available)} available` : ''}` : waiting ? `Waiting for ${o.bankName}…` : code ? `Enter the code from ${o.bankName}` : no ? 'Not eligible right now' : 'Tap to see if you qualify'}
        </Text>
        <View style={[s.cta, { backgroundColor: theme.accent }]}><Text style={[s.ctaTxt, { color: theme.accentFg }]}>{cta}</Text><Ionicons name="arrow-forward" size={14} color={theme.accentFg} /></View>
      </View>
    </TouchableOpacity>
  );
};

export default function PayLaterBanner({ offers, theme, onPressOffer, formatMoney }) {
  const { t } = useTranslation();
  if (!offers?.length) return null;
  return (
    <View style={{ marginBottom: 14 }}>
      <View style={s.head}>
        <Text accessibilityRole="header" style={[s.h, { color: theme.foreground }]}>{t('ui.PayLaterBanner.rideNowPayLater')}</Text>
        {offers.length > 1 && <Text style={[s.sub, { color: theme.hint }]}>{offers.length} banks · best rate first</Text>}
      </View>
      <FlatList horizontal data={offers} keyExtractor={(o) => o.offerId} showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_W + 12} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
        renderItem={({ item, index }) => <Card o={item} best={index === 0 && offers.length > 1 && item.feePercent != null} theme={theme} onPress={onPressOffer} formatMoney={formatMoney} />} />
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 20, marginBottom: 10 },
  h: { fontSize: 17, fontWeight: '800' },
  card: { borderWidth: 1.5, borderRadius: 20, padding: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 12 },
  bank: { fontSize: 15, fontWeight: '800' },
  sub: { fontSize: 12 },
  chip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  chipTxt: { fontSize: 10, fontWeight: '800' },
  meta: { marginTop: 12 },
  fee: { fontSize: 22, fontWeight: '800' },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12 },
  status: { flex: 1, fontSize: 12, fontWeight: '600' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  ctaTxt: { fontSize: 13, fontWeight: '700' },
});
