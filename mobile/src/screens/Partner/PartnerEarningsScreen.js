// mobile/src/screens/Partner/PartnerEarningsScreen.js
//
// Courier earnings: the shared Earnings Pass screen in the courier's green, plus the courier's "how you get paid" notes.
// All the layout and maths live in components/earnings (shared with the Driver screen) and utils/earningsInsights.
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { partnerAPI } from '../../services/api';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import EarningsView from '../../components/earnings/EarningsView';

const ROLE = {
  accent: '#34D399',
  grad: ['#022C22', '#065F46', '#10B981'],
  icon: 'cube',
  tripIcon: 'cube-outline',
};
const GOLD = '#FFB800';
const GREEN = '#5DAA72';

const fetchEarnings = (params) => partnerAPI.getEarnings(params);

function Notes() {
  const { theme } = useTheme();
  const { formatMoney } = useCurrency();
  const { t } = useTranslation();
  return (
    <View style={[st.card, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
      <View style={st.row}>
        <View style={[st.dot, { backgroundColor: ROLE.accent }]} />
        <Text style={[st.txt, { color: theme.hint }]}>
          {t('partnerEarnings.platformTakes')}{' '}
          <Text style={{ color: ROLE.accent, fontWeight: '700' }}>{t('partnerEarnings.commission15')}</Text>{' '}
          {t('partnerEarnings.plusBookingFeePerDelivery')}
        </Text>
      </View>
      <View style={st.row}>
        <View style={[st.dot, { backgroundColor: GREEN }]} />
        <Text style={[st.txt, { color: theme.hint }]}>{t('partnerEarnings.netEarningsFormula')}</Text>
      </View>
      <View style={st.row}>
        <View style={[st.dot, { backgroundColor: GOLD }]} />
        <Text style={[st.txt, { color: theme.hint }]}>
          {t('partnerEarnings.minWithdrawal')}{' '}
          <Text style={{ color: GOLD, fontWeight: '700' }}>{formatMoney(500)}</Text>
          {/* NOTE: 500 is a fixed NG minimum-withdrawal business rule - needs a real per-country decision, not just a currency swap. */}
        </Text>
      </View>
    </View>
  );
}

export default function PartnerEarningsScreen({ navigation }) {
  const { t } = useTranslation();
  return (
    <EarningsView
      navigation={navigation} kind="courier" role={ROLE} fetchEarnings={fetchEarnings}
      eyebrow={t('partnerEarnings.headerEyebrow')} title={t('earningsKit.title')}
      footer={<View style={st.footer}><Notes /></View>}
    />
  );
}

const st = StyleSheet.create({
  footer: { marginTop: 16 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 6 },
  txt: { flex: 1, fontSize: 12.5, lineHeight: 18 },
});
