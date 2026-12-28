'use strict';
// Support tickets: categories, the booking a ticket is about, and the urgent path for safety reports.
// Safety reports are always URGENT, and the duty officers are alerted through the ops alert channel (in-app, plus the webhook if set),
// not left waiting in the normal queue. The alert carries only the ticket number and booking reference.
const err = (m, s = 400, c = 'SUPPORT_INVALID') => Object.assign(new Error(m), { status: s, statusCode: s, code: c });
const CATEGORIES = ['account', 'payment', 'ride', 'delivery', 'tag_along', 'travel', 'company', 'safety', 'technical', 'other'];
const REF_TYPES = ['TRAVEL_BOOKING', 'TAG_BOOKING'];

/** Checks the booking really belongs to this customer. Returns the three ref fields (or nulls). */
const resolveRef = async (prisma, user, { refType, refId } = {}) => {
  if (!refType && !refId) return { refType: null, refId: null, refLabel: null };
  if (!REF_TYPES.includes(refType) || !refId || String(refId).length > 64) throw err('That booking could not be attached.');
  const row = refType === 'TRAVEL_BOOKING'
    ? await prisma.travelBooking.findFirst({ where: { id: String(refId), userId: user.id }, select: { id: true, ref: true } })
    : await prisma.tagBooking.findFirst({ where: { id: String(refId), commuterId: user.id }, select: { id: true, reference: true } });
  if (!row) throw err('We could not find that booking on your account.', 404, 'SUPPORT_REF_NOT_FOUND');
  return { refType, refId: row.id, refLabel: row.ref || row.reference };
};

/** Turns the request body into the ticket fields. Safety is forced to urgent. */
const prepare = async (prisma, user, body = {}) => {
  const category = String(body.category || '');
  if (!CATEGORIES.includes(category)) throw err('Choose a category.');
  const priority = category === 'safety' ? 'urgent' : (['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : 'medium');
  const ref = await resolveRef(prisma, user, body);
  return { category, priority, ...ref };
};

const raiseSafety = async (ticket, { opsAlert = require('./opsAlert.service') } = {}) => {
  if (ticket.category !== 'safety') return false;
  try {
    await opsAlert.raiseAndDeliver({ kind: 'SUPPORT_SAFETY', dedupeKey: `support-safety:${ticket.id}`, severity: 'CRITICAL', title: 'Safety report', message: `Ticket ${ticket.ticketNumber}${ticket.refLabel ? ` (${ticket.refLabel})` : ''}. Call the customer now.`, data: { ticketId: ticket.id } });
    return true;
  } catch (e) { console.error('[support] safety alert failed:', e.message); return false; }
};

module.exports = { CATEGORIES, REF_TYPES, resolveRef, prepare, raiseSafety };
