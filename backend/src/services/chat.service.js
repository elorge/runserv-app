// backend/src/services/chat.service.js
// In-app chat between the two people on one trip. Rules:
//  - only the two people on the trip can read or write; the admin switch (SystemSettings "chat.config") must be Live (default OFF)
//  - opens when a driver/partner accepts; read-only for `readOnlyMinutes` after the trip ends, then closed
//  - 500 characters, `perMinute` messages a minute per sender, a retry with the same clientId never duplicates
//  - quick replies are sent as a code (quickKey) so each side reads them in their own language
//  - a message that looks like a phone number is flagged (kept, marked) or blocked, as the admin chooses
'use strict';
const prisma = require('../lib/prisma');
const { AppError } = require('../middleware/errorHandler');
const settings = require('./featureSettings');

const KEY = 'chat.config';
const QUICK_KEYS = ['OUTSIDE', 'TWO_MIN', 'CALL_ME', 'WHICH_GATE', 'COMING_DOWN', 'CANT_FIND', 'WAIT_PLEASE', 'THANKS'];
const KINDS = { RIDE: { live: ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'], ended: ['COMPLETED', 'CANCELLED'] },
  DELIVERY: { live: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'], ended: ['DELIVERED', 'CANCELLED', 'FAILED', 'RETURNED'] } };
const MAX_LEN = 500;
const ID = /^[0-9a-zA-Z-]{8,64}$/;

const config = async () => {
  const s = await settings.read(KEY);
  return {
    enabled: s.enabled === true,
    readOnlyMinutes: settings.clampNum(s.readOnlyMinutes, 0, 1440, 30),
    retentionDays: settings.clampNum(s.retentionDays, 7, 730, 90),
    perMinute: settings.clampNum(s.perMinute, 1, 60, 20),
    phoneHandling: s.phoneHandling === 'BLOCK' ? 'BLOCK' : 'FLAG',
  };
};
exports.config = config;

/** Looks like a phone number being shared (7+ digits once spaces, dots, dashes and brackets are removed). */
const looksLikePhone = (t) => /\d{7,}/.test(String(t).replace(/[\s.\-()+]/g, ''));
exports.looksLikePhone = looksLikePhone;

const loadTrip = async (kind, id) => {
  if (!ID.test(String(id || ''))) return null;
  if (kind === 'RIDE') {
    const r = await prisma.ride.findUnique({ where: { id }, select: { customerId: true, driverId: true, status: true, updatedAt: true } });
    return r && r.driverId ? { a: r.customerId, b: r.driverId, status: r.status, updatedAt: r.updatedAt } : null;
  }
  const d = await prisma.delivery.findUnique({ where: { id }, select: { customerId: true, partnerId: true, status: true, updatedAt: true } });
  return d && d.partnerId ? { a: d.customerId, b: d.partnerId, status: d.status, updatedAt: d.updatedAt } : null;
};

/** -> { otherId, canSend, cfg }. Throws 404 for anyone who is not on the trip (never reveals the trip exists). */
const access = async (userId, kindRaw, tripId) => {
  const kind = String(kindRaw || '').toUpperCase();
  if (!KINDS[kind]) throw new AppError('Chat not found', 404);
  const cfg = await config();
  if (!cfg.enabled) throw new AppError('Chat is not available right now', 404);
  const trip = await loadTrip(kind, tripId);
  if (!trip || ![trip.a, trip.b].includes(userId)) throw new AppError('Chat not found', 404);
  const live = KINDS[kind].live.includes(trip.status);
  const ended = KINDS[kind].ended.includes(trip.status);
  const withinGrace = ended && Date.now() - new Date(trip.updatedAt).getTime() <= cfg.readOnlyMinutes * 60 * 1000;
  if (!live && !withinGrace) throw new AppError('This chat has closed', 410);
  return { kind, otherId: userId === trip.a ? trip.b : trip.a, canSend: live, cfg };
};
exports.access = access;

const shape = (m) => ({ id: m.id, senderId: m.senderId, body: m.body, quickKey: m.quickKey, flagged: m.flagged, readAt: m.readAt, createdAt: m.createdAt, clientId: m.clientId });

exports.list = async (user, kind, tripId, { after } = {}) => {
  const a = await access(user.id, kind, tripId);
  const where = { kind: a.kind, tripId };
  if (after && !Number.isNaN(Date.parse(after))) where.createdAt = { gt: new Date(after) };
  const rows = await prisma.tripMessage.findMany({ where, orderBy: { createdAt: 'asc' }, take: 200 });
  const unread = await prisma.tripMessage.count({ where: { kind: a.kind, tripId, senderId: { not: user.id }, readAt: null } });
  return { messages: rows.map(shape), canSend: a.canSend, unread, quickKeys: QUICK_KEYS, maxLength: MAX_LEN };
};

/** Returns { message, otherId, kind } so the controller can push it over the socket. */
exports.send = async (user, kind, tripId, { body, quickKey, clientId } = {}) => {
  const a = await access(user.id, kind, tripId);
  if (!a.canSend) throw new AppError('This trip has ended, so you can no longer send messages', 409);
  let text; let qk = null;
  if (quickKey) {
    if (!QUICK_KEYS.includes(quickKey)) throw new AppError('Unknown quick reply', 400);
    qk = quickKey; text = quickKey; // the app shows the translated text for the code
  } else {
    text = String(body || '').trim();
    if (!text) throw new AppError('Message is empty', 400);
    if (text.length > MAX_LEN) throw new AppError(`Messages can be at most ${MAX_LEN} characters`, 400);
  }
  const cid = clientId ? String(clientId).slice(0, 64) : null;
  if (cid) {
    const dupe = await prisma.tripMessage.findUnique({ where: { senderId_clientId: { senderId: user.id, clientId: cid } } });
    if (dupe) return { message: shape(dupe), otherId: a.otherId, kind: a.kind, duplicate: true };
  }
  const recent = await prisma.tripMessage.count({ where: { senderId: user.id, createdAt: { gt: new Date(Date.now() - 60 * 1000) } } });
  if (recent >= a.cfg.perMinute) throw new AppError('You are sending messages too fast. Please wait a moment.', 429);
  let flagged = false;
  if (!qk && looksLikePhone(text)) {
    if (a.cfg.phoneHandling === 'BLOCK') throw new AppError('For your safety, please do not share phone numbers in chat. Use the call button instead.', 400);
    flagged = true;
  }
  const row = await prisma.tripMessage.create({ data: { kind: a.kind, tripId, senderId: user.id, body: text, quickKey: qk, clientId: cid, flagged } });
  return { message: shape(row), otherId: a.otherId, kind: a.kind, duplicate: false };
};

exports.markRead = async (user, kind, tripId) => {
  const a = await access(user.id, kind, tripId);
  const r = await prisma.tripMessage.updateMany({ where: { kind: a.kind, tripId, senderId: { not: user.id }, readAt: null }, data: { readAt: new Date() } });
  return { read: r.count, otherId: a.otherId, kind: a.kind };
};

exports.report = async (user, messageId, reason) => {
  if (!ID.test(String(messageId || ''))) throw new AppError('Message not found', 404);
  const m = await prisma.tripMessage.findUnique({ where: { id: messageId } });
  if (!m) throw new AppError('Message not found', 404);
  await access(user.id, m.kind, m.tripId); // only the two people on that trip may report
  if (m.senderId === user.id) throw new AppError('You cannot report your own message', 400);
  await prisma.tripMessageReport.upsert({ where: { messageId_reporterId: { messageId, reporterId: user.id } }, create: { messageId, reporterId: user.id, reason: String(reason || '').slice(0, 300) || null }, update: {} });
  require('./staffAlert').staffAlert({ type: 'chat_message_report', title: 'Chat message reported', message: 'A trip chat message was reported.', path: `/trip-chat?focus=${messageId}`, key: messageId });
  return { reported: true };
};

/** Admin: reported messages, newest first, with the surrounding thread id so staff can look into it. */
exports.reports = async () => {
  const rows = await prisma.tripMessageReport.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { message: true } });
  return rows.map((r) => ({ id: r.id, reason: r.reason, createdAt: r.createdAt, reporterId: r.reporterId, message: { id: r.message.id, kind: r.message.kind, tripId: r.message.tripId, senderId: r.message.senderId, body: r.message.body, createdAt: r.message.createdAt } }));
};

exports.adminSettings = async () => ({ ...(await config()), quickKeys: QUICK_KEYS });
exports.saveSettings = async (adminId, input = {}) => {
  const patch = {};
  if (input.enabled !== undefined) { if (typeof input.enabled !== 'boolean') throw new AppError('enabled must be true or false', 400); patch.enabled = input.enabled; }
  const num = (k, lo, hi) => { if (input[k] === undefined) return; const n = Number(input[k]); if (!Number.isFinite(n) || n < lo || n > hi) throw new AppError(`${k} must be between ${lo} and ${hi}`, 400); patch[k] = Math.round(n); };
  num('readOnlyMinutes', 0, 1440); num('retentionDays', 7, 730); num('perMinute', 1, 60);
  if (input.phoneHandling !== undefined) { if (!['FLAG', 'BLOCK'].includes(input.phoneHandling)) throw new AppError('phoneHandling must be FLAG or BLOCK', 400); patch.phoneHandling = input.phoneHandling; }
  await settings.write(KEY, adminId, patch, { category: 'chat', description: 'Trip chat switch and rules' });
  return exports.adminSettings();
};

/** Deletes messages older than the retention window. Returns how many were removed. */
exports.purgeOld = async () => {
  const { retentionDays } = await config();
  const r = await prisma.tripMessage.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - retentionDays * 86400000) } } });
  return r.count;
};
