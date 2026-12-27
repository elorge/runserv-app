'use strict';
const prisma = require('../lib/prisma');
const svc = require('../services/travel/travelEvent.service');
const partners = require('../services/travel/travelPartner.service');
const terms = require('../services/travel/travelTerms.service');
const B = require('../services/travel/travelBooking.service');
const W = require('../services/travel/travelWithdraw.service');
const T = require('../services/travel/travelTransfer.service');
const S = require('../services/travel/travelSocial.service');
const jobs = require('../services/travel/travelJobs.service');
const notify = (...a) => require('../services/notification.service').notify(...a);
const flags = require('../services/travel/travelFlags');
const countrySettings = require('../services/countrySettings.service');
const { logActivity } = require('../utils/auditLog');
const ok = (res, data) => res.status(200).json({ success: true, data });
const settingsFor = async (cc) => (await countrySettings.getEffectiveSettings(cc || 'NG')).values;
const audit = (req, action, entityId, details) => logActivity({ userId: req.user.id, action, entityType: 'travel', entityId, details, req });

// ── customers ──
exports.config = async (req, res) => {
  const enabled = await flags.isEnabled(req.user?.countryCode);
  ok(res, { enabled, ...(enabled ? { config: await flags.publicConfig(req.user?.countryCode) } : {}) });
};
exports.categories = async (req, res) => ok(res, { categories: svc.CATEGORIES });
exports.events = async (req, res) => ok(res, { events: await svc.list(prisma, { countryCode: req.user.countryCode || 'NG', category: req.query.category, q: req.query.q }) });
exports.event = async (req, res) => ok(res, { event: await svc.detail(prisma, req.params.id) });
exports.terms = async (req, res) => ok(res, { terms: terms.view(req.user.countryCode), accepted: await terms.hasAccepted(prisma, req.user.id) });
exports.acceptTerms = async (req, res) => { const r = await terms.accept(prisma, req.user.id, { version: req.body?.version, ip: req.ip }); await audit(req, 'travel_terms_accept', r.version, r); ok(res, r); };

// ── staff ──
exports.adminEvents = async (req, res) => ok(res, { events: await svc.adminList(prisma, req.query) });
exports.adminEvent = async (req, res) => ok(res, { event: await svc.getOrThrow(prisma, req.params.id) });
exports.adminCreate = async (req, res) => { const e = await svc.create(prisma, req.body || {}, { staffId: req.user.id, values: await settingsFor(req.body?.countryCode) }); await audit(req, 'travel_event_create', e.id, { title: e.title }); ok(res, { event: e }); };
exports.adminUpdate = async (req, res) => { const e = await svc.update(prisma, req.params.id, req.body || {}); await audit(req, 'travel_event_update', e.id, { status: e.status, partnerApproval: e.partnerApproval }); ok(res, { event: e }); };
const step = (name, fn) => async (req, res) => { const e = await fn(prisma, req.params.id); await audit(req, `travel_event_${name}`, e.id, { status: e.status }); ok(res, { event: e }); };
exports.adminSubmit = step('submit', svc.submit);
exports.adminPublish = step('publish', svc.publish);
exports.adminUnpublish = step('unpublish', svc.unpublish);
exports.adminClose = step('close', svc.close);
exports.adminCancel = async (req, res) => {   // refunds every booking in full, then the event is cancelled
  const r = await W.cancelEvent(prisma, req.params.id, { actorId: req.user.id, notify: require('../services/notification.service').notify });
  await audit(req, 'travel_event_cancel', req.params.id, r); ok(res, { event: await svc.getOrThrow(prisma, req.params.id), refunds: r });
};
exports.adminComplete = step('complete', svc.complete);

exports.adminPartners = async (req, res) => ok(res, { partners: await partners.list(prisma) });
exports.adminPartner = async (req, res) => ok(res, { partner: await partners.get(prisma, req.params.id) });
exports.adminPartnerCreate = async (req, res) => { const p = await partners.create(prisma, req.body || {}); await audit(req, 'travel_partner_create', p.id, { name: p.name }); ok(res, { partner: p }); };
exports.adminPartnerUpdate = async (req, res) => { const p = await partners.update(prisma, req.params.id, req.body || {}); await audit(req, 'travel_partner_update', p.id, { status: p.status }); ok(res, { partner: p }); };
exports.adminPartnerAddUser = async (req, res) => { const r = await partners.addUser(prisma, req.params.id, req.body || {}); await audit(req, 'travel_partner_user_add', req.params.id, { userId: r.userId, role: r.role }); ok(res, { member: r }); };
exports.adminPartnerRemoveUser = async (req, res) => { const r = await partners.removeUser(prisma, req.params.id, req.params.userId); await audit(req, 'travel_partner_user_remove', req.params.id, { userId: req.params.userId }); ok(res, r); };

// ── partner portal ──
exports.partnerMe = async (req, res) => ok(res, { partner: req.travelPartner });
exports.partnerEvents = async (req, res) => ok(res, { events: (await partners.partnerEvents(prisma, req.travelPartner.partnerId, { status: req.query.status })).map(partners.partnerView) });
exports.partnerEvent = async (req, res) => { const e = await prisma.travelEvent.findFirst({ where: { id: req.params.id, partnerId: req.travelPartner.partnerId, status: { not: 'DRAFT' } } }); if (!e) return res.status(404).json({ success: false, code: 'TRAVEL_NOT_FOUND', message: 'Event not found.' }); ok(res, { event: partners.partnerView(e) }); };
const decide = (decision) => async (req, res) => {
  const e = await svc.partnerDecide(prisma, req.params.id, req.travelPartner.partnerId, req.user.id, decision, { note: req.body?.note });
  await audit(req, `travel_partner_${decision}`, e.id, { status: e.status, partnerApproval: e.partnerApproval });
  ok(res, { event: partners.partnerView(e) });
};
exports.partnerApprove = decide('approve');
exports.partnerReject = decide('reject');

// ── customer bookings ──
exports.hold = async (req, res) => ok(res, { booking: await B.hold(prisma, req.user, req.params.id, req.body || {}) });
exports.bookings = async (req, res) => ok(res, { bookings: await B.myBookings(prisma, req.user, req.query.scope) });
exports.booking = async (req, res) => ok(res, { booking: await B.detail(prisma, req.user, req.params.id) });
exports.pay = async (req, res) => ok(res, { booking: await B.pay(prisma, req.user, req.params.id, { amount: req.body?.amount, idempotencyKey: req.body?.idempotencyKey || req.get('Idempotency-Key') }, { notify }) });
exports.cancelQuote = async (req, res) => ok(res, { quote: await W.quote(prisma, req.user, req.params.id) });
exports.cancel = async (req, res) => ok(res, await W.cancel(prisma, req.user, req.params.id, { expectedRefund: req.body?.expectedRefund, expectedForfeit: req.body?.expectedForfeit }, { notify }));
exports.autopay = async (req, res) => ok(res, { booking: await B.setAutoPay(prisma, req.user, req.params.id, req.body?.on === true) });
exports.transfer = async (req, res) => ok(res, await T.transfer(prisma, req.user, req.params.id, req.body || {}, { notify }));

// ── staff: bookings ──
const csvCell = (v) => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
exports.adminBookings = async (req, res) => {
  const where = {};
  if (req.query.eventId) where.eventId = String(req.query.eventId);
  if (req.query.status) where.status = String(req.query.status);
  if (req.query.q) where.OR = [{ ref: { contains: String(req.query.q).trim().toUpperCase().slice(0, 20) } }];
  const rows = await prisma.travelBooking.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { event: { select: { id: true, title: true, currency: true, startAt: true } }, user: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } } });
  ok(res, { bookings: rows });
};
exports.adminBooking = async (req, res) => {
  const b = await prisma.travelBooking.findUnique({ where: { id: req.params.id }, include: { event: true, payments: true, refunds: true, timeline: { orderBy: { at: 'asc' } }, user: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } } } });
  if (!b) return res.status(404).json({ success: false, code: 'TRAVEL_NOT_FOUND', message: 'Booking not found.' });
  ok(res, { booking: b });
};
exports.adminRefund = async (req, res) => { const r = await W.staffRefund(prisma, req.user, req.params.id, req.body || {}, { notify }); await audit(req, 'travel_booking_refund', req.params.id, { amount: r.refunded, reason: req.body?.reason }); ok(res, r); };
const mark = (status, type) => async (req, res) => {
  const b = await prisma.travelBooking.findUnique({ where: { id: req.params.id } });
  if (!b) return res.status(404).json({ success: false, code: 'TRAVEL_NOT_FOUND', message: 'Booking not found.' });
  if (!['PAID', 'COMPLETED', 'RESERVED'].includes(b.status)) return res.status(409).json({ success: false, code: 'TRAVEL_BAD_STATE', message: 'Only a booked seat can be marked.' });
  const data = status === 'ATTENDED' ? { checkedInAt: new Date() } : { status: 'NO_SHOW' };
  const c = await prisma.travelBooking.updateMany({ where: { id: b.id, status: b.status }, data });
  if (c.count !== 1) return res.status(409).json({ success: false, code: 'TRAVEL_BOOKING_CHANGED', message: 'The booking changed. Reload.' });
  await B.addEvent(prisma, b.id, type, null, req.user.id); await audit(req, `travel_booking_${type.toLowerCase()}`, b.id, {}); ok(res, { ok: true });
};
exports.adminAttended = mark('ATTENDED', 'ATTENDED');
exports.adminNoShow = mark('NO_SHOW', 'NO_SHOW');
exports.adminAttendeesCsv = async (req, res) => {
  const e = await svc.getOrThrow(prisma, req.params.id);
  const rows = await prisma.travelBooking.findMany({ where: { eventId: e.id, status: { in: ['RESERVED', 'PAID', 'COMPLETED', 'NO_SHOW'] } }, orderBy: { createdAt: 'asc' }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } });
  const head = ['Reference', 'Booked by', 'Phone', 'Seats', 'Names', 'Status', 'Paid', 'Balance', 'Pickup', 'Checked in'];
  const lines = [head.join(',')].concat(rows.map((b) => [b.ref, `${b.user.firstName} ${b.user.lastName || ''}`.trim(), b.user.phone, b.qty, (b.attendees || []).map((a) => a.name).join('; '), b.status, Number(b.paidTotal), Number(b.total) - Number(b.paidTotal), b.pickupPoint || '', b.checkedInAt ? 'yes' : ''].map(csvCell).join(',')));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="travel-attendees-${e.slug.slice(0, 40)}.csv"` }).send(lines.join('\n'));
};
exports.adminReconcile = async (req, res) => ok(res, { last: jobs.lastReconcile(), result: req.query.run === '1' ? await jobs.reconcile(prisma) : undefined });

// ── partner: attendees of their own events (no wallet or payment details) ──
exports.partnerBookings = async (req, res) => {
  const e = await prisma.travelEvent.findFirst({ where: { id: req.params.id, partnerId: req.travelPartner.partnerId, status: { not: 'DRAFT' } }, select: { id: true } });
  if (!e) return res.status(404).json({ success: false, code: 'TRAVEL_NOT_FOUND', message: 'Event not found.' });
  const rows = await prisma.travelBooking.findMany({ where: { eventId: e.id, status: { in: ['RESERVED', 'PAID', 'COMPLETED', 'NO_SHOW'] } }, orderBy: { createdAt: 'asc' }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } });
  ok(res, { bookings: rows.map((b) => ({ ref: b.ref, name: `${b.user.firstName} ${b.user.lastName || ''}`.trim(), phone: b.user.phone, seats: b.qty, names: (b.attendees || []).map((a) => a.name), status: b.status, fullyPaid: Number(b.paidTotal) >= Number(b.total), balance: Math.max(0, Number(b.total) - Number(b.paidTotal)), pickupPoint: b.pickupPoint })) });
};

// ── social ──
exports.inviteCreate = async (req, res) => ok(res, { invite: await S.createInvite(prisma, req.user, req.params.id, { maxMembers: req.body?.maxMembers }) });
exports.inviteStatus = async (req, res) => ok(res, await S.inviteStatus(prisma, req.user, req.params.id));
exports.inviteResolve = async (req, res) => ok(res, { invite: await S.resolveInvite(prisma, req.params.code, { userId: req.user.id }) });
exports.alerts = async (req, res) => ok(res, await S.myInterests(prisma, req.user));
exports.alertAdd = async (req, res) => ok(res, await S.addInterest(prisma, req.user, req.body || {}));
exports.alertRemove = async (req, res) => ok(res, await S.removeInterest(prisma, req.user, req.params.id));
exports.waitlistState = async (req, res) => ok(res, await S.waitlistState(prisma, req.user, req.params.id));
exports.waitlistJoin = async (req, res) => ok(res, await S.joinWaitlist(prisma, req.user, req.params.id, { qty: req.body?.qty }));
exports.waitlistLeave = async (req, res) => ok(res, await S.leaveWaitlist(prisma, req.user, req.params.id));
exports.ideas = async (req, res) => ok(res, { ideas: await S.ideas(prisma, req.user) });
exports.vote = (on) => async (req, res) => ok(res, { ideas: await S.vote(prisma, req.user, req.params.id, on) });
exports.gallery = async (req, res) => ok(res, { photos: await S.gallery(prisma, req.user, req.params.id) });
exports.photoAdd = async (req, res) => ok(res, { photo: await S.addPhoto(prisma, req.user, req.params.id, req.body || {}) });
exports.photoRemove = async (req, res) => ok(res, await S.removePhoto(prisma, req.user, req.params.id));
exports.rate = async (req, res) => ok(res, await S.rate(prisma, req.user, req.params.id, req.body || {}));

// ── staff: ideas and photos ──
exports.adminIdeas = async (req, res) => ok(res, { ideas: await S.adminIdeas(prisma) });
exports.adminIdeaSave = async (req, res) => { const i = await S.saveIdea(prisma, req.body || {}, req.params.id); await audit(req, req.params.id ? 'travel_idea_update' : 'travel_idea_create', i.id, { title: i.title }); ok(res, { idea: i }); };
exports.adminPhotos = async (req, res) => ok(res, { photos: await S.pendingPhotos(prisma) });
exports.adminPhotoDecide = (decision) => async (req, res) => { const r = await S.moderate(prisma, req.params.id, decision); await audit(req, `travel_photo_${decision.toLowerCase()}`, req.params.id, {}); ok(res, r); };
