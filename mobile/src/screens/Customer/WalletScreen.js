// mobile/src/screens/Customer/WalletScreen.js
//
// The wallet, redesigned as a "Wallet Pass" in the same boarding-pass family as the Driver / Courier passes:
//   1. Pass      – balance (hide/show), this month's money in / out, and Add money · Send · Withdraw · History
//   2. Pay & recharge – airtime, data, electricity, TV … (tiles switch on by themselves when the backend serves a catalog)
//   3. Last 7 days    – what left the wallet each day
//   4. Activity       – day-grouped feed with filters
//
// Provider-neutral by construction: nothing on this screen names the company that moves the money, and the money
// plumbing (top-up rails, bill fulfilment) lives behind services/paymentGateway.js and the backend.
import { HeaderBackdrop, headerBox, onHeader } from '../../components/ui/RunservKit';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, StatusBar, Animated, Platform,
  RefreshControl, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { walletAPI, billsAPI } from '../../services/api';
import WalletPass from '../../components/wallet/WalletPass';
import SpendWeek from '../../components/wallet/SpendWeek';
import ActivityList from '../../components/wallet/ActivityList';
import { BillTiles, SoonSheet } from '../../components/wallet/BillTiles';
import { BILL_CATEGORIES, BILL_SCREEN, parseCatalog, hasRoute } from '../../utils/billsCatalog';
import { weekSpend, monthFlow, groupByDay, passCode, summaryRange, weekFromSummary } from '../../utils/walletInsights';
import { contentBottomPad } from '../../utils/layoutInsets';

const HIDE_KEY = 'wallet.balanceHidden';

// Underlying filter values stay stable English identifiers (they are compared with transaction.type from the backend);
// only the label is translated.
const FILTERS = ['ALL', 'CREDIT', 'DEBIT', 'WITHDRAWAL'];
const FILTER_LABEL_KEYS = {
  ALL: 'wallet.filterAll', CREDIT: 'wallet.filterCredit', DEBIT: 'wallet.filterDebit', WITHDRAWAL: 'wallet.filterWithdrawal',
};
const BILL_LABEL_KEYS = {
  AIRTIME: 'wallet.billAirtime', DATA: 'wallet.billData', ELECTRICITY: 'wallet.billElectricity',
  CABLE_TV: 'wallet.billCableTv', INTERNET: 'wallet.billInternet', EDUCATION: 'wallet.billEducation',
};

export default function WalletScreen({ navigation }) {
  const { theme, mode } = useTheme();
  const { formatMoney, locale } = useCurrency();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const [wallet, setWallet] = useState(null);
  const [txns, setTxns] = useState([]);
  const [summary, setSummary] = useState(null);   // exact server totals; null on an older backend -> computed from loaded rows
  const [catalog, setCatalog] = useState({ enabled: false, categories: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [hidden, setHidden] = useState(false);
  const [soon, setSoon] = useState(null);
  const [showSavings, setShowSavings] = useState(false);   // hidden until savings is open or the person has a pot
  useFocusEffect(useCallback(() => {
    walletAPI.savings().then((r) => setShowSavings(!!(r.data?.enabled || r.data?.pots?.length))).catch(() => {});
  }, []));
  const enter = useRef(new Animated.Value(0)).current;

  // Same bounded scroll area the screen always had, so the tab bar and Android nav bar never cover the bottom.
  const TAB_H = 54;
  const EXTRA_BOTTOM = Platform.OS === 'android' ? 16 : 0;
  const HEADER_H = insets.top + 50;
  const tabClear = contentBottomPad(insets, 24); // content scrolls under the floating tab bar and clears it
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 480, useNativeDriver: true }).start();
    AsyncStorage.getItem(HIDE_KEY).then((v) => { if (v === '1') setHidden(true); }).catch(() => {});
  }, [enter]);

  const toggleHidden = useCallback(() => {
    setHidden((h) => {
      AsyncStorage.setItem(HIDE_KEY, h ? '0' : '1').catch(() => {});
      return !h;
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const [w, tx] = await Promise.all([walletAPI.getWallet(), walletAPI.getTransactions({ limit: 100 })]);
      setWallet(w?.data?.wallet ? { ...w.data.wallet, publicId: w.data.publicId || null } : null);
      setTxns(tx?.data?.transactions ?? []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // Exact month totals + last-7-days spend, aggregated by the server. Any failure (e.g. an older backend) falls back
    // to figures computed from the loaded transactions.
    walletAPI.getSummary(summaryRange()).then((r) => setSummary(r?.data ?? null)).catch(() => setSummary(null));
    // 404 / network error simply means "bill payments are not live yet".
    billsAPI.getCatalog().then((r) => setCatalog(parseCatalog(r))).catch(() => setCatalog({ enabled: false, categories: [] }));
  }, []);

  // Re-fetch each time the screen regains focus so a top-up that landed while the user was elsewhere shows up.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const now = useMemo(() => new Date(), [txns]); // eslint-disable-line react-hooks/exhaustive-deps
  const week = useMemo(() => (summary?.week ? weekFromSummary(summary.week, now) : weekSpend(txns, now)), [summary, txns, now]);
  const flow = useMemo(() => (summary?.month ? summary.month : monthFlow(txns, now)), [summary, txns, now]);
  const filtered = useMemo(() => (filter === 'ALL' ? txns : txns.filter((x) => x.type === filter)), [txns, filter]);
  const sections = useMemo(() => groupByDay(filtered.slice(0, 40), now), [filtered, now]);

  const dayLabel = (s) => (s.kind === 'today' ? t('wallet.today') : s.kind === 'yesterday' ? t('wallet.yesterday')
    : s.date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }));

  const billItems = BILL_CATEGORIES.map((c) => ({
    ...c, label: t(BILL_LABEL_KEYS[c.id]),
    live: catalog.categories.includes(c.id) && hasRoute(navigation),
  }));
  const onBill = (item) => (item.live ? navigation.navigate(BILL_SCREEN, { category: item.id }) : setSoon(item));

  const actions = [
    { key: 'add', icon: 'add', label: t('wallet.topUp'), primary: true, onPress: () => navigation.navigate('WalletTopUp') },
    { key: 'send', icon: 'paper-plane-outline', label: t('wallet.transfer'), onPress: () => navigation.navigate('Transfer') },
    { key: 'out', icon: 'arrow-up-outline', label: t('wallet.withdraw'), onPress: () => navigation.navigate('Withdraw') },
    ...(showSavings ? [{ key: 'save', icon: 'lock-closed-outline', label: 'Savings', onPress: () => navigation.navigate('Savings') }] : []),
    { key: 'hist', icon: 'time-outline', label: t('tabs.history'), onPress: () => navigation.navigate('TransactionHistory') },
  ];

  const month = now.toLocaleDateString(locale, { month: 'short' });
  const weekLabels = {
    title: t('wallet.weekTitle'),
    total: (amount) => t('wallet.weekTotal', { amount }),
    spentOn: (day, amount) => t('wallet.weekSpentOn', { day, amount }),
    empty: t('wallet.weekEmpty'),
    dayLetter: (d) => d.toLocaleDateString(locale, { weekday: 'narrow' }),
    dayName: (d) => d.toLocaleDateString(locale, { weekday: 'short' }),
  };

  return (
    <View style={[s.root, { backgroundColor: theme.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <View style={[s.header, { paddingTop: insets.top, height: HEADER_H, backgroundColor: theme.background, borderBottomColor: theme.border, ...headerBox(),}]}>
        <HeaderBackdrop />
        <TouchableOpacity
          style={[s.iconBtn, onHeader.btn]}
          onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
        >
          <Ionicons name="arrow-back" size={18} color={onHeader.text} />
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: onHeader.text }]}>{t('wallet.myWallet')}</Text>
        <TouchableOpacity
          style={[s.iconBtn, onHeader.btn]}
          onPress={() => navigation.navigate('TransactionHistory')} activeOpacity={0.8}
          accessibilityRole="button" accessibilityLabel={t('tabs.history')}
        >
          <Ionicons name="time-outline" size={16} color={onHeader.text} />
        </TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingBottom: tabClear }]} showsVerticalScrollIndicator={false} bounces overScrollMode="always"
          refreshControl={(
            <RefreshControl
              refreshing={refreshing} tintColor={theme.accent} colors={[theme.accent]}
              onRefresh={() => { setRefreshing(true); load(); }}
            />
          )}
        >
          <Animated.View style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>

            {failed && (
              <TouchableOpacity
                onPress={() => { setLoading(true); load(); }} activeOpacity={0.85} accessibilityRole="button"
                style={[s.banner, { backgroundColor: '#E0555514', borderColor: '#E0555555' }]}
              >
                <Ionicons name="cloud-offline-outline" size={16} color="#E05555" />
                <Text style={[s.bannerTxt, { color: theme.foreground }]}>{t('wallet.loadError')}</Text>
                <Text style={[s.bannerAct, { color: '#E05555' }]}>{t('wallet.retry')}</Text>
              </TouchableOpacity>
            )}

            <WalletPass
              theme={theme} loading={loading} balance={wallet?.balance ?? 0} currency={wallet?.currency ?? 'NGN'}
              formatMoney={formatMoney} hidden={hidden} onToggleHidden={toggleHidden}
              code={wallet?.publicId || passCode(wallet?.id)} flow={flow} actions={actions}
              labels={{
                brand: t('wallet.brand'), balance: t('wallet.availableBalance'),
                show: t('wallet.showBalance'), hide: t('wallet.hideBalance'), hidden: t('wallet.balanceHidden'),
                in: `${t('wallet.flowIn')} · ${month}`, out: `${t('wallet.flowOut')} · ${month}`,
                secure: t('wallet.secure'),
              }}
            />

            <Text style={[s.kicker, { color: theme.hint }]}>{t('wallet.payTitle')}</Text>
            <BillTiles items={billItems} theme={theme} onPress={onBill} soonLabel={t('wallet.soon')} />

            <View style={s.weekWrap}>
              <SpendWeek week={week} theme={theme} color={theme.accent} formatMoney={formatMoney} hidden={hidden} labels={weekLabels} />
            </View>

            <View style={s.actHead}>
              <Text style={[s.kickerInline, { color: theme.hint }]}>{t('wallet.recentTransactions')}</Text>
              <TouchableOpacity onPress={() => navigation.navigate('TransactionHistory')} activeOpacity={0.7} accessibilityRole="button">
                <Text style={[s.seeAll, { color: theme.accent }]}>{t('wallet.seeAll')}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={s.filterRow}>
              {FILTERS.map((f) => {
                const active = filter === f;
                return (
                  <TouchableOpacity
                    key={f} onPress={() => setFilter(f)} activeOpacity={0.75}
                    accessibilityRole="button" accessibilityState={{ selected: active }}
                    style={[s.filterTab, { backgroundColor: active ? theme.accent + '1F' : 'transparent', borderColor: active ? theme.accent : theme.border }]}
                  >
                    <Text style={[s.filterTxt, { color: active ? theme.accent : theme.hint }]}>{t(FILTER_LABEL_KEYS[f])}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loading ? (
              <View style={[s.skelCard, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={s.skelRow}>
                    <View style={[s.skelIcon, { backgroundColor: theme.pill }]} />
                    <View style={{ flex: 1, gap: 8 }}>
                      <View style={[s.skelLine, { width: '62%', backgroundColor: theme.pill }]} />
                      <View style={[s.skelLine, { width: '34%', height: 8, backgroundColor: theme.pill }]} />
                    </View>
                    <View style={[s.skelLine, { width: 64, backgroundColor: theme.pill }]} />
                  </View>
                ))}
              </View>
            ) : sections.length === 0 ? (
              <View style={[s.empty, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
                <View style={[s.emptyIcon, { backgroundColor: theme.pill }]}>
                  <Ionicons name="wallet-outline" size={26} color={theme.hint} />
                </View>
                <Text style={[s.emptyTxt, { color: theme.foreground }]}>{t('wallet.noTransactionsYet')}</Text>
                <Text style={[s.emptyHint, { color: theme.muted }]}>{t('wallet.topUpToGetStarted')}</Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('WalletTopUp')} activeOpacity={0.88} accessibilityRole="button"
                  style={[s.emptyCta, { backgroundColor: theme.accent, shadowColor: theme.accent }]}
                >
                  <Ionicons name="add" size={18} color={theme.accentFg} />
                  <Text style={[s.emptyCtaTxt, { color: theme.accentFg }]}>{t('wallet.topUp')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <ActivityList
                  sections={sections} theme={theme} mode={mode} formatMoney={formatMoney} locale={locale}
                  t={t} hidden={hidden} dayLabel={dayLabel}
                />
                <TouchableOpacity
                  style={[s.historyLink, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]}
                  onPress={() => navigation.navigate('TransactionHistory')} activeOpacity={0.8} accessibilityRole="button"
                >
                  <Ionicons name="calendar-outline" size={15} color={theme.accent} />
                  <Text style={[s.historyLinkTxt, { color: theme.accent }]}>{t('ui.WalletScreen.viewFullHistoryWithDate')}</Text>
                  <Ionicons name="chevron-forward" size={14} color={theme.accent} />
                </TouchableOpacity>
              </>
            )}
          </Animated.View>
        </ScrollView>
      </View>

      <SoonSheet
        item={soon} onClose={() => setSoon(null)} theme={theme} winH={height} topInset={insets.top}
        title={soon ? t('wallet.soonTitle', { name: soon.label }) : ''} body={t('wallet.soonBody')} cta={t('walletTopUp.done')}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 10, borderBottomWidth: 1 },
  iconBtn: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  scroll: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 },

  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 14 },
  bannerTxt: { flex: 1, fontSize: 12.5, fontWeight: '600' },
  bannerAct: { fontSize: 12.5, fontWeight: '800' },

  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5, marginTop: 26, marginBottom: 12 },
  weekWrap: { marginTop: 26 },
  kickerInline: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5 },
  actHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12 },
  seeAll: { fontSize: 12, fontWeight: '800' },

  filterScroll: { marginBottom: 14, marginHorizontal: -20 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingVertical: 2 },
  filterTab: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7 },
  filterTxt: { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.4 },

  skelCard: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14 },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  skelIcon: { width: 42, height: 42, borderRadius: 14 },
  skelLine: { height: 11, borderRadius: 6 },

  empty: { borderWidth: 1, borderRadius: 22, alignItems: 'center', paddingVertical: 30, paddingHorizontal: 24 },
  emptyIcon: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTxt: { fontSize: 16, fontWeight: '800', marginBottom: 6 },
  emptyHint: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  emptyCta: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 46, paddingHorizontal: 22, borderRadius: 14, marginTop: 18, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  emptyCtaTxt: { fontSize: 14, fontWeight: '800' },

  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 14 },
  historyLinkTxt: { flex: 1, fontSize: 12.5, fontWeight: '700' },
});
