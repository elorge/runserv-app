// mobile/src/components/PaymentSelector.js
//
// Drop-in replacement for the inline PaymentSelector used in
// RequestRideScreen.js and RequestDeliveryScreen.js.
//
// Supports 4 payment methods:
//   CASH        — driver collects on arrival, no upfront charge
//   WALLET      — deducted from in-app balance at trip completion
//   PAYSTACK / FLUTTERWAVE — "Card / Bank / USSD", charged at booking. The customer sees ONE card option: which processor
//                            carries it is the backend's decision (services/paymentGateway.js) and is never displayed.
//   ORANGE_MONEY — a named mobile-money wallet, charged at booking
//
// Props:
//   value           {string}   — 'CASH' | 'WALLET' | 'PAYSTACK' | 'FLUTTERWAVE'
//   onChange        {fn}       — called with new method string
//   walletBalance   {number}   — current wallet balance (null = loading)
//   loadingWallet   {bool}
//   fare            {number}   — the fare/fee amount, used for insufficient-balance check
//   theme           {object}   — from useTheme()
//   accentColor     {string}
//
// Upfront payment flow (card / bank / USSD, or a mobile-money wallet):
//   The selector itself only records the chosen method.
//   The CALLER (RequestRideScreen / RequestDeliveryScreen) must call
//   handleCardPayment(method, fare) before submitting the ride/delivery request.
//   A helper hook `useCardPayment` is exported below to make this easy.

import React, { useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, Alert,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { startTopUp, confirmTopUp, openCheckout } from '../services/paymentGateway';
import { useCurrency } from '../context/CurrencyContext';
import { useCountryConfig } from '../context/CountryConfigContext';
import { useAuth } from '../context/AuthContext';

import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
// ── Orange Money logomark ─────────────────────────────────────────────────────
const OrangeMark = ({ size = 18, style }) => (
  <Svg width={size} height={size} viewBox="0 0 100 100" style={style}>
    <Path d="M0 0h100v100H0z" fill="#FF7900" />
    <Path d="M18 62h64v20H18z" fill="#fff" />
    <Path d="M30 20h12v30H30zM58 20h12v30H58z" fill="#fff" />
  </Svg>
);

// ── MTN MoMo (server-confirmed extra method) ────────────────────────────────
// Shown ONLY when the backend lists it in config.extraMethods (Admin enabled + every gate passed). Unlike the card methods it
// is paid AFTER the booking exists (the server takes the amount from the booking); the booking itself is stored as CASH until
// the payment completes, and the trip completion honours an already-completed MoMo payment.
const MomoMark = ({ size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 100 100">
    <Path d="M0 0h100v100H0z" fill="#FFCC00" />
    <Path d="M18 70V30h12l20 26 20-26h12v40H70V50L50 76 30 50v20z" fill="#111" />
  </Svg>
);
const MOMO_METHOD = { id: 'MTN_MOMO', label: 'MTN MoMo', sub: 'Approve on your phone', icon: null, Mark: MomoMark, color: '#E0A800', timing: 'Pay after booking' };

// ── Method config ─────────────────────────────────────────────────────────────
// This is the catalogue of everything the app CAN render. What a given user
// actually sees is decided server-side by their country's creditMethods —
// see useVisibleMethods() below.
const METHODS = [
  {
    id:     'CASH',
    label:  'Cash',
    sub:    'Pay driver on arrival',
    icon:   'cash-outline',
    color:  '#5DAA72',
    timing: 'Pay after trip',
  },
  {
    id:     'WALLET',
    label:  'Wallet',
    sub:    null, // balance injected at render
    icon:   'wallet-outline',
    color:  '#A78BFA',
    timing: 'Pay after trip',
  },
  {
    id:     'PAYSTACK',
    label:  'Pay online',
    sub:    'Card / Bank / USSD',
    icon:   'card-outline',
    color:  '#0092F5',
    timing: 'Pay now',
  },
  {
    id:     'FLUTTERWAVE',
    label:  'Pay online',
    sub:    'Card / Bank / USSD',
    icon:   'card-outline',
    color:  '#0092F5',
    timing: 'Pay now',
  },
  {
    id:     'ORANGE_MONEY',
    label:  'Orange Money',
    sub:    'Pay from your Orange wallet',
    icon:   null,
    Mark:   OrangeMark,
    color:  '#FF7900',
    timing: 'Pay now',
  },
];

const BY_ID = Object.fromEntries(METHODS.map(m => [m.id, m]));

// Methods that take the customer out to a hosted checkout and charge up
// front, as opposed to CASH/WALLET which settle at trip completion.
const UPFRONT = ['PAYSTACK', 'FLUTTERWAVE', 'ORANGE_MONEY'];
// Card processors are interchangeable to the customer, so a country that lists more than one still shows ONE card option.
const CARD_IDS = ['PAYSTACK', 'FLUTTERWAVE'];
const isCard = (id) => CARD_IDS.includes(id);
// Paid after the booking exists, so it sits with the pay-later options.

// ── PaymentSelector component ─────────────────────────────────────────────────
export const PaymentSelector = ({
  value,
  onChange,
  walletBalance,
  loadingWallet,
  fare,
  theme,
  accentColor,
  bankPayLater,            // { lines, lineId, onLineChange } — eligible bank pay-later lines from /pay-later/lines
}) => {
  const { t } = useTranslation();
  const { formatMoney } = useCurrency();
  const { creditMethods, defaultMethod, loading: loadingConfig, supportsExtra } = useCountryConfig();
  const momoOffered = !!supportsExtra?.('MTN_MOMO');
  // A driver/courier who books as a customer is shown as CUSTOMER in this app, but their real role is kept as accountRole.
  // Their wallet is also their working float (it must cover what they need to accept trips), so spending it here has a cost.
  const { user } = useAuth();
  const isEarnerAccount = ['DRIVER', 'DELIVERY_PARTNER'].includes(user?.accountRole || user?.role);

  // Only render what this user's country can actually settle. An Orange
  // market never sees a card option it cannot settle; Nigeria never sees Orange Money.
  let cardShown = false;
  const visible = creditMethods
    .map(id => BY_ID[id])
    .filter(Boolean)
    .filter((m) => {
      if (!isCard(m.id)) return true;
      if (cardShown) return false;
      cardShown = true;
      return true;
    });
  if (momoOffered) visible.push(MOMO_METHOD);
  const plLines = bankPayLater?.lines ?? [];
  const plLine  = plLines.find((l) => l.creditLineId === bankPayLater?.lineId) ?? plLines[0];
  if (plLine) {
    visible.push({
      id: 'BANK_PAY_LATER', label: `Pay later · ${plLine.bankName}`, color: '#7C5CFF', icon: 'time-outline',
      sub: `${plLine.available != null ? `${formatMoney(plLine.available)} available` : 'Bank pays now'}${plLine.feePercent != null ? ` · ${Number(plLine.feePercent)}% fee` : ''}`,
    });
  }

  const payLater = visible.filter(m => !UPFRONT.includes(m.id));
  const payNow   = visible.filter(m =>  UPFRONT.includes(m.id));

  // If the current selection isn't offered here (e.g. a user who changed
  // country, or a screen defaulting to 'PAYSTACK' in an Orange market),
  // move them to the country's own default rather than leaving the form in
  // a state that will fail at submit.
  useEffect(() => {
    if (loadingConfig || !visible.length) return;
    if (!creditMethods.includes(value) && !(value === 'MTN_MOMO' && momoOffered) && !(value === 'BANK_PAY_LATER' && plLines.length)) onChange(defaultMethod);
  }, [loadingConfig, creditMethods, value, defaultMethod, onChange, visible.length, momoOffered, plLines.length]);

  const walletInsufficient = value === 'WALLET' && walletBalance !== null && walletBalance < fare;
  const showFloatWarning   = value === 'WALLET' && isEarnerAccount && !loadingWallet;
  const leftAfter          = walletBalance !== null && fare > 0 ? Math.max(0, walletBalance - fare) : null;

  if (loadingConfig) {
    return (
      <View style={[ps.wrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border, alignItems: 'center' }]}>
        <ActivityIndicator size="small" color={theme.hint} />
      </View>
    );
  }

  const renderOption = (m) => {
    const selected = value === m.id || (isCard(m.id) && isCard(value));
    const isWallet = m.id === 'WALLET';
    const disabled = isWallet && walletBalance === null;
    const insuf    = isWallet && walletInsufficient;
    const borderClr = selected ? m.color : theme.border;
    const bgClr     = selected ? m.color + '14' : 'transparent';

    return (
      <TouchableOpacity
        key={m.id}
        style={[ps.option, { borderColor: borderClr, backgroundColor: bgClr, opacity: disabled ? 0.5 : 1 }]}
        onPress={() => !disabled && onChange(m.id)}
        activeOpacity={0.8}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled }}
        accessibilityLabel={m.label}
      >
        {m.Mark
          ? <m.Mark size={20} />
          : <Ionicons name={m.icon} size={18} color={selected ? m.color : theme.hint} />}

        <View style={{ flex: 1 }}>
          <Text style={[ps.optionTxt, { color: selected ? m.color : theme.foreground }]}>{m.label}</Text>
          {isWallet ? (
            loadingWallet
              ? <ActivityIndicator size="small" color={theme.hint} style={{ marginTop: 2, alignSelf: 'flex-start' }} />
              : <Text style={[ps.optionSub, { color: insuf ? '#E05555' : (selected ? m.color : theme.hint) }]}>
                  {insuf ? `Insufficient (${formatMoney(walletBalance)})` : formatMoney(walletBalance ?? 0)}
                </Text>
          ) : (
            <Text style={[ps.optionSub, { color: theme.hint }]} numberOfLines={1}>{m.sub}</Text>
          )}
        </View>

        {selected && !insuf && (
          <View style={[ps.check, { backgroundColor: m.color }]}>
            <Ionicons name="checkmark" size={10} color="#fff" />
          </View>
        )}
        {insuf && <Ionicons name="alert-circle" size={16} color="#E05555" />}
      </TouchableOpacity>
    );
  };

  // Two per row; an odd count leaves the last option full-width rather than
  // stranding a half-width card next to empty space.
  const rows = (list) => {
    const out = [];
    for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2));
    return out;
  };

  return (
    <View style={[ps.wrap, { backgroundColor: theme.backgroundAlt, borderColor: theme.border }]}>
      <Text style={[ps.label, { color: theme.hint }]}>{t('ui.PaymentSelector.paymentMethod')}</Text>

      {rows(payLater).map((row, i) => (
        <View style={ps.row} key={`later-${i}`}>{row.map(renderOption)}</View>
      ))}

      {payNow.length > 0 && (
        <View style={ps.dividerRow}>
          <View style={[ps.dividerLine, { backgroundColor: theme.border }]} />
          <Text style={[ps.dividerTxt, { color: theme.hint }]}>{t('ui.PaymentSelector.payNow')}</Text>
          <View style={[ps.dividerLine, { backgroundColor: theme.border }]} />
        </View>
      )}

      {rows(payNow).map((row, i) => (
        <View style={ps.row} key={`now-${i}`}>{row.map(renderOption)}</View>
      ))}

      {value === 'BANK_PAY_LATER' && plLine && (
        <View style={[ps.timingNote, { backgroundColor: '#7C5CFF' + '14', borderColor: '#7C5CFF' + '40' }]}>
          <Ionicons name="information-circle-outline" size={13} color="#7C5CFF" />
          <Text style={[ps.timingNoteTxt, { color: '#7C5CFF' }]}>
            {plLine.bankName} holds the fare when you book and pays for the trip. You repay {plLine.bankName} later{plLine.repayDays ? ` (within ${plLine.repayDays} days)` : ''}. Nothing to pay the driver.
          </Text>
        </View>
      )}
      {value === 'BANK_PAY_LATER' && plLines.length > 1 && (
        <View style={[ps.row, { marginTop: 8, flexWrap: 'wrap' }]}>
          {plLines.map((l) => (
            <TouchableOpacity key={l.creditLineId} onPress={() => bankPayLater.onLineChange?.(l.creditLineId)} accessibilityRole="radio"
              accessibilityState={{ selected: l.creditLineId === plLine.creditLineId }}
              style={[ps.option, { flex: 0, borderColor: l.creditLineId === plLine.creditLineId ? '#7C5CFF' : theme.border }]}>
              <Text style={[ps.optionTxt, { color: theme.foreground }]}>{l.bankName}{l.feePercent != null ? ` · ${Number(l.feePercent)}%` : ''}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {showFloatWarning && (
        <View testID="wallet-float-warning" style={[ps.timingNote, { backgroundColor: '#E0A800' + '14', borderColor: '#E0A800' + '40' }]}>
          <Ionicons name="warning-outline" size={13} color="#E0A800" />
          <Text style={[ps.timingNoteTxt, { color: '#E0A800' }]}>
            This comes from your driver wallet, the same balance you need to accept trips.
            {leftAfter !== null && !walletInsufficient ? ` You would have ${formatMoney(leftAfter)} left after this trip.` : ''}
          </Text>
        </View>
      )}

      {value === 'MTN_MOMO' && (
        <View style={[ps.timingNote, { backgroundColor: '#E0A800' + '14', borderColor: '#E0A800' + '40' }]}>
          <Ionicons name="information-circle-outline" size={13} color="#E0A800" />
          <Text style={[ps.timingNoteTxt, { color: '#E0A800' }]}>{t('ui.PaymentSelector.afterYouBookWeLl')}</Text>
        </View>
      )}

      {UPFRONT.includes(value) && (
        <View style={[ps.timingNote, { backgroundColor: '#0092F5' + '14', borderColor: '#0092F5' + '40' }]}>
          <Ionicons name="information-circle-outline" size={13} color="#0092F5" />
          <Text style={[ps.timingNoteTxt, { color: '#0092F5' }]}>
            {value === 'ORANGE_MONEY'
              ? "You'll approve the payment in Orange Money before the driver is confirmed."
              : "You'll complete payment (card, bank transfer, or USSD) before the driver is confirmed."}
          </Text>
        </View>
      )}
    </View>
  );
};

const ps = StyleSheet.create({
  wrap:          { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 12 },
  label:         { fontSize: 9, fontWeight: '700', letterSpacing: 2, marginBottom: 10 },
  row:           { flexDirection: 'row', gap: 10, marginBottom: 8 },
  option:        { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 10, paddingVertical: 10 },
  optionTxt:     { fontSize: 12, fontWeight: '700' },
  optionSub:     { fontSize: 10, marginTop: 1 },
  check:         { width: 16, height: 16, borderRadius: 8, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  dividerRow:    { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  dividerLine:   { flex: 1, height: 1 },
  dividerTxt:    { fontSize: 8, fontWeight: '700', letterSpacing: 2 },
  timingNote:    { flexDirection: 'row', alignItems: 'flex-start', gap: 7, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4 },
  timingNoteTxt: { flex: 1, fontSize: 10, lineHeight: 15 },
});

// ── useCardPayment hook ───────────────────────────────────────────────────────
//
// Call handleCardPayment(method, fare) inside your confirmRide / confirmDelivery
// BEFORE calling the ride/delivery API.
// Returns { transactionId, method } on success, throws on failure/cancel.
//
// Usage:
//   const { handleCardPayment } = useCardPayment();
//   ...
//   const result = await handleCardPayment(paymentMethod, fare);
//   // result is null  → CASH or WALLET (no upfront payment needed)
//   // result is { transactionId, method } → payment completed
//   await rideAPI.requestSpecificDriver({ ..., paymentMethod, transactionId: result?.transactionId });

export const useCardPayment = () => {
  const { formatMoney } = useCurrency();
  const { config } = useCountryConfig();

  const handleCardPayment = async (method, fare) => {
    if (method === 'CASH' || method === 'WALLET' || method === 'MTN_MOMO' || method === 'BANK_PAY_LATER') return null;   // pay later: the bank holds the fare when the ride is requested   // MoMo is paid after booking (MomoPayModal)
    if (UPFRONT.includes(method)) return _handleUpfront(method, fare, formatMoney, config);
    return null;
  };

  return { handleCardPayment };
};

// ── Upfront payment flow (every rail) ─────────────────────────────────────────
//
// One flow for card / bank / USSD and for mobile money: the backend starts the payment on the right rail, the customer pays
// in the secure window, and we CONFIRM WITH THE BACKEND before the booking goes ahead - the same check for every rail,
// so a booking is never created on a payment that has not actually landed. Mobile money settles asynchronously, so it
// is polled for a bounded time rather than asked once.
const POLL_ATTEMPTS = { ORANGE_MONEY: 10 };
const POLL_DELAY_MS = 3000;

const _handleUpfront = (method, fare, formatMoney, config) =>
  new Promise(async (resolve, reject) => {
    try {
      if (method === 'ORANGE_MONEY' && !config?.orangeReady) {
        throw new Error('Orange Money is not available yet. Please choose another payment method.');
      }

      const session = await startTopUp({ amount: fare, method: isCard(method) ? 'CARD' : method });
      await openCheckout(session.checkoutUrl);

      const message = method === 'ORANGE_MONEY'
        ? `Approve ${formatMoney(session.amount)} in Orange Money, then tap Continue. We'll confirm it automatically.`
        : `Pay ${formatMoney(session.amount)} in the secure window (card, bank transfer, or USSD), then tap Verify.`;

      Alert.alert(
        i18n.t('ui.PaymentSelector.completePayment2'),
        message,
        [
          {
            text: method === 'ORANGE_MONEY' ? i18n.t('common.continue') : i18n.t('ui.PaymentSelector.verifyConfirm'),
            onPress: async () => {
              try {
                const { status } = await confirmTopUp(session, { attempts: POLL_ATTEMPTS[method] ?? 1, intervalMs: POLL_DELAY_MS });
                if (status === 'success') {
                  resolve({ transactionId: session.reference, method: session.method ?? method });
                } else {
                  reject(new Error("We haven't confirmed this payment yet. If you've paid, it will credit shortly — check your wallet before retrying."));
                }
              } catch (e) {
                reject(new Error(e?.message ?? 'We could not confirm this payment.'));
              }
            },
          },
          { text: i18n.t('common.cancel'), style: 'cancel', onPress: () => reject(new Error('CANCELLED')) },
        ],
        { cancelable: false }
      );
    } catch (e) {
      reject(e);
    }
  });
