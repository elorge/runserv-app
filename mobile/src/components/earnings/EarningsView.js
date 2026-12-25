// mobile/src/components/earnings/EarningsView.js
//
// One earnings screen for both roles. Driver and Courier differ only in `kind`, the role colours and which API they call;
// everything else (pass, 7-day strip, per-trip split, cash-out) is shared, so the two can never drift apart again.
//   Earnings Pass  -> last 7 days -> trips (fare / platform fee / you keep) -> cash out + wallet activity -> optional footer
// Keeps the app's bounded-scroll layout and the shared scroll-Y handler the tab bar listens to.
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Animated, Dimensions, StatusBar, Platform, RefreshControl,
} from 'react-native';
import AnimatedRN, { useAnimatedScrollHandler } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { useScrollY } from '../../context/ScrollContext';
import { walletAPI } from '../../services/api';
import { OrgEarningsCard } from '../OrgEarningsCard';
import SpendWeek from '../wallet/SpendWeek';
import EarningsPass from './EarningsPass';
import TripList from './TripList';
import CashOutCard from './CashOutCard';
import PayRecharge from '../wallet/PayRecharge';
import {
  normalizeTrips, previousRange, delta, dailySeries, splitOf, groupTripsByDay, earnerCode, num,
} from '../../utils/earningsInsights';

const { height } = Dimensions.get('window');
const HIDE_KEY = 'earnings.hidden';
const PAGE = 25;
const PERIODS = ['today', 'week', 'month', 'all'];

export default function EarningsView({ navigation, kind, role, fetchEarnings, eyebrow, title, footer }) {
  const { theme, mode } = useTheme();
  const { formatMoney, locale } = useCurrency();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const scrollY = useScrollY();

  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [prev, setPrev] = useState(null);
  const [weekData, setWeekData] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [headerH, setHeaderH] = useState(80);

  const fadeA = useRef(new Animated.Value(0)).current;
  const slideA = useRef(new Animated.Value(18)).current;
  const reqId = useRef(0);

  const scrollHandler = useAnimatedScrollHandler({ onScroll: (e) => { scrollY.value = e.contentOffset.y; } });
  const EXTRA_BOTTOM = Platform.OS === 'android' ? 16 : 0;
  const SCROLL_H = height - insets.top - headerH - insets.bottom - EXTRA_BOTTOM;

  useEffect(() => {
    AsyncStorage.getItem(HIDE_KEY).then((v) => { if (v === '1') setHidden(true); }).catch(() => {});
  }, []);
  const toggleHidden = () => setHidden((h) => {
    AsyncStorage.setItem(HIDE_KEY, h ? '0' : '1').catch(() => {});
    return !h;
  });

  const load = useCallback(async (silent = false) => {
    const id = ++reqId.current;
    if (!silent) setLoading(true);
    setFailed(false);
    const range = previousRange(period);
    const [cur, before, week, w, tx] = await Promise.allSettled([
      fetchEarnings({ period }),
      range ? fetchEarnings(range) : Promise.resolve(null),
      period === 'today' ? fetchEarnings({ period: 'week' }) : Promise.resolve(null),
      walletAPI.getWallet(),
      walletAPI.getTransactions({ limit: 5 }),
    ]);
    if (id !== reqId.current) return; // a newer period was picked meanwhile
    if (cur.status === 'fulfilled') setData(cur.value?.data ?? null); else if (!data) setFailed(true);
    setPrev(before.status === 'fulfilled' ? before.value?.data ?? null : null);
    setWeekData(week.status === 'fulfilled' ? week.value?.data ?? null : null);
    if (w.status === 'fulfilled') setWallet(w.value?.data?.wallet ? { ...w.value.data.wallet, publicId: w.value.data.publicId || null } : (w.value?.data ?? null));
    if (tx.status === 'fulfilled') setTxns(tx.value?.data?.transactions ?? []);
    setShown(PAGE);
    setLoading(false); setRefreshing(false);
    Animated.parallel([
      Animated.timing(fadeA, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(slideA, { toValue: 0, duration: 450, useNativeDriver: true }),
    ]).start();
  }, [period, fetchEarnings]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  const trips = useMemo(() => normalizeTrips(data, kind), [data, kind]);
  const weekTrips = useMemo(() => normalizeTrips(period === 'today' ? weekData : data, kind), [data, weekData, kind, period]);
  const week = useMemo(() => dailySeries(weekTrips), [weekTrips]);
  const split = useMemo(() => splitOf(trips), [trips]);
  const sections = useMemo(() => groupTripsByDay(trips.slice(0, shown)), [trips, shown]);

  const net = num(data?.netEarnings);
  const change = period === 'all' || !prev ? null : delta(net, num(prev?.netEarnings));
  const avg = num(kind === 'courier' ? data?.averagePerDelivery : data?.averagePerRide);

  const periodLabel = { today: 'driverEarningsScreen.periodToday', week: 'driverEarningsScreen.periodWeek', month: 'driverEarningsScreen.periodMonth', all: 'driverEarningsScreen.periodAll' };
  const prevLabel = { today: t('earningsKit.prevToday'), week: t('earningsKit.prevWeek'), month: t('earningsKit.prevMonth') }[period];
  const statusLabel = (s) => {
    const k = String(s || '').toLowerCase();
    return k ? t(`earningsKit.status.${k}`, { defaultValue: String(s) }) : '';
  };

  const weekLabels = {
    title: t('earningsKit.weekTitle'),
    total: (a) => t('earningsKit.weekTotal', { amount: a }),
    spentOn: (d, a) => t('earningsKit.weekOn', { day: d, amount: a }),
    empty: t('earningsKit.weekEmpty'),
    dayLetter: (d) => d.toLocaleDateString(locale, { weekday: 'narrow' }),
    dayName: (d) => d.toLocaleDateString(locale, { weekday: 'short' }),
  };

  const cashActions = [
    { key: 'topup', icon: 'add-circle-outline', label: t('wallet.topUp'), onPress: () => navigation.navigate('WalletTopUp') },
    { key: 'withdraw', icon: 'arrow-up-circle-outline', label: t('wallet.withdraw'), onPress: () => navigation.navigate('Withdrawal'), primary: true },
    { key: 'history', icon: 'time-outline', label: t('tabs.history'), onPress: () => navigation.navigate('TransactionHistory') },
  ];

  return (
    <SafeAreaView style={[st.root, { backgroundColor: theme.background }]} edges={['top', 'left', 'right']}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />

      <View style={[st.header, { borderBottomColor: theme.border }]} onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}>
        {navigation?.canGoBack?.() && (
          <TouchableOpacity
            style={[st.back, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}
            onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
          >
            <Ionicons name="arrow-back" size={18} color={theme.foreground} />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1 }}>
          <Text style={[st.title, { color: theme.foreground }]} numberOfLines={1}>{title}</Text>
        </View>
      </View>

      <View style={{ height: SCROLL_H }}>
        <AnimatedRN.ScrollView
          contentContainerStyle={[st.scroll, { paddingBottom: insets.bottom + 24 }]}
          showsVerticalScrollIndicator={false}
          onScroll={scrollHandler} scrollEventThrottle={16} overScrollMode="never"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={role.accent} colors={[role.accent]} />}
        >
          <Animated.View style={{ opacity: fadeA, transform: [{ translateY: slideA }] }}>
            {failed ? (
              <View style={[st.banner, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                <Ionicons name="cloud-offline-outline" size={18} color={theme.hint} />
                <Text style={[st.bannerTxt, { color: theme.muted }]}>{t('earningsKit.loadError')}</Text>
                <TouchableOpacity onPress={() => load()} accessibilityRole="button">
                  <Text style={[st.bannerBtn, { color: role.accent }]}>{t('wallet.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <EarningsPass
              theme={theme} role={role}
              period={period} periods={PERIODS.map((k) => ({ key: k, label: t(periodLabel[k]) }))} onPeriod={setPeriod}
              loading={loading} net={net} formatMoney={formatMoney} hidden={hidden} onToggleHidden={toggleHidden}
              change={change} code={wallet?.publicId || earnerCode(wallet?.id)} trips={trips.length} avg={avg} split={split}
              labels={{
                eyebrow, take: t('earningsKit.takeHome'), show: t('wallet.showBalance'), hide: t('wallet.hideBalance'), hidden: t('wallet.balanceHidden'),
                trips: t('earningsKit.trips'), avg: t('earningsKit.avgTrip'), vs: prevLabel ? t('earningsKit.vs', { period: prevLabel }) : '',
                deltaNew: t('earningsKit.deltaNew'), fare: t('earningsKit.fare'), fee: t('earningsKit.fee'), keep: t('earningsKit.keep'),
                splitTitle: t('earningsKit.splitTitle'), secure: t('wallet.secure'),
              }}
            />

            <View style={st.gap}>
              <SpendWeek week={week} best={week.best} theme={theme} color={role.accent} formatMoney={formatMoney} hidden={hidden} labels={weekLabels} />
            </View>

            <OrgEarningsCard theme={theme} accent={role.accent} />

            <View style={st.tripsHead}>
              <Text style={[st.kicker, { color: theme.hint }]}>{t('earningsKit.tripsTitle')}</Text>
            </View>
            <TripList
              sections={hidden ? sections.map((s) => ({ ...s, net: 0, items: s.items.map((x) => ({ ...x, net: 0, fee: 0, gross: 0 })) })) : sections}
              theme={theme} role={role} formatMoney={hidden ? () => '••••' : formatMoney} locale={locale}
              labels={{
                today: t('wallet.today'), yesterday: t('wallet.yesterday'), empty: t('earningsKit.noTrips'), trip: t('earningsKit.trip'),
                fleet: t('earningsKit.paidToFleet'), split: (g, f) => t('earningsKit.tripSplit', { fare: g, fee: f }),
              }}
            />
            {trips.length > shown ? (
              <TouchableOpacity
                style={[st.more, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]}
                onPress={() => setShown((n) => n + PAGE)} activeOpacity={0.8} accessibilityRole="button"
              >
                <Text style={[st.moreTxt, { color: role.accent }]}>{t('earningsKit.showMore')}</Text>
              </TouchableOpacity>
            ) : null}

            <View style={st.gapTop}>
              <CashOutCard
                theme={theme} role={role} balance={num(wallet?.balance ?? data?.walletBalance)} formatMoney={formatMoney} hidden={hidden}
                actions={cashActions} txns={txns} locale={locale} statusLabel={statusLabel}
                onSeeAll={() => navigation.navigate('TransactionHistory')}
                labels={{ title: t('earningsKit.cashOutTitle'), sub: t('earningsKit.cashOutSub'), activity: t('earningsKit.walletActivity'), seeAll: t('wallet.seeAll'), wallet: t('wallet.myWallet') }}
              />
            </View>

            <View style={st.gapTop}>
              <PayRecharge navigation={navigation} theme={theme} />
            </View>

            {footer}
          </Animated.View>
        </AnimatedRN.ScrollView>
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1 },
  back: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  eyebrow: { fontSize: 9, fontWeight: '800', letterSpacing: 3, marginBottom: 2 },
  title: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  scroll: { paddingHorizontal: 20, paddingTop: 16 },
  gap: { marginTop: 14, marginBottom: 2 },
  gapTop: { marginTop: 10 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 14 },
  bannerTxt: { flex: 1, fontSize: 12.5 },
  bannerBtn: { fontSize: 12.5, fontWeight: '800' },
  tripsHead: { marginTop: 18, marginBottom: 10, paddingHorizontal: 4 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  more: { alignItems: 'center', paddingVertical: 12, borderWidth: 1, borderRadius: 14, marginBottom: 6 },
  moreTxt: { fontSize: 12.5, fontWeight: '800' },
});
