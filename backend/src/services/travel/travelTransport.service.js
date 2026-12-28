'use strict';
// Transport for an event: pickup points (set by staff), the shuttles and drivers that serve them (a fleet partner's details, kept as text),
// the manifest the driver and the partner use, boarding marks, and event-day updates pushed to everyone who is going.
// Paying for a shuttle is an ordinary event "extra" flagged transport:true, so it follows the same plan and refund rules as any other extra.
const crypto = require('crypto');
const B = require('./travelBooking.service');
const { err } = B;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const GOING = ['RESERVED', 'PAID', 'COMPLETED', 'NO_SHOW'];
const NOTIFY = ['RESERVED', 'PAID'];
const KINDS = ['INFO', 'DELAY', 'URGENT'];
const notifySafe = async (notify, p) => { try { await notify?.(p); } catch (_) { /* never blocks */ } };

const cleanPickups = (list) => {
  const arr = Array.isArray(list) ? list : [];
  if (arr.length > 12) throw err('At most 12 pickup points.', 400, 'TRAVEL_INVALID');
  const seen = new Set();
  return arr.map((x) => {
    const name = str(x?.name, 60);
    if (name.length < 2) throw err('Each pickup point needs a name.', 400, 'TRAVEL_INVALID');
    const time = str(x?.time, 5);
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw err(`Pickup time for "${name}" must look like 06:30.`, 400, 'TRAVEL_INVALID');
    const id = /^[a-z0-9]{4,12}$/.test(String(x?.id || '')) ? x.id : crypto.randomBytes(3).toString('hex');
    if (seen.has(id)) throw err('Duplicate pickup point.', 400, 'TRAVEL_INVALID'); seen.add(id);
    return { id, name, address: str(x?.address, 120), time };
  });
};
const eventOr404 = async (prisma, eventId) => { const e = await prisma.travelEvent.findUnique({ where: { id: eventId } }); if (!e) throw err('Event not found.', 404, 'TRAVEL_NOT_FOUND'); return e; };

const setPickups = async (prisma, eventId, list) => {
  const e = await eventOr404(prisma, eventId);
  if (['CANCELLED', 'COMPLETED'].includes(e.status)) throw err('This event has ended.', 409, 'TRAVEL_BAD_STATUS');
  const next = cleanPickups(list);
  const keep = new Set(next.map((p) => p.id));
  const used = await prisma.travelBooking.findMany({ where: { eventId, pickupId: { not: null }, status: { in: ['HELD', ...GOING] } }, select: { pickupId: true } });
  const gone = (e.pickupPoints || []).find((p) => !keep.has(p.id) && used.some((u) => u.pickupId === p.id));
  if (gone) throw err(`"${gone.name}" already has people booked for it. Move them first or keep it.`, 409, 'TRAVEL_PICKUP_IN_USE');
  await prisma.travelEvent.update({ where: { id: eventId }, data: { pickupPoints: next } });
  return next;
};

/** Used by hold(): returns { pickupId, pickupPoint } or throws. A pickup is required when a transport extra is chosen and the event has points. */
const resolvePickup = (e, input, picked) => {
  const points = Array.isArray(e.pickupPoints) ? e.pickupPoints : [];
  const needs = (Array.isArray(e.extras) ? e.extras : []).some((x) => x.transport && picked.some((p) => p.name === x.name));
  if (input.pickupId) {
    const p = points.find((x) => x.id === input.pickupId);
    if (!p) throw err('That pickup point is not available.', 400, 'TRAVEL_BAD_PICKUP');
    return { pickupId: p.id, pickupPoint: p.name };
  }
  if (needs && points.length) throw err('Choose where we should pick you up.', 400, 'TRAVEL_PICKUP_REQUIRED');
  return { pickupId: null, pickupPoint: input.pickupPoint ? str(input.pickupPoint, 120) : null };
};

// ── shuttles ──
const phone = (v) => { const s = str(v, 20); if (s && !/^[+0-9 ()-]{7,20}$/.test(s)) throw err('The driver phone number does not look right.', 400, 'TRAVEL_INVALID'); return s || null; };
const addShuttle = async (prisma, eventId, input = {}) => {
  const e = await eventOr404(prisma, eventId);
  const label = str(input.label, 60); if (label.length < 2) throw err('Give the shuttle a name, for example Bus 1.', 400, 'TRAVEL_INVALID');
  if (input.pickupId && !(e.pickupPoints || []).some((p) => p.id === input.pickupId)) throw err('That pickup point does not exist.', 400, 'TRAVEL_BAD_PICKUP');
  const seats = input.seats === undefined || input.seats === null || input.seats === '' ? null : Math.round(Number(input.seats));
  if (seats !== null && !(seats >= 1 && seats <= 200)) throw err('Seats must be between 1 and 200.', 400, 'TRAVEL_INVALID');
  if ((await prisma.travelShuttle.count({ where: { eventId } })) >= 30) throw err('That is enough shuttles for one event.', 409, 'TRAVEL_INVALID');
  return prisma.travelShuttle.create({ data: { eventId, pickupId: input.pickupId || null, label, fleetName: str(input.fleetName, 80) || null, driverName: str(input.driverName, 80) || null, driverPhone: phone(input.driverPhone), plate: str(input.plate, 20).toUpperCase() || null, seats } });
};
const listShuttles = (prisma, eventId) => prisma.travelShuttle.findMany({ where: { eventId }, orderBy: { createdAt: 'asc' }, take: 60 });
const removeShuttle = async (prisma, id) => { await prisma.travelShuttle.deleteMany({ where: { id } }); return { removed: true }; };

// ── manifest ──
const manifest = async (prisma, eventId) => {
  const e = await eventOr404(prisma, eventId);
  const points = Array.isArray(e.pickupPoints) ? e.pickupPoints : [];
  const [rows, shuttles] = await Promise.all([prisma.travelBooking.findMany({ where: { eventId, status: { in: GOING } }, orderBy: { createdAt: 'asc' }, take: 5000, include: { user: { select: { firstName: true, lastName: true, phone: true } } } }), listShuttles(prisma, eventId)]);
  const person = (b) => ({ bookingId: b.id, ref: b.ref, name: `${b.user?.firstName || ''} ${b.user?.lastName || ''}`.trim(), phone: b.user?.phone || null, seats: b.qty, names: (b.attendees || []).map((a) => a.name), status: b.status, fullyPaid: Number(b.paidTotal) >= Number(b.total), boarded: !!b.boardedAt });
  const groups = points.map((p) => ({ pickup: p, shuttles: shuttles.filter((s) => s.pickupId === p.id), people: rows.filter((b) => b.pickupId === p.id).map(person) }));
  const other = rows.filter((b) => !b.pickupId || !points.some((p) => p.id === b.pickupId));
  groups.push({ pickup: { id: null, name: 'Own transport or not chosen', address: '', time: '' }, shuttles: shuttles.filter((s) => !s.pickupId), people: other.map((b) => ({ ...person(b), pickupText: b.pickupPoint || null })) });
  return { event: { id: e.id, title: e.title, startAt: e.startAt }, groups: groups.map((g) => ({ ...g, seats: g.people.reduce((a, x) => a + x.seats, 0), boarded: g.people.filter((x) => x.boarded).reduce((a, x) => a + x.seats, 0) })) };
};
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const manifestCsv = async (prisma, eventId) => {
  const m = await manifest(prisma, eventId);
  const lines = [['Pickup point', 'Time', 'Ref', 'Name', 'Phone', 'Seats', 'Who is going', 'Paid in full', 'Boarded'].join(',')];
  for (const g of m.groups) for (const p of g.people) lines.push([g.pickup.name, g.pickup.time, p.ref, p.name, p.phone, p.seats, p.names.join(' / '), p.fullyPaid ? 'Yes' : 'No', p.boarded ? 'Yes' : 'No'].map(csvCell).join(','));
  return lines.join('\n');
};
const board = async (prisma, bookingId, on, { staffId, now = new Date() } = {}) => {
  const b = await prisma.travelBooking.findUnique({ where: { id: bookingId } });
  if (!b || !GOING.includes(b.status)) throw err('Booking not found.', 404, 'TRAVEL_NOT_FOUND');
  await prisma.travelBooking.updateMany({ where: { id: bookingId }, data: { boardedAt: on ? now : null } });
  await B.addEvent(prisma, bookingId, on ? 'BOARDED' : 'BOARD_UNDONE', null, staffId);
  return { bookingId, boarded: !!on };
};

// ── event-day updates ──
const postUpdate = async (prisma, eventId, { message, kind } = {}, { actorId, notify, now = new Date() } = {}) => {
  const e = await eventOr404(prisma, eventId);
  if (['DRAFT', 'CANCELLED'].includes(e.status)) throw err('Updates can be sent for live events.', 409, 'TRAVEL_BAD_STATUS');
  const text = str(message, 280); if (text.length < 3) throw err('Write the update.', 400, 'TRAVEL_INVALID');
  const k = KINDS.includes(kind) ? kind : 'INFO';
  const recent = await prisma.travelUpdate.count({ where: { eventId, createdAt: { gte: new Date(+now - 3600000) } } });
  if (recent >= 10) throw err('You have sent 10 updates in the last hour. Please wait a little.', 429, 'TRAVEL_UPDATE_RATE');
  const u = await prisma.travelUpdate.create({ data: { eventId, kind: k, message: text, createdById: actorId || null, createdAt: now } });
  const people = await prisma.travelBooking.findMany({ where: { eventId, status: { in: NOTIFY } }, select: { userId: true }, take: 5000 });
  const ids = [...new Set(people.map((p) => p.userId))];
  for (const userId of ids) await notifySafe(notify, { userId, title: k === 'URGENT' ? `Important: ${e.title}` : e.title, message: text, type: 'TRAVEL', data: { eventId, updateId: u.id } });
  await prisma.travelUpdate.updateMany({ where: { id: u.id }, data: { notified: ids.length } });
  return { ...u, notified: ids.length };
};
const listUpdates = (prisma, eventId) => prisma.travelUpdate.findMany({ where: { eventId }, orderBy: { createdAt: 'desc' }, take: 30 });

/** What the traveller sees on their trip: their pickup, the shuttle for it, and the updates. */
const tripInfo = async (prisma, user, bookingId) => {
  const b = await B.loadOwn(prisma, user, bookingId, { event: true });
  const points = Array.isArray(b.event.pickupPoints) ? b.event.pickupPoints : [];
  const pickup = points.find((p) => p.id === b.pickupId) || null;
  const shuttles = pickup ? (await listShuttles(prisma, b.eventId)).filter((s) => s.pickupId === pickup.id || !s.pickupId) : [];
  const live = ['RESERVED', 'PAID', 'COMPLETED', 'NO_SHOW'].includes(b.status);
  return { pickup, pickupText: b.pickupPoint || null, boarded: !!b.boardedAt, shuttles: live ? shuttles.map((s) => ({ label: s.label, fleetName: s.fleetName, driverName: s.driverName, driverPhone: s.driverPhone, plate: s.plate })) : [], updates: live ? (await listUpdates(prisma, b.eventId)).map((u) => ({ id: u.id, kind: u.kind, message: u.message, at: u.createdAt })) : [] };
};

module.exports = { setPickups, resolvePickup, cleanPickups, addShuttle, listShuttles, removeShuttle, manifest, manifestCsv, board, postUpdate, listUpdates, tripInfo };
