// mobile/src/components/home/RequestsList.js — the "Requests" tab, shared by the driver and courier apps.
// Lists every open request for this person with the same Accept / Decline card as Home. Accept and Decline use the same calls
// as the full-screen queue (useIncomingRequests); a request opens the active ride / delivery in the Home tab.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, RefreshControl, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import useIncomingRequests from './useIncomingRequests';
import { RequestCard, GREEN } from './EarnerHome';
import RequestRadar from './RequestRadar';

export default function RequestsList({ navigation, kind, getProfile, fetchNearby, newEvent, cancelEvent, accept, decline, activeScreen, strings }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { formatMoney } = useCurrency();
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState(null);

  const loadProfile = useCallback(async () => {
    try { const r = await getProfile(); setProfile(r?.data?.profile ?? r?.data ?? null); } catch { /* keep what we have */ }
  }, [getProfile]);
  useEffect(() => { loadProfile(); const off = navigation.addListener('focus', loadProfile); return off; }, [loadProfile, navigation]);

  // This tab sits beside Home, so jumps to the active job and to top-up go through the other tabs.
  const nav = useMemo(() => ({
    addListener: navigation.addListener.bind(navigation),
    navigate: (name, params) => navigation.navigate('DashboardTab', { screen: name, params }),
  }), [navigation]);
  const enabled = !!(profile?.isOnline && profile?.isApproved);

  const list = useIncomingRequests({
    kind, enabled, navigation: nav, fetchNearby, newEvent, cancelEvent, accept, decline, activeScreen, strings,
    goTopUp: () => navigation.navigate('EarningsTab', { screen: 'WalletTopUp' }),
  });

  const selected = list.requests.find((r) => r.id === selectedId) || null;
  const onRefresh = async () => { setRefreshing(true); await Promise.all([loadProfile(), list.refresh()]); setRefreshing(false); };

  return (
    <View style={[s.root, { backgroundColor: theme.background, paddingTop: insets.top + 12 }]}>
      <Text style={[s.title, { color: theme.foreground }]} accessibilityRole="header">{t('earnerHome.requestsTitle')}</Text>
      <FlatList
        data={selected ? list.requests.filter((r) => r.id !== selected.id) : list.requests}
        ListHeaderComponent={kind === 'ride' && enabled ? (
          <View>
            <RequestRadar requests={list.requests} selectedId={selectedId} onSelect={(id) => setSelectedId((cur) => (cur === id ? null : id))} theme={theme} />
            {selected ? (
              <RequestCard t={t} theme={theme} request={selected} count={0} offline={false} busy={list.busyId === selected.id}
                formatMoney={formatMoney} onAccept={list.onAccept} onDecline={(r) => { setSelectedId(null); list.onDecline(r); }} onSeeAll={() => {}} />
            ) : null}
          </View>
        ) : null}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 90, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={GREEN} colors={[GREEN]} />}
        renderItem={({ item }) => (
          <RequestCard
            t={t} theme={theme} request={item} count={0} offline={false} busy={list.busyId === item.id}
            formatMoney={formatMoney} onAccept={list.onAccept} onDecline={list.onDecline} onSeeAll={() => {}}
          />
        )}
        ListEmptyComponent={(
          <View style={s.empty}>
            <Ionicons name="flash-outline" size={42} color={theme.hint} />
            <Text style={[s.emptyTxt, { color: theme.hint }]}>{enabled ? t('earnerHome.noRequests') : t('earnerHome.goOnlineForRequests')}</Text>
          </View>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '900', paddingHorizontal: 16, marginBottom: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 40 },
  emptyTxt: { fontSize: 15, textAlign: 'center', lineHeight: 22 },
});
