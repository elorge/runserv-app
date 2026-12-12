// mobile/src/screens/Driver/EarningsScreen.js
//
// Driver earnings: the shared Earnings Pass screen in the driver's amber. All the layout and maths live in
// components/earnings (shared with the Courier screen) and utils/earningsInsights (unit-tested).
import React from 'react';
import { useTranslation } from 'react-i18next';
import { driverAPI } from '../../services/api';
import EarningsView from '../../components/earnings/EarningsView';

const ROLE = {
  accent: '#FFB800',
  grad: ['#2B1B00', '#7A4A00', '#C98600'],
  icon: 'car-sport',
  tripIcon: 'car-outline',
};

const fetchEarnings = (params) => driverAPI.getEarnings(params);

export default function EarningsScreen({ navigation }) {
  const { t } = useTranslation();
  return (
    <EarningsView
      navigation={navigation} kind="driver" role={ROLE} fetchEarnings={fetchEarnings}
      eyebrow={t('driverEarningsScreen.driverEarnings')} title={t('earningsKit.title')}
    />
  );
}
