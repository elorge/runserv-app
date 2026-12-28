'use strict';
// In-memory database + wallet for the Travel money tests. Transactions run one at a time (like row locks) and roll back everything on error.
// Conditional updates behave like the real database: the row changes only if the `where` still matches.
const crypto = require('crypto');

const makeDb = () => {
  const T = { users: [], events: [], partners: [], bookings: [], payments: [], refunds: [], timeline: [], transfers: [], reminders: [], wallets: [], walletTx: [], terms: [], ledger: [], invites: [], credits: [], interests: [], waitlist: [], ideas: [], votes: [], photos: [], companies: [], sponsorships: [], sponsorCodes: [], quotes: [], employees: [], paidRefs: [], settlements: [], shuttles: [], updates: [], travellers: [], dataAccess: [], vacations: [] };
  let n = 0; const id = () => `id-${++n}-${crypto.randomBytes(2).toString('hex')}`;
  const cmp = (v, w) => {
    if (w === null) return v === null || v === undefined;
    if (w && typeof w === 'object' && !(w instanceof Date)) {
      return Object.entries(w).every(([op, x]) => {
        const a = v instanceof Date ? +v : (v !== null && v !== undefined && typeof v === 'object' ? Number(v) : v); const b = x instanceof Date ? +x : x;
        if (op === 'in') return x.includes(v); if (op === 'notIn') return !x.includes(v); if (op === 'not') return v !== x;
        if (op === 'gt') return a > b; if (op === 'gte') return a >= b; if (op === 'lt') return a < b; if (op === 'lte') return a <= b;
        if (op === 'contains') return String(v || '').toLowerCase().includes(String(x).toLowerCase()); if (op === 'startsWith') return String(v || '').startsWith(x);
        return true;
      });
    }
    if (w instanceof Date) return +v === +w;
    return v === w;
  };
  const rel = { event: (r) => T.events.find((e) => e.id === r.eventId), user: (r) => T.users.find((u) => u.id === r.userId), payments: (r) => T.payments.filter((p) => p.bookingId === r.id), refunds: (r) => T.refunds.filter((p) => p.bookingId === r.id), timeline: (r) => T.timeline.filter((p) => p.bookingId === r.id) };
  const match = (r, where = {}) => Object.entries(where).every(([k, v]) => {
    if (k === 'OR') return v.some((x) => match(r, x));
    if (k === 'event' && r.eventId) return match(rel.event(r), v);
    return cmp(r[k], v);
  });
  const withInc = (r, include) => { if (!include) return { ...r }; const o = { ...r }; for (const k of Object.keys(include)) if (rel[k]) o[k] = rel[k](r); return o; };
  const model = (rows, dflt = () => ({}), uniq = []) => ({
    count: async ({ where }) => rows.filter((x) => match(x, where)).length,
    deleteMany: async ({ where }) => { const l = rows.filter((x) => match(x, where)); l.forEach((r) => rows.splice(rows.indexOf(r), 1)); return { count: l.length }; },
    create: async ({ data }) => {
      const r = { id: id(), createdAt: new Date(), ...dflt(), ...data };
      if (rows === T.payments && rows.some((p) => p.reference === data.reference)) throw Object.assign(new Error('unique'), { code: 'P2002' });
      if (rows === T.reminders && rows.some((p) => p.bookingId === data.bookingId && p.key === data.key)) throw Object.assign(new Error('unique'), { code: 'P2002' });
      if (rows === T.bookings && ['HELD', 'RESERVED', 'PAID'].includes(r.status) && rows.some((p) => p.eventId === r.eventId && p.userId === r.userId && ['HELD', 'RESERVED', 'PAID'].includes(p.status))) throw Object.assign(new Error('unique'), { code: 'P2002' });
      if (uniq.some((k) => rows.some((p) => k.every((f) => p[f] === r[f])))) throw Object.assign(new Error('unique'), { code: 'P2002' });
      rows.push(r); return { ...r };
    },
    findUnique: async ({ where, include }) => { const r = rows.find((x) => Object.entries(where).every(([k, v]) => x[k] === v)); return r ? withInc(r, include) : null; },
    findFirst: async ({ where, include, select }) => { const r = rows.find((x) => match(x, where)); return r ? withInc(r, include) : null; },
    findMany: async ({ where, include, take, orderBy }) => { let l = rows.filter((x) => match(x, where)); if (orderBy) { const [[k, d]] = Object.entries(Array.isArray(orderBy) ? orderBy[0] : orderBy); l = l.slice().sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (d === 'desc' ? -1 : 1)); } return l.slice(0, take || 9999).map((r) => withInc(r, include)); },
    updateMany: async ({ where, data }) => {
      const l = rows.filter((x) => match(x, where));
      for (const r of l) for (const [k, v] of Object.entries(data)) { if (v && typeof v === 'object' && !(v instanceof Date) && ('increment' in v || 'decrement' in v)) r[k] = Number(r[k] || 0) + (v.increment || 0) - (v.decrement || 0); else r[k] = v; }
      return { count: l.length };
    },
    update: async ({ where, data }) => { const r = rows.find((x) => x.id === where.id); for (const [k, v] of Object.entries(data)) r[k] = v; return { ...r }; },
    upsert: async ({ create }) => { if (!rows.some((x) => x.userId === create.userId && x.version === create.version)) rows.push({ id: id(), ...create }); },
  });
  const api = () => ({
    user: model(T.users), travelEvent: model(T.events, () => ({ seatsTaken: 0 })), travelPartner: model(T.partners), travelBooking: model(T.bookings, () => ({ paidTotal: 0, forfeitedTotal: 0, refundedTotal: 0, autoPay: false, resaleEligible: false })),
    travelPayment: model(T.payments), travelRefund: model(T.refunds), travelBookingEvent: { create: async ({ data }) => { T.timeline.push({ at: new Date(), ...data }); } }, travelTransfer: model(T.transfers), travelReminderLog: model(T.reminders),
    travelInvite: model(T.invites, () => ({}), [['code']]), travelCredit: model(T.credits, () => ({}), [['bookingId']]), travelInterest: model(T.interests, () => ({}), [['key']]), travelWaitlist: model(T.waitlist, () => ({ notifiedAt: null }), [['eventId', 'userId']]),
    travelShuttle: model(T.shuttles), travelTraveller: model(T.travellers, () => ({ deletedAt: null }), [['bookingId', 'seatNo']]), travelDataAccess: model(T.dataAccess), travelVacationRequest: model(T.vacations, () => ({ status: 'OPEN' })), travelUpdate: model(T.updates, () => ({ kind: 'INFO' })), travelSettlement: model(T.settlements, () => ({ status: 'PENDING' }), [['eventId']]), company: model(T.companies), travelSponsorship: model(T.sponsorships, () => ({}), [['companyId', 'purchaseKey']]), travelSponsorCode: model(T.sponsorCodes, () => ({ status: 'AVAILABLE' }), [['code']]), travelQuoteRequest: model(T.quotes, () => ({ status: 'OPEN' })), companyEmployee: model(T.employees),
    travelIdea: model(T.ideas, () => ({ active: true, countryCode: 'NG' })), travelVote: model(T.votes, () => ({}), [['ideaId', 'userId']]), travelPhoto: model(T.photos, () => ({ status: 'PENDING' })),
    wallet: { findUnique: async ({ where }) => { const w = T.wallets.find((x) => (where.userId ? x.userId === where.userId : x.id === where.id)); return w ? { ...w } : null; }, create: async ({ data }) => { const w = { id: id(), ...data }; T.wallets.push(w); return { ...w }; } },
    walletTransaction: { create: async ({ data }) => { T.walletTx.push(data); } },
    tagTermsAcceptance: { findFirst: async ({ where }) => T.terms.find((t) => t.userId === where.userId && t.role === where.role && t.version === where.version) || null, upsert: async ({ create }) => { if (!T.terms.some((t) => t.userId === create.userId && t.role === create.role && t.version === create.version)) T.terms.push(create); } },
    ledgerEntry: { groupBy: async ({ where }) => { const g = {}; for (const l of T.ledger.filter((x) => x.account.startsWith(where.account.startsWith))) { const k = `${l.account}|${l.direction}|${l.currency}`; g[k] = g[k] || { account: l.account, direction: l.direction, currency: l.currency, _sum: { amount: 0 } }; g[k]._sum.amount += l.amount; } return Object.values(g); } },
  });
  let lock = Promise.resolve();
  const prisma = { T, ...api(),
    $transaction: (fn) => { const run = async () => { const snap = JSON.stringify(T); try { return await fn(api()); } catch (e) { const s = JSON.parse(snap, (k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(v) : v)); Object.keys(T).forEach((k) => { T[k].length = 0; T[k].push(...s[k]); }); throw e; } }; const p = lock.then(run, run); lock = p.catch(() => {}); return p; },
  };
  // wallet operations that behave like the real ones: balance check, and BOTH ledger legs
  const walletOps = {
    debitWallet: async (tx, where, amount, meta) => { const w = T.wallets.find((x) => x.userId === where.userId); if (!w || w.balance < amount) throw new Error('Insufficient wallet balance'); w.balance = Math.round((w.balance - amount) * 100) / 100; T.ledger.push({ account: `WALLET:${w.id}`, direction: 'DEBIT', amount, currency: meta.currency }, { account: meta.counter, direction: 'CREDIT', amount, currency: meta.currency }); },
    creditWallet: async (tx, where, amount, meta) => { const w = T.wallets.find((x) => x.id === where.id); w.balance = Math.round((w.balance + amount) * 100) / 100; T.ledger.push({ account: `WALLET:${w.id}`, direction: 'CREDIT', amount, currency: meta.currency }, { account: meta.counter, direction: 'DEBIT', amount, currency: meta.currency }); },
  };
  const companyOps = {
    debit: async (tx, { companyId, amount, currency, counter }) => { const c = T.companies.find((x) => x.id === companyId); if (!c || c.status !== 'ACTIVE' || c.walletBalance < amount) throw Object.assign(new Error('Your company wallet does not have enough money for this. Top it up and try again.'), { code: 'TRAVEL_COMPANY_FUNDS', status: 402 }); c.walletBalance = Math.round((c.walletBalance - amount) * 100) / 100; T.ledger.push({ account: `COMPANY_WALLET:${companyId}`, direction: 'DEBIT', amount, currency }, { account: counter, direction: 'CREDIT', amount, currency }); },
    credit: async (tx, { companyId, amount, currency, counter, reference }) => { if (T.paidRefs.includes(reference)) return 0; T.paidRefs.push(reference); const c = T.companies.find((x) => x.id === companyId); c.walletBalance = Math.round((c.walletBalance + amount) * 100) / 100; T.ledger.push({ account: `COMPANY_WALLET:${companyId}`, direction: 'CREDIT', amount, currency }, { account: counter, direction: 'DEBIT', amount, currency }); return amount; },
  };
  const ledger = { post: async (tx, e) => { e.legs.forEach((l) => T.ledger.push({ account: l.account, direction: l.direction, amount: l.amount, currency: e.currency })); } };
  const escrowBalance = async (p, eventId) => T.ledger.filter((l) => l.account === `TRAVEL_ESCROW:${eventId}`).reduce((a, l) => a + Math.round(l.amount * 100) * (l.direction === 'CREDIT' ? 1 : -1), 0);
  return { prisma, T, walletOps, companyOps, ledger, escrowBalance };
};
module.exports = { makeDb };
