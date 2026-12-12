// mobile/src/utils/billsCatalog.js
//
// What the wallet shows for "Pay & recharge": airtime, data, electricity and so on.
//
// The app never knows (or says) which company fulfils a bill. It asks OUR backend `GET /bills/catalog`, which answers
// with the categories that are live for this customer's country, and the backend decides - per country, per category -
// whether Flutterwave, Paystack or anyone added later fulfils it. Until the backend serves that catalog the tiles show
// "Soon"; the moment it does (and the BillPay screen is registered) they switch on with no app change.
//
// Backend contract (provider-neutral by design):
//   GET  /bills/catalog                      -> { data: { categories: ['AIRTIME','DATA',...] } }   (404 = not available yet)
//   GET  /bills/catalog/:category            -> { data: { items: [{ id, name, logo }] } }           (providers: networks, electricity companies, TV operators)
//   GET  /bills/catalog/:category/:billerId  -> { data: { items: [{ id, name, amount, fixedAmount, labelName, resolvable }] } } (plans / bouquets / one any-amount item)
//   POST /bills/validate  { category, itemId, customerRef }    -> { data: { customerName, verified, ... } } (meter / smartcard check; airtime is not resolvable)
//   POST /bills/pay       { category, itemId, customerRef, amount } + Idempotency-Key header -> { data: { orderId, status } }
//   GET  /bills/orders/:orderId              -> { data: { orderId, status: 'PENDING'|'COMPLETED'|'FAILED', token?, message?, reference, amount, label } }
// Money always leaves the customer's wallet; the order is a normal WalletTransaction so it shows up in Activity.

export const BILL_SCREEN = 'BillPay';

/** Everything the grid can show, in display order. `tint` is the tile colour (brand blue family + two role colours). */
export const BILL_CATEGORIES = [
  { id: 'AIRTIME',     icon: 'call',          tint: '#0092F5' },
  { id: 'DATA',        icon: 'cellular',      tint: '#02BDFE' },
  { id: 'ELECTRICITY', icon: 'flash',         tint: '#F59E0B' },
  { id: 'CABLE_TV',    icon: 'tv',            tint: '#8B5CF6' },
  { id: 'INTERNET',    icon: 'wifi',          tint: '#10B981' },
  { id: 'EDUCATION',   icon: 'school',        tint: '#F472B6' },
];

/** Normalise whatever the catalog endpoint returns into { enabled, categories: Set-like array of known ids }. */
export function parseCatalog(res) {
  const raw = res?.data?.categories ?? res?.data?.data?.categories ?? res?.categories;
  if (!Array.isArray(raw)) return { enabled: false, categories: [] };
  const known = new Set(BILL_CATEGORIES.map((c) => c.id));
  const categories = raw.map((c) => String(c?.id ?? c).toUpperCase()).filter((id) => known.has(id));
  return { enabled: categories.length > 0, categories };
}

/** Does this navigator (or one of its parents) have the bill-pay screen registered? */
export function hasRoute(navigation, name = BILL_SCREEN) {
  let nav = navigation;
  for (let i = 0; nav && i < 6; i += 1) {
    if (nav.getState?.()?.routeNames?.includes(name)) return true;
    nav = nav.getParent?.();
  }
  return false;
}
