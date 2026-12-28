'use strict';
// International trips (T7): traveller passport details, the document checklist, partner/staff access with a reason, deletion after the trip,
// and vacation quote requests. Passport details are encrypted (AES-256-GCM, key TRAVEL_DATA_KEY = 32 random bytes, base64) and never leave
// this module except through `list`, which logs who looked and why. Without the key, details are refused rather than stored in the clear.
const crypto = require('crypto');
const { err } = require('./travelBooking.service');
const { parsePrivateRef } = require('../../utils/storageRef');
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const GOING = ['RESERVED', 'PAID', 'COMPLETED'];
const DAY = 86400000;
const notifySafe = async (notify, p) => { try { await notify?.(p); } catch (_) { /* never blocks */ } };

const key = () => { const b = Buffer.from(process.env.TRAVEL_DATA_KEY || '', 'base64'); return b.length === 32 ? b : null; };
const seal = (obj) => {
  const k = key(); if (!k) throw err('Passport details cannot be saved right now.', 503, 'TRAVEL_DATA_KEY_MISSING');
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};
const open = (blob) => {
  const k = key(); if (!k || !blob?.ct) return null;
  try { const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(blob.iv, 'base64')); d.setAuthTag(Buffer.from(blob.tag, 'base64')); return JSON.parse(Buffer.concat([d.update(Buffer.from(blob.ct, 'base64')), d.final()]).toString('utf8')); } catch { return null; }
};

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'document';
const checklist = (e) => (Array.isArray(e.travelDocsRequired) ? e.travelDocsRequired : []).map((label) => ({ key: slug(label), label: String(label) }));
const endOf = (e) => new Date(e.endAt || e.startAt);

const loadBooking = async (prisma, user, bookingId, seatNo) => {
  const b = await prisma.travelBooking.findFirst({ where: { id: bookingId, userId: user.id }, include: { event: true } });
  if (!b) throw err('Booking not found.', 404, 'TRAVEL_NOT_FOUND');
  if (!b.event.isInternational) throw err('Passport details are only needed for international trips.', 400, 'TRAVEL_NOT_INTERNATIONAL');
  if (!GOING.includes(b.status)) throw err('Pay your deposit first, then add passport details.', 409, 'TRAVEL_BAD_STATE');
  const n = Number(seatNo);
  if (!Number.isInteger(n) || n < 1 || n > b.qty) throw err(`Pick a traveller from 1 to ${b.qty}.`, 400, 'TRAVEL_INVALID');
  return { b, n };
};

const validate = (d, e, now) => {
  const name = str(d.fullName, 120).replace(/\s+/g, ' ');
  if (name.length < 3 || !/^[\p{L}][\p{L} '.-]+$/u.test(name)) throw err('Enter the full name exactly as on the passport.', 400, 'TRAVEL_INVALID');
  const number = str(d.passportNumber, 20).toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z0-9]{6,12}$/.test(number)) throw err('Enter the passport number, 6 to 12 letters and numbers.', 400, 'TRAVEL_INVALID');
  const nationality = str(d.nationality, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(nationality)) throw err('Enter the nationality as a two-letter country code, for example NG.', 400, 'TRAVEL_INVALID');
  const dob = new Date(d.dateOfBirth), expiry = new Date(d.expiryDate);
  if (isNaN(dob) || dob >= now || dob < new Date('1900-01-01')) throw err('Enter a valid date of birth.', 400, 'TRAVEL_INVALID');
  if (isNaN(expiry)) throw err('Enter the passport expiry date.', 400, 'TRAVEL_INVALID');
  if (+expiry < +endOf(e) + 183 * DAY) throw err('Most countries need a passport valid for at least 6 months after you return. Renew it before you travel.', 400, 'TRAVEL_PASSPORT_EXPIRES');
  return { name, number, nationality, dob: dob.toISOString().slice(0, 10), expiry: expiry.toISOString().slice(0, 10) };
};

const submitDetails = async (prisma, user, bookingId, seatNo, details = {}, { now = new Date(), settings = require('../countrySettings.service') } = {}) => {
  const { b, n } = await loadBooking(prisma, user, bookingId, seatNo);
  const clean = validate(details, b.event, now);
  let keep = 30;
  try { keep = (await settings.getEffectiveSettings(user.countryCode || 'NG')).values.travel_traveller_data_keep_days || 30; } catch (_) { /* default */ }
  const data = { payload: seal(clean), last3: clean.number.slice(-3), deleteAfter: new Date(+endOf(b.event) + keep * DAY), deletedAt: null, submittedAt: now };
  const cur = await prisma.travelTraveller.findFirst({ where: { bookingId, seatNo: n } });
  if (cur) await prisma.travelTraveller.updateMany({ where: { id: cur.id }, data });
  else await prisma.travelTraveller.create({ data: { bookingId, eventId: b.eventId, userId: user.id, seatNo: n, docs: {}, ...data } });
  return { seatNo: n, saved: true, last3: data.last3, deleteAfter: data.deleteAfter };
};

const submitDoc = async (prisma, user, bookingId, seatNo, docKey, { fileUrl } = {}, { now = new Date() } = {}) => {
  const { b, n } = await loadBooking(prisma, user, bookingId, seatNo);
  if (!checklist(b.event).some((c) => c.key === docKey)) throw err('That document is not on the list for this trip.', 400, 'TRAVEL_INVALID');
  const url = str(fileUrl, 400);
  const pr = parsePrivateRef(url);   // visas and passport pages are kept PRIVATE: only a private reference from our own upload is accepted
  if (!pr || !pr.publicId.startsWith('runserv/travel/docs/')) throw err('Upload the document from the app first.', 400, 'TRAVEL_DOC_URL');
  let t = await prisma.travelTraveller.findFirst({ where: { bookingId, seatNo: n } });
  if (!t) throw err('Add this traveller\'s passport details first.', 409, 'TRAVEL_NEED_DETAILS');
  const docs = { ...(t.docs || {}), [docKey]: { status: 'SUBMITTED', fileUrl: url, note: null, at: now.toISOString() } };
  await prisma.travelTraveller.updateMany({ where: { id: t.id }, data: { docs } });
  return { seatNo: n, key: docKey, status: 'SUBMITTED' };
};

/** What the customer sees: progress per traveller, never the passport itself (only the last 3 characters). */
const mine = async (prisma, user, bookingId) => {
  const b = await prisma.travelBooking.findFirst({ where: { id: bookingId, userId: user.id }, include: { event: true } });
  if (!b) throw err('Booking not found.', 404, 'TRAVEL_NOT_FOUND');
  if (!b.event.isInternational) return { international: false, travellers: [], checklist: [] };
  const list = checklist(b.event);
  const rows = await prisma.travelTraveller.findMany({ where: { bookingId, deletedAt: null } });
  const travellers = Array.from({ length: b.qty }, (_, i) => {
    const t = rows.find((r) => r.seatNo === i + 1);
    return { seatNo: i + 1, name: (b.attendees || [])[i]?.name || null, detailsSaved: !!t?.payload, last3: t?.last3 || null, deleteAfter: t?.deleteAfter || null,
      docs: list.map((c) => ({ ...c, status: t?.docs?.[c.key]?.status || 'MISSING', note: t?.docs?.[c.key]?.note || null })) };
  });
  return { international: true, canEdit: GOING.includes(b.status), checklist: list, travellers };
};

const logAccess = (prisma, eventId, actorType, actorId, reason, count) => prisma.travelDataAccess.create({ data: { eventId, actorType, actorId, reason, count } });

/** Decrypted traveller list for one event. Staff must give a reason; every call is logged. */
const list = async (prisma, eventId, { actorType, actorId, reason } = {}) => {
  const why = str(reason, 200);
  if (why.length < 5) throw err('Say why you need to see passport details (at least 5 characters).', 400, 'TRAVEL_REASON_REQUIRED');
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e || !e.isInternational) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  const rows = await prisma.travelTraveller.findMany({ where: { eventId, deletedAt: null }, orderBy: { createdAt: 'asc' }, take: 2000 });
  const books = await prisma.travelBooking.findMany({ where: { eventId, status: { in: GOING } }, take: 5000, include: { user: { select: { firstName: true, lastName: true, phone: true } } } });
  const byId = Object.fromEntries(books.map((b) => [b.id, b]));
  await logAccess(prisma, eventId, actorType, actorId, why, rows.length);
  return { event: { id: e.id, title: e.title, startAt: e.startAt }, checklist: checklist(e), travellers: rows.filter((t) => byId[t.bookingId]).map((t) => {
    const p = open(t.payload) || {}; const b = byId[t.bookingId];
    return { id: t.id, ref: b.ref, bookedBy: `${b.user?.firstName || ''} ${b.user?.lastName || ''}`.trim(), phone: b.user?.phone || null, seatNo: t.seatNo, fullName: p.name || null, passportNumber: p.number || null, nationality: p.nationality || null, dateOfBirth: p.dob || null, expiryDate: p.expiry || null, deleteAfter: t.deleteAfter,
      docs: checklist(e).map((c) => ({ ...c, status: t.docs?.[c.key]?.status || 'MISSING', hasFile: !!t.docs?.[c.key]?.fileUrl, note: t.docs?.[c.key]?.note || null })) };
  }) };
};

/** Progress only, no personal data: who still owes details. Safe for staff without a reason. */
const progress = async (prisma, eventId) => {
  const e = await prisma.travelEvent.findUnique({ where: { id: eventId } });
  if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND');
  const list = checklist(e);
  const [books, rows] = await Promise.all([prisma.travelBooking.findMany({ where: { eventId, status: { in: GOING } }, take: 5000 }), prisma.travelTraveller.findMany({ where: { eventId, deletedAt: null }, take: 5000 })]);
  const out = books.map((b) => { const mineRows = rows.filter((r) => r.bookingId === b.id && r.payload); const approved = mineRows.reduce((a, r) => a + list.filter((c) => r.docs?.[c.key]?.status === 'APPROVED').length, 0);
    return { bookingId: b.id, ref: b.ref, seats: b.qty, detailsSaved: mineRows.length, docsApproved: approved, docsExpected: list.length * b.qty }; });
  return { international: !!e.isInternational, checklist: list, bookings: out, seatsTotal: out.reduce((a, x) => a + x.seats, 0), seatsWithDetails: out.reduce((a, x) => a + x.detailsSaved, 0), complete: out.filter((x) => x.detailsSaved >= x.seats && x.docsApproved >= x.docsExpected).length };
};

const reviewDoc = async (prisma, travellerId, docKey, { status, note } = {}, { notify, now = new Date() } = {}) => {
  if (!['APPROVED', 'REJECTED'].includes(status)) throw err('Choose approve or reject.', 400, 'TRAVEL_INVALID');
  const t = await prisma.travelTraveller.findUnique({ where: { id: travellerId } });
  if (!t || t.deletedAt || !t.docs?.[docKey]) throw err('Document not found.', 404, 'TRAVEL_NOT_FOUND');
  if (status === 'REJECTED' && str(note, 200).length < 3) throw err('Say what is wrong so the customer can fix it.', 400, 'TRAVEL_INVALID');
  const docs = { ...t.docs, [docKey]: { ...t.docs[docKey], status, note: status === 'REJECTED' ? str(note, 200) : null, reviewedAt: now.toISOString() } };
  await prisma.travelTraveller.updateMany({ where: { id: t.id }, data: { docs } });
  if (status === 'REJECTED') await notifySafe(notify, { userId: t.userId, title: 'A travel document needs fixing', message: str(note, 200), type: 'TRAVEL', data: { bookingId: t.bookingId } });
  return { id: t.id, key: docKey, status };
};
/** Short-lived link to one private document. Needs a reason, is logged. */
const docLink = async (prisma, travellerId, docKey, { actorType, actorId, reason } = {}, { signer = (ref) => require('../upload.service').signedPrivateUrl(ref, 120) } = {}) => {
  const why = str(reason, 200);
  if (why.length < 5) throw err('Say why you need to open this document.', 400, 'TRAVEL_REASON_REQUIRED');
  const t = await prisma.travelTraveller.findUnique({ where: { id: travellerId } });
  const ref = t && !t.deletedAt ? t.docs?.[docKey]?.fileUrl : null;
  if (!ref) throw err('Document not found.', 404, 'TRAVEL_NOT_FOUND');
  await logAccess(prisma, t.eventId, actorType, actorId, `${why} (document ${docKey})`, 1);
  return signer(ref);
};
const eventOfTraveller = async (prisma, travellerId) => { const t = await prisma.travelTraveller.findUnique({ where: { id: travellerId } }); return t ? t.eventId : null; };

/** Deletes passport details and document links once the keep period is over, or when the booking is no longer going. */
const purgeSweep = async (prisma, { now = new Date(), deleteFile = (r) => require('../upload.service').deletePrivate(r) } = {}) => {
  const wipe = { payload: null, last3: null, docs: null, deletedAt: now };
  const files = async (where) => { for (const t of await prisma.travelTraveller.findMany({ where: { deletedAt: null, ...where }, take: 1000 })) for (const d of Object.values(t.docs || {})) if (d?.fileUrl) await Promise.resolve(deleteFile(d.fileUrl)).catch(() => {}); };
  await files({ deleteAfter: { lte: now } });
  const a = await prisma.travelTraveller.updateMany({ where: { deletedAt: null, deleteAfter: { lte: now } }, data: wipe });
  const live = await prisma.travelTraveller.findMany({ where: { deletedAt: null }, take: 1000 });
  let n = a.count;
  if (live.length) {
    const ids = [...new Set(live.map((t) => t.bookingId))];
    const going = new Set((await prisma.travelBooking.findMany({ where: { id: { in: ids }, status: { in: GOING } } })).map((b) => b.id));
    const dead = live.filter((t) => !going.has(t.bookingId)).map((t) => t.id);
    for (const t of live.filter((x) => dead.includes(x.id))) for (const d of Object.values(t.docs || {})) if (d?.fileUrl) await Promise.resolve(deleteFile(d.fileUrl)).catch(() => {});
    if (dead.length) n += (await prisma.travelTraveller.updateMany({ where: { id: { in: dead } }, data: wipe })).count;
  }
  return n;
};

// ── vacation quote requests ──
const requestVacation = async (prisma, user, d = {}, { now = new Date() } = {}) => {
  const destination = str(d.destination, 120);
  if (destination.length < 2) throw err('Where would you like to go?', 400, 'TRAVEL_INVALID');
  const travellers = Math.round(Number(d.travellers || 1));
  if (!(travellers >= 1 && travellers <= 20)) throw err('Travellers must be 1 to 20.', 400, 'TRAVEL_INVALID');
  const fromDate = d.fromDate ? new Date(d.fromDate) : null, toDate = d.toDate ? new Date(d.toDate) : null;
  if ((fromDate && isNaN(fromDate)) || (toDate && isNaN(toDate)) || (fromDate && fromDate < now) || (fromDate && toDate && toDate < fromDate)) throw err('Check your travel dates.', 400, 'TRAVEL_INVALID');
  const budget = d.budget === undefined || d.budget === '' || d.budget === null ? null : Math.round(Number(d.budget) * 100) / 100;
  if (budget !== null && !(budget > 0)) throw err('Budget must be more than zero.', 400, 'TRAVEL_INVALID');
  if ((await prisma.travelVacationRequest.count({ where: { userId: user.id, status: 'OPEN' } })) >= 3) throw err('You already have 3 open requests. Wait for a reply first.', 429, 'TRAVEL_TOO_MANY');
  const r = await prisma.travelVacationRequest.create({ data: { userId: user.id, destination, travellers, fromDate, toDate, budget, notes: str(d.notes, 1000) || null } });
  return { id: r.id, status: r.status };
};
const myVacations = (prisma, user) => prisma.travelVacationRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 30 });
const adminVacations = async (prisma, { status } = {}) => {
  const rows = await prisma.travelVacationRequest.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200, include: { user: { select: { firstName: true, lastName: true, phone: true, email: true } } } });
  return rows.map((r) => ({ ...r, budget: r.budget == null ? null : Number(r.budget), replyAmount: r.replyAmount == null ? null : Number(r.replyAmount) }));
};
const replyVacation = async (prisma, id, { reply, amount, close } = {}, { notify, now = new Date() } = {}) => {
  const r = await prisma.travelVacationRequest.findUnique({ where: { id } });
  if (!r) throw err('Request not found.', 404, 'TRAVEL_NOT_FOUND');
  const text = str(reply, 1500);
  if (close && !text) { await prisma.travelVacationRequest.updateMany({ where: { id }, data: { status: 'CLOSED' } }); return { id, status: 'CLOSED' }; }
  if (text.length < 5) throw err('Write the reply for the customer.', 400, 'TRAVEL_INVALID');
  const a = amount === undefined || amount === '' || amount === null ? null : Math.round(Number(amount) * 100) / 100;
  if (a !== null && !(a > 0)) throw err('Amount must be more than zero.', 400, 'TRAVEL_INVALID');
  await prisma.travelVacationRequest.updateMany({ where: { id }, data: { status: close ? 'CLOSED' : 'QUOTED', reply: text, replyAmount: a, repliedAt: now } });
  await notifySafe(notify, { userId: r.userId, title: 'Your holiday request has a reply', message: text.slice(0, 140), type: 'TRAVEL', data: { vacationId: id } });
  return { id, status: close ? 'CLOSED' : 'QUOTED' };
};

module.exports = { checklist, submitDetails, submitDoc, mine, list, progress, reviewDoc, docLink, eventOfTraveller, purgeSweep, requestVacation, myVacations, adminVacations, replyVacation, seal, open };
