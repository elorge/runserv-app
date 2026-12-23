// mobile/src/components/wallet/PayRecharge.js
//
// "Pay & recharge" block (airtime, data, electricity, TV, internet, education) for any wallet screen: the customer wallet
// and the driver / courier earnings screens all use it. Tiles follow the server catalog: when bill payments are switched
// off in Admin (or the provider is not set up) every tile shows "SOON" and opens a friendly sheet instead of a dead end.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { billsAPI } from '../../services/api';
import { BillTiles, SoonSheet } from './BillTiles';
import { BILL_CATEGORIES, BILL_SCREEN, parseCatalog, hasRoute } from '../../utils/billsCatalog';

const LABEL_KEYS = {
  AIRTIME: 'wallet.billAirtime', DATA: 'wallet.billData', ELECTRICITY: 'wallet.billElectricity',
  CABLE_TV: 'wallet.billCableTv', INTERNET: 'wallet.billInternet', EDUCATION: 'wallet.billEducation',
};

export default function PayRecharge({ navigation, theme }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [catalog, setCatalog] = useState({ enabled: false, categories: [] });
  const [soon, setSoon] = useState(null);

  useEffect(() => {
    let alive = true;
    billsAPI.getCatalog()
      .then((r) => { if (alive) setCatalog(parseCatalog(r)); })
      .catch(() => { if (alive) setCatalog({ enabled: false, categories: [] }); }); // 404 / offline = "not live yet"
    return () => { alive = false; };
  }, []);

  const items = BILL_CATEGORIES.map((c) => ({
    ...c, label: t(LABEL_KEYS[c.id]),
    live: catalog.categories.includes(c.id) && hasRoute(navigation),
  }));
  const onPress = (item) => (item.live ? navigation.navigate(BILL_SCREEN, { category: item.id }) : setSoon(item));

  return (
    <View>
      <Text style={[st.kicker, { color: theme.hint }]}>{t('wallet.payTitle')}</Text>
      <BillTiles items={items} theme={theme} onPress={onPress} soonLabel={t('wallet.soon')} />
      <SoonSheet
        item={soon} onClose={() => setSoon(null)} theme={theme} winH={height} topInset={insets.top}
        title={soon ? t('wallet.soonTitle', { name: soon.label }) : ''} body={t('wallet.soonBody')} cta={t('walletTopUp.done')}
      />
    </View>
  );
}

const st = StyleSheet.create({
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5, marginTop: 26, marginBottom: 12 },
});
