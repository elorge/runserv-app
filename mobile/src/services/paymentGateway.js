// mobile/src/services/paymentGateway.js
//
// The app's whole view of "taking a payment". It knows two verbs - start and confirm - and nothing about who carries the
// money. Which company handles a payment, and what happens when one is switched off, is decided by the backend
// (controllers/walletGateway.controller.js) from the country's configuration:
//
//   const session = await startTopUp({ amount });          // { reference, checkoutUrl, amount, method }
//   await openCheckout(session.checkoutUrl);                // in-app browser
//   const { status } = await confirmTopUp(session);         // 'success' | 'pending'
//
// `method` (optional on start) is the customer's own choice where they have one: 'CARD' for card / bank / USSD, or
// 'ORANGE_MONEY' for a named mobile-money wallet. `session.method` is the internal id the ride / delivery APIs still
// record against a booking; it is carried through, never displayed.
import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { walletAPI } from './api';
import { railsFromCreditMethods } from '../utils/paymentRails';

const body = (res) => res?.data?.data ?? res?.data ?? res ?? {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True when the country offers at least one way to pay by card, bank or mobile money. */
export const canTopUp = (creditMethods) => railsFromCreditMethods(creditMethods).length > 0;

/**
 * Begin a payment. Resolves { reference, checkoutUrl, amount, method }. The backend may have rounded the amount (some
 * currencies have no minor unit), so show `amount` from the session rather than what was typed.
 * Rejects with the backend's own message for things the customer should see (limits, unavailable).
 */
export async function startTopUp({ amount, method }) {
  const res = await walletAPI.startTopUp(method ? { amount, method } : { amount });
  const d = body(res);
  if (!d.checkoutUrl || !d.reference) throw new Error('NO_CHECKOUT_URL');
  return { reference: d.reference, checkoutUrl: d.checkoutUrl, amount: Number(d.amount) || amount, method: d.method ?? null };
}

/**
 * Ask whether the payment has landed. Resolves { status: 'success' } or { status: 'pending' }.
 * Rejects when it has failed or the backend could not confirm it (the message is safe to show).
 * `attempts` > 1 keeps asking while it is pending, `intervalMs` apart.
 */
export async function confirmTopUp(session, { attempts = 1, intervalMs = 3000 } = {}) {
  if (!session?.reference) throw new Error('UNKNOWN_SESSION');
  let status = 'pending';
  for (let i = 0; i < attempts; i += 1) {
    const res = await walletAPI.confirmTopUp({ reference: session.reference });
    const d = body(res);
    const s = String(d.status || '').toUpperCase();
    if (s === 'COMPLETED') return { status: 'success' };
    if (s === 'FAILED') throw new Error(d.message || 'This payment was not completed.');
    status = 'pending';
    if (i < attempts - 1) await sleep(intervalMs);
  }
  return { status };
}

/** Open the hosted payment page in an in-app browser, falling back to the system browser. Resolves when it is dismissed. */
export async function openCheckout(url) {
  try {
    await WebBrowser.openBrowserAsync(url, { dismissButtonStyle: 'close', showTitle: false });
  } catch {
    await Linking.openURL(url);
  }
}
