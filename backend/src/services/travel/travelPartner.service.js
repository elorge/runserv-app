'use strict';
// Travel partners (licensed operators such as Movejeje) and the people who sign in to approve on their behalf.
const err = (m, s = 400, c = 'TRAVEL_INVALID') => Object.assign(new Error(m), { status: s, statusCode: s, code: c });
const ROLES = ['OWNER', 'APPROVER', 'VIEWER'];
const str = (v, n) => (v === undefined ? undefined : v === null || v === '' ? null : String(v).trim().slice(0, n));

const clean = (i, { create = false } = {}) => {
  const d = {};
  const set = (k, v) => { if (v !== undefined) d[k] = v; };
  set('name', i.name === undefined ? undefined : String(i.name).trim().slice(0, 120));
  set('legalName', str(i.legalName, 160)); set('rcNumber', str(i.rcNumber, 40)); set('licenceType', str(i.licenceType, 80));
  set('licenceNumber', str(i.licenceNumber, 80)); set('licenceDocUrl', str(i.licenceDocUrl, 600));
  if (i.licenceExpiresAt !== undefined) set('licenceExpiresAt', i.licenceExpiresAt ? new Date(i.licenceExpiresAt) : null);
  set('contactEmail', str(i.contactEmail, 160)); set('phone', str(i.phone, 40)); set('notes', str(i.notes, 4000));
  if (i.status !== undefined) { if (!['ACTIVE', 'SUSPENDED'].includes(i.status)) throw err('Status must be ACTIVE or SUSPENDED.'); d.status = i.status; }
  for (const k of ['forfeitRunservSharePercent', 'marginPercent']) if (i[k] !== undefined) { const v = Number(i[k]); if (!(v >= 0 && v <= 100)) throw err('Percentages must be 0 to 100.'); d[k] = v; }
  if (create && (!d.name || d.name.length < 2)) throw err('Give the partner a name.');
  if (create && d.marginPercent === undefined) throw err('Set the Runserv commission percent for this partner (0 to 100). It decides how much Runserv earns on their events.', 400, 'TRAVEL_MARGIN_REQUIRED');
  if (i.marginPercent !== undefined && (i.marginPercent === null || i.marginPercent === '')) throw err('The commission percent cannot be empty.', 400, 'TRAVEL_MARGIN_REQUIRED');
  if (d.name !== undefined && d.name.length < 2) throw err('Give the partner a name.');
  if (d.licenceExpiresAt && Number.isNaN(+d.licenceExpiresAt)) throw err('Licence expiry is not a valid date.');
  return d;
};

const create = (prisma, input) => prisma.travelPartner.create({ data: clean(input, { create: true }) });
const update = async (prisma, id, input) => { await get(prisma, id); return prisma.travelPartner.update({ where: { id }, data: clean(input) }); };
const get = async (prisma, id) => { const p = await prisma.travelPartner.findUnique({ where: { id }, include: { users: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } } } }); if (!p) throw err('Partner not found.', 404, 'TRAVEL_PARTNER_NOT_FOUND'); return p; };
const list = (prisma) => prisma.travelPartner.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { users: true, events: true } } } });

/** Add a person by email or phone. They must already have a Runserv account. One person belongs to one partner. */
const addUser = async (prisma, partnerId, { email, phone, role = 'APPROVER' }) => {
  await get(prisma, partnerId);
  if (!ROLES.includes(role)) throw err('Role must be OWNER, APPROVER or VIEWER.');
  const e = email ? String(email).trim().toLowerCase() : null; const p = phone ? String(phone).trim() : null;
  if (!e && !p) throw err('Give the email or phone number the person signed up with.');
  const user = await prisma.user.findFirst({ where: { OR: [e ? { email: e } : null, p ? { phone: p } : null].filter(Boolean) }, select: { id: true } });
  if (!user) throw err('No Runserv account matches that. Ask them to sign up in the Runserv app first.', 404, 'TRAVEL_USER_NOT_FOUND');
  const existing = await prisma.travelPartnerUser.findUnique({ where: { userId: user.id } });
  if (existing && existing.partnerId !== partnerId) throw err('That person already belongs to another partner.', 409, 'TRAVEL_USER_TAKEN');
  return prisma.travelPartnerUser.upsert({ where: { userId: user.id }, update: { role }, create: { partnerId, userId: user.id, role } });
};
const removeUser = async (prisma, partnerId, userId) => { const r = await prisma.travelPartnerUser.findUnique({ where: { userId } }); if (!r || r.partnerId !== partnerId) throw err('That person is not on this partner.', 404, 'TRAVEL_USER_NOT_FOUND'); await prisma.travelPartnerUser.delete({ where: { userId } }); return { removed: true }; };

/** Who is this signed-in user for Travel? null when they are not a partner user or the partner is suspended. */
const membership = async (prisma, userId) => {
  const m = await prisma.travelPartnerUser.findUnique({ where: { userId }, include: { partner: { select: { id: true, name: true, status: true } } } });
  if (!m || !m.partner || m.partner.status !== 'ACTIVE') return null;
  return { partnerId: m.partner.id, partnerName: m.partner.name, role: m.role };
};

const partnerEvents = (prisma, partnerId, { status } = {}) => prisma.travelEvent.findMany({ where: { partnerId, ...(status ? { status } : { OR: [{ status: { not: 'DRAFT' } }, { partnerApproval: 'REJECTED' }] }) }, orderBy: { startAt: 'asc' }, take: 200 });
// Partners see what they need to decide on. Never the internal notes or staff ids.
const partnerView = (e) => ({ id: e.id, title: e.title, category: e.category, summary: e.summary, description: e.description, coverUrl: e.coverUrl, city: e.city, venueName: e.venueName, venueAddress: e.venueAddress, startAt: e.startAt, endAt: e.endAt, capacity: e.capacity, seatsTaken: e.seatsTaken, price: Number(e.price), currency: e.currency, includes: e.includes || [], excludes: e.excludes || [], itinerary: e.itinerary || [], isInternational: e.isInternational, destinationCountry: e.destinationCountry, travelDocsRequired: e.travelDocsRequired || [], status: e.status, partnerApproval: e.partnerApproval, partnerNote: e.partnerNote, partnerApprovedAt: e.partnerApprovedAt });

module.exports = { create, update, get, list, addUser, removeUser, membership, partnerEvents, partnerView, ROLES };
