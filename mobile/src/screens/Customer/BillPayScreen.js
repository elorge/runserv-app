// mobile/src/screens/Customer/BillPayScreen.js
//
// Pay airtime, data, electricity, cable TV ... from the wallet. One screen, four steps that open as you go:
//   provider -> option (plan / bouquet) -> number (verified when it can be) -> amount -> Pay
// then a receipt that follows the order until it settles (a failed order is refunded by the backend, and says so).
// Provider-free: the app only knows categories, providers like "MTN", options and orders - never which company fulfils them.
// Rules (labels, can-pay, idempotency key, polling rhythm) live in utils/billFlow.js and are unit-tested.
import { withTxnPin } from '../../utils/pinFlow';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, StatusBar, ActivityIndicator, Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { useCurrency } from '../../context/CurrencyContext';
import { walletAPI, billsAPI } from '../../services/api';
import { BILL_CATEGORIES } from '../../utils/billsCatalog';
import {
  arrangeBillers, SEARCH_FROM, customerLabelKey, cleanCustomer, customerOk, isPhoneCategory, chargeFor, payState, newIdemKey, requestSig, isTerminal, nextPollDelay,
} from '../../utils/billFlow';

const TITLE_KEY = {
  AIRTIME: 'wallet.billAirtime', DATA: 'wallet.billData', ELECTRICITY: 'wallet.billElectricity',
  CABLE_TV: 'wallet.billCableTv', INTERNET: 'wallet.billInternet', EDUCATION: 'wallet.billEducation',
};
const QUICK = { AIRTIME: [100, 200, 500, 1000, 2000], default: [1000, 2000, 5000, 10000, 20000] };
const msg = (e, fallback) => (e && typeof e.message === 'string' && e.message) || fallback;

export default function BillPayScreen({ navigation, route }) {
  const { theme, mode } = useTheme();
  const { formatMoney } = useCurrency();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabH = useBottomTabBarHeight(); // the floating tab bar sits over this screen: keep the pinned button above it
  const category = String(route?.params?.category || 'AIRTIME').toUpperCase();
  const meta = BILL_CATEGORIES.find((c) => c.id === category) || BILL_CATEGORIES[0];
  const accent = meta.tint;
  const good = mode === 'dark' ? '#34D399' : '#047857';
  const bad = mode === 'dark' ? '#F87171' : '#B91C1C';

  const [billers, setBillers] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [billerId, setBillerId] = useState(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState(null);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemId, setItemId] = useState(null);
  const [customer, setCustomer] = useState('');
  const [typed, setTyped] = useState('');
  const [verify, setVerify] = useState({ state: 'idle', name: null });
  const [balance, setBalance] = useState(null);
  const [limits, setLimits] = useState({ min: 50, max: 100000 });
  const [fees, setFees] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [order, setOrder] = useState(null);

  const tRef = useRef(t);
  tRef.current = t; // effects below read the latest translator without re-running when it changes identity
  const keyRef = useRef({ sig: null, key: null });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // ── load providers + wallet + limits ──
  const loadStart = useCallback(async () => {
    setLoadError(null); setBillers(null);
    const [b, w, c] = await Promise.allSettled([billsAPI.getItems(category), walletAPI.getWallet(), billsAPI.getCatalog()]);
    if (!alive.current) return;
    if (w.status === 'fulfilled') setBalance(Number(w.value?.data?.wallet?.balance ?? w.value?.data?.balance ?? 0));
    if (c.status === 'fulfilled') {
      if (c.value?.data?.limits) setLimits(c.value.data.limits);
      setFees(c.value?.data?.fees ?? {});
    }
    if (b.status === 'fulfilled') {
      const list = b.value?.data?.items ?? [];
      setBillers(list);
      if (list.length === 1) setBillerId(list[0].id);
    } else { setBillers([]); setLoadError(msg(b.reason, tRef.current('billPay.loadError'))); }
  }, [category]);
  useEffect(() => { loadStart(); }, [loadStart]);

  // ── options of the chosen provider ──
  useEffect(() => {
    if (!billerId) return undefined;
    let cancelled = false;
    setItems(null); setItemId(null); setItemsLoading(true); setVerify({ state: 'idle', name: null });
    billsAPI.getBillerItems(category, billerId)
      .then((r) => {
        if (cancelled) return;
        const list = r?.data?.items ?? [];
        setItems(list);
        if (list.length === 1) setItemId(list[0].id);
      })
      .catch((e) => { if (!cancelled) { setItems([]); setError(msg(e, tRef.current('billPay.loadError'))); } })
      .finally(() => { if (!cancelled) setItemsLoading(false); });
    return () => { cancelled = true; };
  }, [billerId, category]);

  const shownBillers = useMemo(() => arrangeBillers(billers, query), [billers, query]);
  const item = useMemo(() => (items || []).find((i) => i.id === itemId) || null, [items, itemId]);

  // ── verify the number / meter / smartcard (when the provider can) ──
  useEffect(() => {
    setVerify({ state: 'idle', name: null });
    if (!item?.resolvable || !customerOk(customer) || cleanCustomer(customer).length < 6) return undefined;
    let cancelled = false;
    setVerify({ state: 'checking', name: null });
    const id = setTimeout(() => {
      billsAPI.validate({ category, itemId: item.id, customerRef: cleanCustomer(customer) })
        .then((r) => { if (!cancelled) setVerify({ state: r?.data?.customerName ? 'ok' : 'fail', name: r?.data?.customerName || null }); })
        .catch(() => { if (!cancelled) setVerify({ state: 'fail', name: null }); });
    }, 600);
    return () => { cancelled = true; clearTimeout(id); };
  }, [customer, item, category]);

  const needsVerify = !!item?.resolvable;
  const pay = payState({ item, customer, typed, balance, limits, needsVerify, verified: verify.state === 'ok', feeRule: fees[category] });
  const amount = chargeFor(item, typed);

  // ── submit (one Idempotency-Key per unchanged request) ──
  const submit = async () => {
    if (!pay.ok || submitting) return;
    Keyboard.dismiss(); setError(null); setSubmitting(true);
    const sig = requestSig({ category, itemId: item.id, customer, amount });
    if (keyRef.current.sig !== sig) keyRef.current = { sig, key: newIdemKey() };
    try {
      const r = await withTxnPin((txnPin) => billsAPI.pay({ category, itemId: item.id, customerRef: cleanCustomer(customer), amount, expectedTotal: pay.total, txnPin }, keyRef.current.key));
      if (alive.current) setOrder(r?.data ?? null);
    } catch (e) {
      if (e?.cancelled) { /* closed the PIN prompt */ }
      else if (alive.current) {
        if (e?.status === 409) { setError(t('billPay.priceChanged')); loadStart(); } // the fee changed since the customer looked: show the new total
        else setError(msg(e, t('billPay.payError')));
      }
    } finally { if (alive.current) setSubmitting(false); }
  };

  // ── follow an open order until it settles ──
  const orderId = order?.orderId;
  const status = order?.status;
  useEffect(() => {
    if (!orderId || isTerminal(status)) return undefined;
    let attempt = 0; let timer; let stopped = false;
    const tick = async () => {
      const wait = nextPollDelay(attempt);
      if (wait == null || stopped) return;
      timer = setTimeout(async () => {
        attempt += 1;
        try {
          const r = await billsAPI.getOrder(orderId);
          if (!stopped && alive.current && r?.data) setOrder(r.data);
          if (r?.data && isTerminal(r.data.status)) return;
        } catch { /* keep trying */ }
        tick();
      }, wait);
    };
    tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [orderId, status]);

  const reset = () => { setOrder(null); setError(null); keyRef.current = { sig: null, key: null }; };
  const title = t(TITLE_KEY[category] || 'wallet.payTitle');

  // ───────────────────────── receipt ─────────────────────────
  if (order) {
    const done = order.status === 'COMPLETED'; const failed = order.status === 'FAILED';
    const tone = done ? good : failed ? bad : accent;
    return (
      <View style={[st.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
        <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />
        <ScrollView contentContainerStyle={[st.resultScroll, { paddingBottom: tabH + 150 }]} showsVerticalScrollIndicator={false}>
          <View style={[st.ticket, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            <View style={st.resultTop}>
              <View style={[st.badge, { backgroundColor: tone + '22' }]}>
                {done || failed
                  ? <Ionicons name={done ? 'checkmark' : 'close'} size={34} color={tone} />
                  : <ActivityIndicator color={tone} size="large" />}
              </View>
              <Text style={[st.resultTitle, { color: theme.foreground }]}>
                {done ? t('billPay.successTitle') : failed ? t('billPay.failedTitle') : t('billPay.processingTitle')}
              </Text>
              <Text style={[st.resultBody, { color: theme.muted }]}>
                {done ? t('billPay.successBody', { label: order.label, customer: order.customerRef })
                  : failed ? (order.message || t('billPay.failedBody')) : t('billPay.processingBody')}
              </Text>
            </View>

            {done && order.token ? (
              <View style={[st.token, { backgroundColor: theme.pill, borderColor: theme.border }]}>
                <Text style={[st.kicker, { color: theme.hint }]}>{t('billPay.tokenTitle')}</Text>
                <Text selectable style={[st.tokenTxt, { color: theme.foreground }]}>{order.token}</Text>
                <Text style={[st.hint, { color: theme.hint }]}>{t('billPay.tokenHint')}</Text>
              </View>
            ) : null}

            <View style={st.perf}>
              <View style={[st.notch, { left: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
              <View style={[st.perfLine, { borderColor: theme.border }]} />
              <View style={[st.notch, { right: -12, backgroundColor: theme.background, borderColor: theme.border }]} />
            </View>

            <View style={st.rows}>
              <Row k={t('billPay.receipt')} v={order.label} theme={theme} />
              {order.fee > 0 ? <Row k={t('billPay.billAmount')} v={formatMoney(order.amount, { decimals: 2 })} theme={theme} /> : null}
              {order.fee > 0 ? <Row k={t('billPay.serviceFee')} v={formatMoney(order.fee, { decimals: 2 })} theme={theme} /> : null}
              <Row k={t('billPay.total')} v={formatMoney(order.total ?? order.amount, { decimals: 2 })} theme={theme} strong />
              <Row k={t('billPay.reference')} v={order.reference} theme={theme} selectable />
            </View>
          </View>
          {!done && !failed ? <Text style={[st.hint, { color: theme.hint, textAlign: 'center', marginTop: 14 }]}>{t('billPay.pendingLong')}</Text> : null}
        </ScrollView>

        <View style={[st.footer, { bottom: tabH, paddingBottom: 12, borderTopColor: theme.border, backgroundColor: theme.background }]}>
          {failed ? (
            <TouchableOpacity style={[st.btnGhost, { borderColor: theme.border, backgroundColor: theme.backgroundAlt }]} onPress={reset} activeOpacity={0.85}>
              <Text style={[st.btnGhostTxt, { color: theme.foreground }]}>{t('billPay.tryAgain')}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[st.btn, { backgroundColor: accent }]} onPress={() => navigation.goBack()} activeOpacity={0.9} accessibilityRole="button">
            <Text style={st.btnTxt}>{t('walletTopUp.done')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ───────────────────────── form ─────────────────────────
  const showItems = items && items.length > 1;
  const quick = QUICK[category] || QUICK.default;
  const reason = pay.reason;
  const cta = pay.ok ? t('billPay.payBtn', { amount: formatMoney(pay.total) }) : t('billPay.payBtnIdle');

  return (
    <View style={[st.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <StatusBar barStyle={mode === 'dark' ? 'light-content' : 'dark-content'} backgroundColor={theme.background} />
      <View style={[st.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity style={[st.back, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={t('common.back', { defaultValue: 'Back' })}>
          <Ionicons name="arrow-back" size={18} color={theme.foreground} />
        </TouchableOpacity>
        <View style={[st.hIcon, { backgroundColor: accent + '22' }]}><Ionicons name={meta.icon} size={18} color={accent} /></View>
        <Text style={[st.title, { color: theme.foreground }]} numberOfLines={1}>{title}</Text>
        <View style={{ flex: 1 }} />
        {balance != null ? (
          <View style={[st.balPill, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            <Ionicons name="wallet-outline" size={13} color={theme.hint} />
            <Text style={[st.balTxt, { color: theme.foreground }]} numberOfLines={1}>{formatMoney(balance)}</Text>
          </View>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={[st.scroll, { paddingBottom: 150 + tabH }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* 1 · provider */}
        <Text style={[st.kicker, { color: theme.hint }]}>{t('billPay.chooseProvider')}</Text>
        {billers === null ? (
          <ActivityIndicator color={accent} style={st.loader} />
        ) : billers.length === 0 ? (
          <View style={[st.note, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            <Ionicons name="cloud-offline-outline" size={18} color={theme.hint} />
            <Text style={[st.noteTxt, { color: theme.muted }]}>{loadError || t('billPay.empty')}</Text>
            <TouchableOpacity onPress={loadStart} accessibilityRole="button"><Text style={[st.link, { color: accent }]}>{t('wallet.retry')}</Text></TouchableOpacity>
          </View>
        ) : (
          <>
          {billers.length > SEARCH_FROM ? (
            <View style={[st.search, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              <Ionicons name="search" size={16} color={theme.hint} />
              <TextInput
                value={query} onChangeText={setQuery} placeholder={t('billPay.search')} placeholderTextColor={theme.hint}
                style={[st.searchInput, { color: theme.foreground }]} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
                accessibilityLabel={t('billPay.search')}
              />
              {query ? <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button"><Ionicons name="close-circle" size={17} color={theme.hint} /></TouchableOpacity> : null}
            </View>
          ) : null}
          {shownBillers.length === 0 ? <Text style={[st.hint, { color: theme.hint, paddingVertical: 14 }]}>{t('billPay.noMatch')}</Text> : null}
          <View style={st.grid}>
            {shownBillers.map((b) => {
              const on = b.id === billerId;
              return (
                <TouchableOpacity
                  key={b.id} onPress={() => { setBillerId(b.id); setError(null); }} activeOpacity={0.85}
                  style={[st.biller, { backgroundColor: on ? accent + '1F' : theme.backgroundAlt, borderColor: on ? accent : theme.border }]}
                  accessibilityRole="button" accessibilityState={{ selected: on }}
                >
                  <View style={[st.dot, { backgroundColor: on ? accent : theme.pill }]}>
                    <Text style={[st.dotTxt, { color: on ? '#fff' : theme.muted }]}>{String(b.name || '?').trim().charAt(0).toUpperCase()}</Text>
                  </View>
                  <Text style={[st.billerTxt, { color: theme.foreground }]} numberOfLines={2}>{b.name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          </>
        )}

        {/* 2 · option */}
        {billerId && itemsLoading ? <ActivityIndicator color={accent} style={st.loader} /> : null}
        {showItems ? (
          <>
            <Text style={[st.kicker, st.section, { color: theme.hint }]}>{t('billPay.chooseOption')}</Text>
            <View style={[st.list, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              {items.map((i, idx) => {
                const on = i.id === itemId;
                return (
                  <TouchableOpacity
                    key={i.id} onPress={() => { setItemId(i.id); setError(null); }} activeOpacity={0.85}
                    style={[st.opt, idx < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border }]}
                    accessibilityRole="button" accessibilityState={{ selected: on }}
                  >
                    <View style={[st.radio, { borderColor: on ? accent : theme.border }]}>{on ? <View style={[st.radioDot, { backgroundColor: accent }]} /> : null}</View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[st.optName, { color: theme.foreground }]} numberOfLines={2}>{i.name}</Text>
                      {i.validity ? <Text style={[st.hint, { color: theme.hint }]} numberOfLines={1}>{i.validity}</Text> : null}
                    </View>
                    {i.fixedAmount ? <Text style={[st.optPrice, { color: theme.foreground }]}>{formatMoney(i.amount)}</Text> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        ) : null}

        {/* 3 · number */}
        {item ? (
          <>
            <Text style={[st.kicker, st.section, { color: theme.hint }]}>{t(customerLabelKey(category, item)).toUpperCase()}</Text>
            <View style={[st.inputWrap, { backgroundColor: theme.backgroundAlt, borderColor: verify.state === 'fail' ? bad : verify.state === 'ok' ? good : theme.border }]}>
              <TextInput
                value={customer} onChangeText={(v) => { setCustomer(v); setError(null); }}
                placeholder={t(customerLabelKey(category, item))} placeholderTextColor={theme.hint}
                keyboardType={isPhoneCategory(category) ? 'phone-pad' : 'number-pad'} autoCapitalize="none" autoCorrect={false}
                style={[st.input, { color: theme.foreground }]} maxLength={30} accessibilityLabel={t(customerLabelKey(category, item))}
              />
              {verify.state === 'checking' ? <ActivityIndicator size="small" color={accent} /> : null}
              {verify.state === 'ok' ? <Ionicons name="checkmark-circle" size={20} color={good} /> : null}
              {verify.state === 'fail' ? <Ionicons name="alert-circle" size={20} color={bad} /> : null}
            </View>
            {verify.state === 'ok' ? <Text style={[st.verified, { color: good }]} numberOfLines={2}>{t('billPay.verifiedAs', { name: verify.name })}</Text> : null}
            {verify.state === 'fail' ? <Text style={[st.verified, { color: bad }]}>{t('billPay.verifyFail')}</Text> : null}
          </>
        ) : null}

        {/* 4 · amount */}
        {item && !item.fixedAmount ? (
          <>
            <Text style={[st.kicker, st.section, { color: theme.hint }]}>{t('billPay.amountLabel')}</Text>
            <View style={[st.inputWrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
              <TextInput
                value={typed} onChangeText={(v) => { setTyped(v.replace(/[^0-9.]/g, '')); setError(null); }}
                placeholder="0" placeholderTextColor={theme.hint} keyboardType="decimal-pad"
                style={[st.input, st.amountInput, { color: theme.foreground }]} maxLength={9} accessibilityLabel={t('billPay.amountLabel')}
              />
            </View>
            <View style={st.chips}>
              {quick.map((q) => (
                <TouchableOpacity key={q} onPress={() => setTyped(String(q))} activeOpacity={0.85}
                  style={[st.chip, { backgroundColor: String(q) === typed ? accent + '22' : theme.backgroundAlt, borderColor: String(q) === typed ? accent : theme.border }]}>
                  <Text style={[st.chipTxt, { color: theme.foreground }]}>{formatMoney(q)}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[st.hint, { color: reason === 'range' ? bad : theme.hint }]}>{t('billPay.amountRange', { min: formatMoney(limits.min), max: formatMoney(limits.max) })}</Text>
          </>
        ) : null}

        {pay.fee > 0 && pay.amount > 0 && !['item', 'customer', 'amount'].includes(reason) ? (
          <View style={[st.sum, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
            <Row k={t('billPay.billAmount')} v={formatMoney(pay.amount)} theme={theme} />
            <Row k={t('billPay.serviceFee')} v={formatMoney(pay.fee)} theme={theme} />
            <View style={[st.sumLine, { backgroundColor: theme.border }]} />
            <Row k={t('billPay.total')} v={formatMoney(pay.total)} theme={theme} strong />
          </View>
        ) : null}

        {error ? <View style={[st.note, { backgroundColor: bad + '14', borderColor: bad + '55', marginTop: 16 }]}><Ionicons name="alert-circle-outline" size={18} color={bad} /><Text style={[st.noteTxt, { color: bad }]}>{error}</Text></View> : null}
      </ScrollView>

      <View style={[st.footer, { bottom: tabH, paddingBottom: 12, borderTopColor: theme.border, backgroundColor: theme.background }]}>
        {reason === 'funds' ? (
          <TouchableOpacity style={st.fundsRow} onPress={() => navigation.navigate('WalletTopUp')} accessibilityRole="button">
            <Ionicons name="add-circle-outline" size={16} color={accent} />
            <Text style={[st.fundsTxt, { color: theme.foreground }]}>{t('billPay.funds')} · </Text>
            <Text style={[st.link, { color: accent }]}>{t('wallet.topUp')}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={[st.hint, { color: theme.hint, textAlign: 'center', marginBottom: 8 }]}>{t('billPay.fromWallet')}</Text>
        )}
        <TouchableOpacity
          style={[st.btn, { backgroundColor: pay.ok ? accent : theme.pill }]} onPress={submit} disabled={!pay.ok || submitting} activeOpacity={0.9}
          accessibilityRole="button" accessibilityState={{ disabled: !pay.ok || submitting }}
        >
          {submitting ? <ActivityIndicator color="#fff" /> : <Text style={[st.btnTxt, !pay.ok && { color: theme.hint }]}>{cta}</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function Row({ k, v, theme, strong, selectable }) {
  return (
    <View style={st.row}>
      <Text style={[st.rowK, { color: theme.hint }]}>{k}</Text>
      <Text selectable={selectable} style={[st.rowV, { color: theme.foreground, fontWeight: strong ? '900' : '700' }]} numberOfLines={2}>{v}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  back: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '900', letterSpacing: -0.2, flexShrink: 1 },
  balPill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, maxWidth: 140 },
  balTxt: { fontSize: 12, fontWeight: '800' },
  scroll: { paddingHorizontal: 20, paddingTop: 18 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 2.5, marginBottom: 10 },
  section: { marginTop: 22 },
  loader: { marginVertical: 18 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, marginBottom: 12 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '600', paddingVertical: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  biller: { width: '31%', flexGrow: 1, minWidth: 96, borderWidth: 1.5, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 8 },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dotTxt: { fontSize: 16, fontWeight: '900' },
  billerTxt: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  list: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  optName: { fontSize: 13.5, fontWeight: '700' },
  optPrice: { fontSize: 13.5, fontWeight: '900' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '700', paddingVertical: 14 },
  amountInput: { fontSize: 24, fontWeight: '900' },
  verified: { fontSize: 13, fontWeight: '700', marginTop: 8, paddingHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 10 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipTxt: { fontSize: 12.5, fontWeight: '800' },
  hint: { fontSize: 11.5, lineHeight: 16 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
  noteTxt: { flex: 1, fontSize: 12.5 },
  link: { fontSize: 12.5, fontWeight: '800' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, gap: 8 },
  fundsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 8 },
  fundsTxt: { fontSize: 12.5, fontWeight: '700' },
  btn: { borderRadius: 16, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' },
  btnTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  btnGhost: { borderRadius: 16, paddingVertical: 15, alignItems: 'center', borderWidth: 1 },
  btnGhostTxt: { fontSize: 15, fontWeight: '800' },

  sum: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 10, marginTop: 20 },
  sumLine: { height: 1 },
  resultScroll: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 120 },
  ticket: { borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  resultTop: { alignItems: 'center', paddingHorizontal: 22, paddingTop: 30, paddingBottom: 22 },
  badge: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  resultTitle: { fontSize: 22, fontWeight: '900', letterSpacing: -0.3, textAlign: 'center' },
  resultBody: { fontSize: 13.5, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  token: { marginHorizontal: 18, marginBottom: 18, borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center', gap: 8 },
  tokenTxt: { fontSize: 20, fontWeight: '900', letterSpacing: 2, textAlign: 'center' },
  perf: { height: 24, justifyContent: 'center' },
  perfLine: { marginHorizontal: 18, borderTopWidth: 1.5, borderStyle: 'dashed' },
  notch: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, borderWidth: 1 },
  rows: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 18, gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 },
  rowK: { fontSize: 12, fontWeight: '700' },
  rowV: { fontSize: 13, flexShrink: 1, textAlign: 'right' },
});
