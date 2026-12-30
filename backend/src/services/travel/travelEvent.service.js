'use strict';
// Travel events: validation, lifecycle, partner-approval rules, listing and the payment-plan / withdrawal preview.
// Money is never touched here (T1). Bookings and payments arrive in T2.
const crypto = require('crypto');
const err = (m, s = 400, c = 'TRAVEL_INVALID', details) => Object.assign(new Error(m), { status: s, statusCode: s, code: c, details });

const CATEGORIES = ['TOUR', 'WEEKEND_TRIP', 'EXPERIENCE', 'EVENT', 'FESTIVAL', 'RETREAT', 'SPORTS', 'INTERNATIONAL'];
const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED'];
const DAY = 86400000;
// Fields a partner has approved: changing one sends the event back for approval.
const APPROVED_FIELDS = ['price', 'startAt', 'endAt', 'capacity', 'partnerId', 'isInternational', 'destinationCountry', 'includes', 'excludes', 'itinerary'];
// Fields that cannot change once someone has booked.
const LOCKED_WITH_BOOKINGS = ['price', 'startAt', 'isInternational', 'destinationCountry', 'depositPercent', 'finalDueDaysBefore', 'tiers', 'planEnabled', 'partnerId'];

const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const str = (v, max) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));
const strList = (v, maxItems, maxLen) => (v === undefined ? undefined : v === null ? null : (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems));

const slugify = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'event';
const newSlug = (title) => `${slugify(title)}-${crypto.randomBytes(3).toString('hex')}`;

/** Default withdrawal tiers. type: DEPOSIT (lose the deposit) | PRICE_PERCENT (lose value% of the price) | ALL_PAID (lose everything paid). */
const defaultTiers = (international, d = {}) => (international
  ? [{ minDaysBefore: d.intlTier1Days ?? 45, type: 'DEPOSIT' }, { minDaysBefore: d.intlTier2Days ?? 30, type: 'PRICE_PERCENT', value: d.intlTier2Percent ?? 50 }, { minDaysBefore: 0, type: 'ALL_PAID' }]
  : [{ minDaysBefore: 14, type: 'DEPOSIT' }, { minDaysBefore: 7, type: 'PRICE_PERCENT', value: 50 }, { minDaysBefore: 0, type: 'ALL_PAID' }]);

const cleanTiers = (tiers) => {
  if (tiers === null) return null;
  if (!Array.isArray(tiers) || tiers.length < 1 || tiers.length > 6) throw err('Withdrawal rules need 1 to 6 steps.', 400, 'TRAVEL_BAD_TIERS');
  const out = tiers.map((t) => {
    const minDaysBefore = Math.round(num(t.minDaysBefore));
    if (!(minDaysBefore >= 0 && minDaysBefore <= 365)) throw err('Each withdrawal step needs a number of days before the trip.', 400, 'TRAVEL_BAD_TIERS');
    if (!['DEPOSIT', 'PRICE_PERCENT', 'ALL_PAID'].includes(t.type)) throw err('Unknown withdrawal step type.', 400, 'TRAVEL_BAD_TIERS');
    const o = { minDaysBefore, type: t.type };
    if (t.type === 'PRICE_PERCENT') { const v = num(t.value); if (!(v >= 0 && v <= 100)) throw err('A percentage step needs a value from 0 to 100.', 400, 'TRAVEL_BAD_TIERS'); o.value = v; }
    return o;
  }).sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  if (new Set(out.map((t) => t.minDaysBefore)).size !== out.length) throw err('Two withdrawal steps have the same number of days.', 400, 'TRAVEL_BAD_TIERS');
  if (out[out.length - 1].minDaysBefore !== 0) throw err('The last withdrawal step must start at 0 days (the final days before the trip).', 400, 'TRAVEL_BAD_TIERS');
  return out;
};

/** Turn staff input into a clean row. `current` (the stored event) is used on updates so cross-field rules see the final values. */
const normalise = (input, { current = null, now, defaults = {} } = {}) => {
  now = now || new Date();
  const d = {};
  const set = (k, v) => { if (v !== undefined) d[k] = v; };
  set('title', str(input.title, 120));
  set('category', input.category === undefined ? undefined : String(input.category).toUpperCase());
  set('summary', str(input.summary, 300));
  set('description', str(input.description, 8000));
  set('coverUrl', str(input.coverUrl, 600));
  set('gallery', strList(input.gallery, 10, 600));
  set('venueName', str(input.venueName, 160));
  set('venueAddress', str(input.venueAddress, 300));
  set('city', str(input.city, 80));
  set('countryCode', input.countryCode === undefined ? undefined : String(input.countryCode).toUpperCase().slice(0, 2));
  if (input.startAt !== undefined) set('startAt', new Date(input.startAt));
  if (input.endAt !== undefined) set('endAt', input.endAt ? new Date(input.endAt) : null);
  if (input.decisionAt !== undefined) set('decisionAt', input.decisionAt ? new Date(input.decisionAt) : null);
  if (input.capacity !== undefined) set('capacity', Math.round(num(input.capacity)));
  if (input.minParticipants !== undefined) set('minParticipants', Math.round(num(input.minParticipants) || 0));
  if (input.price !== undefined) set('price', Math.round(num(input.price) * 100) / 100);
  set('currency', input.currency === undefined ? undefined : String(input.currency).toUpperCase().slice(0, 3));
  set('includes', strList(input.includes, 30, 160));
  set('excludes', strList(input.excludes, 30, 160));
  if (input.itinerary !== undefined) set('itinerary', input.itinerary === null ? null : (Array.isArray(input.itinerary) ? input.itinerary : []).slice(0, 30).map((x) => ({ title: String(x.title || '').trim().slice(0, 120), detail: String(x.detail || '').trim().slice(0, 600), when: String(x.when || '').trim().slice(0, 60) })).filter((x) => x.title));
  set('organiserLabel', str(input.organiserLabel, 120));
  if (input.isInternational !== undefined) set('isInternational', input.isInternational === true || input.isInternational === 'true');
  set('destinationCountry', input.destinationCountry === undefined ? undefined : (input.destinationCountry ? String(input.destinationCountry).toUpperCase().slice(0, 2) : null));
  set('travelDocsRequired', strList(input.travelDocsRequired, 10, 80));
  if (input.partnerId !== undefined) set('partnerId', input.partnerId || null);
  if (input.featured !== undefined) set('featured', input.featured === true || input.featured === 'true');
  if (input.planEnabled !== undefined) set('planEnabled', input.planEnabled === true || input.planEnabled === 'true');
  if (input.depositPercent !== undefined) set('depositPercent', num(input.depositPercent));
  if (input.finalDueDaysBefore !== undefined) set('finalDueDaysBefore', Math.round(num(input.finalDueDaysBefore)));
  if (input.graceHours !== undefined) set('graceHours', Math.round(num(input.graceHours)));
  if (input.tiers !== undefined) set('tiers', cleanTiers(input.tiers));
  if (input.transferCutoffHours !== undefined) set('transferCutoffHours', Math.round(num(input.transferCutoffHours)));
  if (input.resaleFeePercent !== undefined) set('resaleFeePercent', num(input.resaleFeePercent));
  if (input.forfeitRunservSharePercent !== undefined) set('forfeitRunservSharePercent', num(input.forfeitRunservSharePercent));
  if (input.supplierCosts !== undefined) set('supplierCosts', input.supplierCosts === null ? null : (Array.isArray(input.supplierCosts) ? input.supplierCosts : []).slice(0, 15).map((x) => {
    const amount = Math.round(num(x.amount) * 100) / 100; const label = String(x.label || '').trim().slice(0, 80);
    if (!label || !(amount > 0)) throw err('Each supplier cost needs a label and an amount above zero.', 400, 'TRAVEL_INVALID');
    return { label, amount };
  }));
  if (input.extras !== undefined) set('extras', input.extras === null ? null : (Array.isArray(input.extras) ? input.extras : []).slice(0, 12).map((x) => ({ name: String(x.name || '').trim().slice(0, 80), price: Math.round(num(x.price) * 100) / 100, ...(x.transport ? { transport: true } : {}) })).filter((x) => x.name && x.price >= 0));
  set('terms', str(input.terms, 8000));
  set('cancellationText', str(input.cancellationText, 2000));
  set('internalNotes', str(input.internalNotes, 4000));

  const f = { ...(current || {}), ...d };
  const bad = (m, c = 'TRAVEL_INVALID') => { throw err(m, 400, c); };
  if (!current || d.title !== undefined) { if (!f.title || f.title.length < 3) bad('Give the event a title (at least 3 letters).'); }
  if (!current || d.category !== undefined) { if (!CATEGORIES.includes(f.category)) bad('Pick a category.'); }
  if (!current || d.startAt !== undefined) {
    if (!(f.startAt instanceof Date) || Number.isNaN(+f.startAt)) bad('Give a valid start date and time.');
    if (!current && +f.startAt <= +now) bad('The start date must be in the future.');
  }
  if (f.endAt && (Number.isNaN(+new Date(f.endAt)) || +new Date(f.endAt) < +new Date(f.startAt))) bad('The end must be after the start.');
  if (!current || d.capacity !== undefined) { if (!Number.isInteger(f.capacity) || f.capacity < 1 || f.capacity > 5000) bad('Capacity must be between 1 and 5,000 seats.'); }
  if (f.minParticipants !== undefined && f.minParticipants !== null && (!Number.isInteger(f.minParticipants) || f.minParticipants < 0 || f.minParticipants > f.capacity)) bad('Minimum people must be from 0 up to the capacity.');
  if (f.decisionAt && +new Date(f.decisionAt) > +new Date(f.startAt)) bad('The go / no-go date must be before the start.');
  if (f.minParticipants > 0 && !f.decisionAt) bad('When there is a minimum number of people, set the date you decide go or no-go.');
  if (!current || d.price !== undefined) { if (!(f.price > 0 && f.price <= 1e9)) bad('Give a price greater than zero.'); }
  if (f.isInternational) {
    if (!f.destinationCountry || f.destinationCountry.length !== 2) bad('International trips need the destination country (two letters, for example GH).', 'TRAVEL_INTL_DESTINATION');
    if (!f.partnerId) bad('International trips need a licensed travel partner.', 'TRAVEL_INTL_PARTNER');
  }
  if (f.depositPercent !== undefined && f.depositPercent !== null && !(f.depositPercent > 0 && f.depositPercent <= 100)) bad('The deposit must be above 0 and at most 100 percent.');
  if (f.finalDueDaysBefore !== undefined && (f.finalDueDaysBefore < 0 || f.finalDueDaysBefore > 365)) bad('The balance due days must be 0 to 365.');
  if (f.graceHours !== undefined && (f.graceHours < 0 || f.graceHours > 168)) bad('The grace period must be 0 to 168 hours.');
  if (f.resaleFeePercent !== undefined && !(f.resaleFeePercent >= 0 && f.resaleFeePercent <= 100)) bad('The resale fee must be 0 to 100 percent.');
  if (f.forfeitRunservSharePercent !== undefined && !(f.forfeitRunservSharePercent >= 0 && f.forfeitRunservSharePercent <= 100)) bad('The Runserv share must be 0 to 100 percent.');

  if (!current) {   // defaults from country settings and the event type
    const intl = !!f.isInternational;
    if (d.depositPercent === undefined) d.depositPercent = intl ? defaults.intlDepositPercent ?? 30 : defaults.depositPercent ?? 25;
    if (d.finalDueDaysBefore === undefined) d.finalDueDaysBefore = intl ? defaults.intlDueDays ?? 30 : defaults.dueDays ?? 7;
    if (d.graceHours === undefined) d.graceHours = defaults.graceHours ?? 24;
    if (d.forfeitRunservSharePercent === undefined) d.forfeitRunservSharePercent = defaults.forfeitShare ?? 40;
    if (d.resaleFeePercent === undefined) d.resaleFeePercent = defaults.resaleFee ?? 10;
    if (d.tiers === undefined) d.tiers = defaultTiers(intl, defaults);
    d.partnerApproval = intl || d.partnerId ? 'PENDING' : 'NOT_REQUIRED';
  }
  return d;
};

const needsApproval = (e) => !!(e.isInternational || e.partnerId);

const settingsDefaults = (values = {}) => ({
  depositPercent: values.travel_default_deposit_percent, dueDays: values.travel_default_due_days_before, graceHours: values.travel_default_grace_hours,
  forfeitShare: values.travel_default_forfeit_runserv_share_percent, resaleFee: values.travel_default_resale_fee_percent,
  intlTier1Days: values.travel_intl_tier1_days, intlTier2Days: values.travel_intl_tier2_days, intlTier2Percent: values.travel_intl_tier2_percent,
  intlDepositPercent: values.travel_international_deposit_percent, intlDueDays: values.travel_international_due_days_before,
});

const withUniqueSlug = async (prisma, title) => { for (let i = 0; i < 5; i++) { const slug = newSlug(title); if (!(await prisma.travelEvent.findUnique({ where: { slug }, select: { id: true } }))) return slug; } throw err('Could not make a link for this event. Try again.', 500, 'TRAVEL_SLUG'); };

const create = async (prisma, input, { staffId, values, now } = {}) => {
  const data = normalise(input, { defaults: settingsDefaults(values), now });
  if (data.partnerId) await requireActivePartner(prisma, data.partnerId);
  data.slug = await withUniqueSlug(prisma, data.title);
  data.createdById = staffId || null;
  return prisma.travelEvent.create({ data });
};

async function requireActivePartner(prisma, partnerId) {
  const p = await prisma.travelPartner.findUnique({ where: { id: partnerId }, select: { id: true, status: true } });
  if (!p) throw err('That travel partner does not exist.', 404, 'TRAVEL_PARTNER_NOT_FOUND');
  if (p.status !== 'ACTIVE') throw err('That travel partner is suspended.', 409, 'TRAVEL_PARTNER_SUSPENDED');
  return p;
}

// Marketplace: a partner posts an event and staff approve it. Partners can set only these fields; money rules stay with staff.
const PARTNER_FIELDS = ['title', 'category', 'summary', 'description', 'coverUrl', 'city', 'venueName', 'venueAddress', 'startAt', 'endAt', 'capacity', 'price', 'includes', 'excludes', 'isInternational', 'destinationCountry', 'travelDocsRequired'];
const partnerSave = async (prisma, input, { partnerId, userId, id, values, now = new Date() }) => {
  await requireActivePartner(prisma, partnerId);
  let current = null;
  if (id) {
    current = await prisma.travelEvent.findUnique({ where: { id } });
    const own = current && current.partnerId === partnerId && current.createdById && await prisma.travelPartnerUser.findFirst({ where: { partnerId, userId: current.createdById } });
    if (!own) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
    if (current.status !== 'DRAFT' || current.partnerApproval !== 'REJECTED') throw err('Only an event that was sent back can be changed.', 409, 'TRAVEL_BAD_STATUS');
  }
  const picked = Object.fromEntries(PARTNER_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));
  const data = normalise({ ...picked, partnerId }, { current, now, defaults: settingsDefaults(values) });
  const final = { ...(current || {}), ...data };
  if (!/^https:\/\//.test(final.coverUrl || '')) throw err('Add a cover photo.', 400, 'TRAVEL_NOT_READY');
  if (!final.description || final.description.length < 20) throw err('Add a description of at least 20 letters.', 400, 'TRAVEL_NOT_READY');
  if (+new Date(final.startAt) <= +now) throw err('The start date must be in the future.', 400, 'TRAVEL_INVALID');
  Object.assign(data, { status: 'PENDING_APPROVAL', partnerApproval: 'APPROVED', partnerApprovedById: userId, partnerApprovedAt: now, partnerNote: null });
  if (current) return prisma.travelEvent.update({ where: { id }, data });
  return prisma.travelEvent.create({ data: { ...data, slug: await withUniqueSlug(prisma, data.title), createdById: userId } });
};

/** Staff: send a waiting event back with a reason. */
const sendBack = async (prisma, id, note) => {
  const e = await getOrThrow(prisma, id);
  const reason = String(note || '').trim().slice(0, 300);
  if (!reason) throw err('Say what needs to change.', 400, 'TRAVEL_INVALID');
  if (e.status !== 'PENDING_APPROVAL') throw err('Only a waiting event can be sent back.', 409, 'TRAVEL_BAD_STATUS');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'DRAFT', partnerApproval: 'REJECTED', partnerNote: `Runserv: ${reason}` } });
};

const getOrThrow = async (prisma, id) => { const e = await prisma.travelEvent.findUnique({ where: { id } }); if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND'); return e; };

const update = async (prisma, id, input) => {
  const e = await getOrThrow(prisma, id);
  if (e.settledAt && input && input.supplierCosts !== undefined) throw err('This event is already settled, so supplier costs cannot change.', 409, 'TRAVEL_SETTLED');
  if (['COMPLETED', 'CANCELLED'].includes(e.status)) throw err('This event is finished and cannot be edited.', 409, 'TRAVEL_FINISHED');
  const data = normalise(input, { current: e });
  const changed = (k) => data[k] !== undefined && JSON.stringify(data[k]) !== JSON.stringify(e[k]);
  if (e.seatsTaken > 0) {
    const locked = LOCKED_WITH_BOOKINGS.filter(changed);
    if (locked.length) throw err(`People have booked, so these cannot change now: ${locked.join(', ')}.`, 409, 'TRAVEL_LOCKED_FIELDS', { fields: locked });
  }
  if (data.capacity !== undefined && data.capacity < e.seatsTaken) throw err('Capacity cannot be lower than the seats already taken.', 409, 'TRAVEL_CAPACITY_BELOW_TAKEN');
  if (data.partnerId) await requireActivePartner(prisma, data.partnerId);
  const final = { ...e, ...data };
  if (!needsApproval(final)) { data.partnerApproval = 'NOT_REQUIRED'; data.partnerApprovedById = null; data.partnerApprovedAt = null; }
  else if (!needsApproval(e) || APPROVED_FIELDS.some(changed)) {
    // Something the partner approved has changed (or approval is newly needed): approval starts again.
    if (e.partnerApproval === 'APPROVED' || e.partnerApproval === 'PENDING' || !needsApproval(e) || e.partnerApproval === 'NOT_REQUIRED') {
      data.partnerApproval = 'PENDING'; data.partnerApprovedById = null; data.partnerApprovedAt = null;
      if (e.status === 'PUBLISHED') { data.status = 'PENDING_APPROVAL'; data.publishedAt = null; }
    }
  }
  return prisma.travelEvent.update({ where: { id }, data });
};

const guardPublishable = (e, now = new Date()) => {
  if (!e.coverUrl) throw err('Add a cover photo before publishing.', 409, 'TRAVEL_NOT_READY');
  if (!e.description || e.description.length < 20) throw err('Add a description before publishing.', 409, 'TRAVEL_NOT_READY');
  if (+new Date(e.startAt) <= +now) throw err('The start date has passed.', 409, 'TRAVEL_NOT_READY');
  if (needsApproval(e) && e.partnerApproval !== 'APPROVED') throw err('The travel partner has not approved this event yet.', 409, 'TRAVEL_PARTNER_APPROVAL');
};

/** Staff: send for approval (when a partner is involved) or publish straight away (basic events). */
const submit = async (prisma, id, { now = new Date() } = {}) => {
  const e = await getOrThrow(prisma, id);
  if (e.status !== 'DRAFT') throw err('Only a draft can be submitted.', 409, 'TRAVEL_BAD_STATUS');
  if (!needsApproval(e)) return publish(prisma, id, { now });
  if (e.partnerId) await requireActivePartner(prisma, e.partnerId);
  if (!e.coverUrl || !e.description) throw err('Add a cover photo and a description first.', 409, 'TRAVEL_NOT_READY');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'PENDING_APPROVAL', partnerApproval: 'PENDING', partnerNote: null } });
};

const publish = async (prisma, id, { now = new Date() } = {}) => {
  const e = await getOrThrow(prisma, id);
  if (!['DRAFT', 'PENDING_APPROVAL'].includes(e.status)) throw err('This event cannot be published from its current state.', 409, 'TRAVEL_BAD_STATUS');
  guardPublishable(e, now);
  if (e.partnerId) await requireActivePartner(prisma, e.partnerId);
  return prisma.travelEvent.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: now } });
};

const unpublish = async (prisma, id) => {
  const e = await getOrThrow(prisma, id);
  if (e.status !== 'PUBLISHED') throw err('Only a published event can be taken down.', 409, 'TRAVEL_BAD_STATUS');
  if (e.seatsTaken > 0) throw err('People have booked. Close sales instead of taking it down.', 409, 'TRAVEL_HAS_BOOKINGS');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'DRAFT', publishedAt: null } });
};

const close = async (prisma, id) => {
  const e = await getOrThrow(prisma, id);
  if (e.status !== 'PUBLISHED') throw err('Only a published event can be closed to new bookings.', 409, 'TRAVEL_BAD_STATUS');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'CLOSED' } });
};

const cancel = async (prisma, id) => {
  const e = await getOrThrow(prisma, id);
  if (['COMPLETED', 'CANCELLED'].includes(e.status)) throw err('This event is already finished.', 409, 'TRAVEL_BAD_STATUS');
  if (e.seatsTaken > 0) throw err('People have booked. Cancelling with refunds arrives with the booking release.', 409, 'TRAVEL_CANCEL_NEEDS_REFUNDS');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'CANCELLED', publishedAt: null } });
};

const complete = async (prisma, id, { now = new Date() } = {}) => {
  const e = await getOrThrow(prisma, id);
  if (!['PUBLISHED', 'CLOSED'].includes(e.status)) throw err('Only a running event can be marked complete.', 409, 'TRAVEL_BAD_STATUS');
  if (+new Date(e.endAt || e.startAt) > +now) throw err('The event has not ended yet.', 409, 'TRAVEL_NOT_ENDED');
  return prisma.travelEvent.update({ where: { id }, data: { status: 'COMPLETED' } });
};

/** Partner decision. Approval of an event staff already submitted publishes it. */
const partnerDecide = async (prisma, id, partnerId, userId, decision, { note, now = new Date() } = {}) => {
  const e = await getOrThrow(prisma, id);
  if (e.partnerId !== partnerId) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  if (e.status !== 'PENDING_APPROVAL' || e.partnerApproval !== 'PENDING') throw err('This event is not waiting for your decision.', 409, 'TRAVEL_BAD_STATUS');
  if (decision === 'reject') {
    const n = str(note, 1000);
    if (!n || n.length < 5) throw err('Tell us why you are rejecting it, so staff can fix it.', 400, 'TRAVEL_NOTE_REQUIRED');
    return prisma.travelEvent.update({ where: { id }, data: { status: 'DRAFT', partnerApproval: 'REJECTED', partnerNote: n, partnerApprovedById: userId, partnerApprovedAt: now } });
  }
  const approved = await prisma.travelEvent.update({ where: { id }, data: { partnerApproval: 'APPROVED', partnerNote: str(note, 1000) || null, partnerApprovedById: userId, partnerApprovedAt: now } });
  try { guardPublishable(approved, now); } catch { return approved; }   // incomplete or past: stays for staff to fix and publish
  return prisma.travelEvent.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: now } });
};

// ── what customers see ──
const roundMoney = (n) => Math.round(n * 100) / 100;

/** Deposit and balance date for the page (one seat). Same rules as a real booking (travelPlan.planFor). */
const planPreview = (e, now = new Date(), values = {}, qty = 1) => {
  const p = require('./travelPlan').planFor(e, { qty, values, now });
  if (!p.available) return { available: false, reason: p.reason, total: p.total, minPart: p.minPart };
  return { available: true, total: p.total, deposit: p.deposit, balance: p.balance, balanceDueAt: p.balanceDueAt.toISOString(), graceHours: p.graceHours, depositPercent: p.depositPercent, minPart: p.minPart };
};

/** Plain-language withdrawal table. Same numbers T2 will use for real withdrawals. */
const withdrawalTable = (e) => {
  const price = Number(e.price);
  const dep = roundMoney(price * Number(e.depositPercent) / 100);
  const tiers = (Array.isArray(e.tiers) && e.tiers.length ? e.tiers : defaultTiers(e.isInternational)).slice().sort((a, b) => b.minDaysBefore - a.minDaysBefore);
  return tiers.map((t, i) => {
    const prev = tiers[i - 1];
    const when = i === 0 ? `${t.minDaysBefore} days or more before` : t.minDaysBefore === 0 ? `Less than ${prev.minDaysBefore} days before` : `${t.minDaysBefore} to ${prev.minDaysBefore - 1} days before`;
    const lose = t.type === 'DEPOSIT' ? { type: 'DEPOSIT', amount: dep, text: `You lose your deposit (${dep.toLocaleString('en-US')})` }
      : t.type === 'PRICE_PERCENT' ? { type: 'PRICE_PERCENT', percent: t.value, amount: roundMoney(price * t.value / 100), text: `You lose ${t.value}% of the price (up to what you have paid)` }
      : { type: 'ALL_PAID', text: 'You lose everything you have paid' };
    return { minDaysBefore: t.minDaysBefore, when, ...lose };
  });
};

const view = (e, { now = new Date(), detail = false, partnerName = null } = {}) => {
  const left = Math.max(0, e.capacity - e.seatsTaken);
  const base = {
    id: e.id, slug: e.slug, title: e.title, category: e.category, summary: e.summary, coverUrl: e.coverUrl,
    city: e.city, venueName: e.venueName, countryCode: e.countryCode, startAt: e.startAt, endAt: e.endAt,
    price: Number(e.price), currency: e.currency, seatsLeft: left, soldOut: left === 0 || e.status !== 'PUBLISHED', status: e.status,
    isInternational: !!e.isInternational, destinationCountry: e.destinationCountry, featured: !!e.featured,
    organiser: e.organiserLabel || partnerName || 'Runserv', planAvailable: planPreview(e, now).available,
    ratingAvg: Number(e.ratingAvg || 0), ratingCount: e.ratingCount || 0,
  };
  if (!detail) return base;
  return {
    ...base, description: e.description, gallery: e.gallery || [], venueAddress: e.venueAddress, includes: e.includes || [], excludes: e.excludes || [],
    itinerary: e.itinerary || [], travelDocsRequired: e.travelDocsRequired || [], minParticipants: e.minParticipants, decisionAt: e.decisionAt,
    extras: e.extras || [], pickupPoints: Array.isArray(e.pickupPoints) ? e.pickupPoints : [], terms: e.terms, cancellationText: e.cancellationText, plan: planPreview(e, now), withdrawal: withdrawalTable(e),
    transferCutoffHours: e.transferCutoffHours, resaleFeePercent: Number(e.resaleFeePercent),
  };
};

const list = async (prisma, { countryCode = 'NG', category, q, take = 40, now = new Date() } = {}) => {
  const where = { status: 'PUBLISHED', countryCode, startAt: { gt: now } };
  if (category && CATEGORIES.includes(String(category).toUpperCase())) where.category = String(category).toUpperCase();
  if (q && String(q).trim()) { const s = String(q).trim().slice(0, 60); where.OR = [{ title: { contains: s, mode: 'insensitive' } }, { city: { contains: s, mode: 'insensitive' } }, { summary: { contains: s, mode: 'insensitive' } }]; }
  const rows = await prisma.travelEvent.findMany({ where, orderBy: [{ featured: 'desc' }, { startAt: 'asc' }], take: Math.min(Math.max(Number(take) || 40, 1), 100), include: { partner: { select: { name: true } } } });
  return rows.map((e) => view(e, { now, partnerName: e.partner?.name }));
};

/** One event for customers. Published and closed events are visible by id or slug; nothing else. */
const detail = async (prisma, idOrSlug, { now = new Date() } = {}) => {
  const e = await prisma.travelEvent.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], status: { in: ['PUBLISHED', 'CLOSED'] } }, include: { partner: { select: { name: true } } } });
  if (!e) throw err('This event is not available.', 404, 'TRAVEL_NOT_FOUND');
  return view(e, { now, detail: true, partnerName: e.partner?.name });
};

/** Staff list with everything. */
const adminList = (prisma, { status, countryCode, q } = {}) => {
  const where = {};
  if (STATUSES.includes(status)) where.status = status;
  if (countryCode) where.countryCode = String(countryCode).toUpperCase();
  if (q && String(q).trim()) where.title = { contains: String(q).trim().slice(0, 60), mode: 'insensitive' };
  return prisma.travelEvent.findMany({ where, orderBy: { startAt: 'desc' }, take: 200, include: { partner: { select: { id: true, name: true } } } });
};

module.exports = { CATEGORIES, STATUSES, normalise, create, update, submit, publish, unpublish, close, cancel, complete, partnerDecide, planPreview, withdrawalTable, view, list, detail, adminList, getOrThrow, needsApproval, defaultTiers, settingsDefaults, slugify };

Object.assign(module.exports, { partnerSave, sendBack });
