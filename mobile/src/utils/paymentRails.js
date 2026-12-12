// mobile/src/utils/paymentRails.js
//
// Pure helpers behind the provider-agnostic payment layer (see services/paymentGateway.js).
//
// The rule: NOTHING a customer can see may name the company that moves the money. This file holds the two things that
// make that true without touching the backend:
//   • railsFromCreditMethods – turns the country's credit methods into internal rail ids (never rendered)
//   • cleanTxText            – removes provider names from transaction descriptions the backend has already stored
//
// To add a provider later: add its country method here, add an adapter in services/paymentGateway.js. No screen changes.

/** Country credit method -> internal rail id. Order of the country's list is the order of preference. */
export const RAIL_FOR_METHOD = {
  PAYSTACK: 'paystack',
  FLUTTERWAVE: 'flutterwave',
  ORANGE_MONEY: 'orange',
};

/** The rails a country offers for topping up, in the country's order, without duplicates. */
export function railsFromCreditMethods(creditMethods) {
  const out = [];
  (Array.isArray(creditMethods) ? creditMethods : []).forEach((m) => {
    const rail = RAIL_FOR_METHOD[String(m || '').toUpperCase()];
    if (rail && !out.includes(rail)) out.push(rail);
  });
  return out;
}

// Payment PROCESSORS only. MTN MoMo is deliberately absent: it is a wallet the customer chose and should stay visible in history.
const PROVIDER_NAMES = ['Orange Money', 'Flutterwave', 'Paystack'];
const NAME_RE = new RegExp(`\\s*(?:\\(|\\b(?:via|through|using|with|by)\\s+)?(?:card/bank\\s+via\\s+)?(?:${PROVIDER_NAMES.join('|')})\\)?`, 'gi');

/**
 * "Wallet top-up via Paystack" -> "Wallet top-up".  "Wallet top-up (card/bank via Paystack)" -> "Wallet top-up".
 * Text with no provider name comes back untouched. Never returns an empty string for non-empty input.
 */
export function cleanTxText(text) {
  if (typeof text !== 'string' || !text) return text ?? '';
  const cleaned = text
    .replace(NAME_RE, '')
    .replace(/\(\s*(?:card\/bank)?\s*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-–—:,]+$/g, '')
    .trim();
  return cleaned || text.replace(new RegExp(PROVIDER_NAMES.join('|'), 'gi'), '').trim() || 'Wallet top-up';
}
