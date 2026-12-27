'use strict';
// Women-only Tag along trips. A tick-box would let anyone in, so a woman proves it once: she takes a selfie, staff look at it and
// approve or decline. Only VERIFIED women can book or offer a women-only route. Staff can take the badge away (a report, a mistake);
// that cancels her women-only trips and routes with refunds.
const { AppError } = require('../../middleware/errorHandler');
const { parsePrivateRef } = require('../../utils/storageRef');

const err = (msg, status, code) => Object.assign(new AppError(msg, status), { code });
const FOLDER = 'runserv/tag/selfies/';
const ID_FOLDER = 'runserv/tag/ids/';
const idOk = (ref) => { const r = parsePrivateRef(ref); return !!r && r.publicId.startsWith(ID_FOLDER); };
const selfieOk = (ref) => { const r = parsePrivateRef(ref); return !!r && r.publicId.startsWith(FOLDER); };

const status = async (prisma, user, { settings = require('../countrySettings.service') } = {}) => {
  const { values } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { womenStatus: true, womenReviewNote: true, womenVerifiedAt: true } });
  return { enabled: values.tag_women_only_enabled === true, status: u?.womenStatus || null, note: u?.womenStatus === 'REJECTED' ? u.womenReviewNote || null : null, verifiedAt: u?.womenVerifiedAt || null };
};

const submit = async (prisma, user, { selfieUrl, idUrl } = {}, { settings = require('../countrySettings.service') } = {}) => {
  const { values } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  if (values.tag_women_only_enabled !== true) throw err('Women-only trips are not available yet.', 409, 'TAG_WOMEN_OFF');
  if (!selfieOk(selfieUrl)) throw err('Please take a clear selfie.', 400, 'TAG_WOMEN_SELFIE');
  if (!idOk(idUrl)) throw err('Please add a photo of your ID that shows your face.', 400, 'TAG_WOMEN_ID');
  const u = await prisma.user.findUnique({ where: { id: user.id }, select: { womenStatus: true, phoneVerifiedAt: true } });
  if (!u?.phoneVerifiedAt) throw err('Verify your phone number first.', 403, 'TAG_PHONE_REQUIRED');
  if (u.womenStatus === 'VERIFIED') throw err('You are already verified.', 409, 'TAG_WOMEN_DONE');
  if (u.womenStatus === 'PENDING') throw err('Your selfie is already being reviewed.', 409, 'TAG_WOMEN_PENDING');
  await prisma.user.update({ where: { id: user.id }, data: { womenStatus: 'PENDING', womenSelfieUrl: selfieUrl, womenIdUrl: idUrl, womenReviewNote: null } });
  return { status: 'PENDING' };
};

const isVerified = async (prisma, userId) => (await prisma.user.findUnique({ where: { id: userId }, select: { womenStatus: true } }))?.womenStatus === 'VERIFIED';

// ── Staff ────────────────────────────────────────────────────────────────────
const queue = async (prisma, { status: st = 'PENDING', page = 1 } = {}) => {
  const where = { womenStatus: ['PENDING', 'VERIFIED', 'REJECTED'].includes(st) ? st : 'PENDING' };
  const rows = await prisma.user.findMany({ where, orderBy: { updatedAt: 'asc' }, skip: (page - 1) * 30, take: 30, select: { id: true, firstName: true, lastName: true, phone: true, countryCode: true, womenStatus: true, womenVerifiedAt: true, womenReviewNote: true } });
  return { requests: rows.map((u) => ({ userId: u.id, name: `${u.firstName || ''} ${u.lastName || ''}`.trim(), phone: u.phone, countryCode: u.countryCode, status: u.womenStatus, verifiedAt: u.womenVerifiedAt, note: u.womenReviewNote })), page };
};

const review = async (prisma, { userId, action, admin, note, notify, audit, now = new Date() }) => {
  if (!['approve', 'reject', 'revoke'].includes(action)) throw err('Unknown action.', 400, 'TAG_BAD_ACTION');
  const text = String(note || '').trim().slice(0, 300);
  if (action !== 'approve' && text.length < 5) throw err('Please give a short note.', 400, 'TAG_REASON_REQUIRED');
  const from = action === 'revoke' ? 'VERIFIED' : 'PENDING';
  const to = action === 'approve' ? 'VERIFIED' : 'REJECTED';
  const r = await prisma.user.updateMany({ where: { id: userId, womenStatus: from }, data: { womenStatus: to, womenReviewNote: text || null, womenReviewedBy: admin.id, womenVerifiedAt: action === 'approve' ? now : null } });
  if (r.count !== 1) throw err('This request is not in the right state. Please refresh.', 409, 'TAG_BAD_STATE');
  let cancelled = { trips: 0, bookings: 0 };
  if (action === 'revoke') cancelled = await cascadeRevoke(prisma, userId, { notify, now });
  if (audit) await audit({ userId: admin.id, action: `tag_women_${action}`, entityType: 'user', entityId: userId, details: { note: text || null, ...cancelled } });
  if (notify) await Promise.resolve(notify({ userId, title: action === 'approve' ? 'You are verified' : 'Women-only trips', message: action === 'approve' ? 'You can now book and offer women-only Tag along trips.' : (action === 'reject' ? `We could not verify your selfie: ${text} You can send a new one.` : 'Your women-only access was removed. Contact support if this is a mistake.'), type: 'TAG_WOMEN', data: { status: to } })).catch(() => {});
  return { userId, status: to, ...cancelled };
};

/** She lost the badge: her women-only routes close (booked riders are refunded) and her booked women-only seats are refunded. */
const cascadeRevoke = async (prisma, userId, { notify, now = new Date() } = {}) => {
  const out = { trips: 0, bookings: 0 };
  const host = await prisma.tagHost.findUnique({ where: { userId }, select: { id: true } });
  if (host) {
    const routes = await prisma.tagRoute.findMany({ where: { hostId: host.id, womenOnly: true, status: { in: ['ACTIVE', 'PAUSED', 'PENDING_REVIEW'] } } });
    const routeSvc = require('./tagRoute.service');
    for (const route of routes) {
      try { const c = await routeSvc.changeStatus(prisma, { route, action: 'close', notify, admin: { id: 'system' }, note: 'women-only access removed', now }); out.trips += c.cancelledTrips || 0; } catch (_) { /* the sweeps pick up the rest */ }
    }
  }
  const held = await prisma.tagBooking.findMany({ where: { commuterId: userId, status: 'HELD', trip: { route: { womenOnly: true }, departAt: { gt: now } } }, include: { trip: true }, take: 100 });
  const cancel = require('./tagCancel.service');
  for (const b of held) {
    try { await cancel.refundHeldBooking(prisma, b, { walletOps: require('../walletOps'), actorId: null, reason: 'women-only access removed', type: 'ADMIN_REFUND', now, freeTheSeat: true }); out.bookings += 1; } catch (_) { /* swept later */ }
  }
  return out;
};

module.exports = { status, submit, isVerified, queue, review, cascadeRevoke };
