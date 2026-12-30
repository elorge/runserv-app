'use strict';
// Tag Along slice 6: safety and trust.
//   * Share my trip: a link (no sign-in) that shows a rider's trip, the car and where it is, until a couple of hours after the trip ends.
//   * SOS: a rider or host taps it during a running trip. The app first offers the national emergency number; this records the alert
//     with the car's last position and tells staff straight away.
//   * Reports: either side reports a problem; staff review them.
//   * Ratings: a rider rates the host (and the host the rider) after a completed trip. A host whose average falls below the setting
//     (after enough ratings) is paused for review automatically.
const crypto = require('crypto');
const { AppError } = require('../../middleware/errorHandler');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const num = (v) => Number(v || 0);
const RUNNING = ['EN_ROUTE', 'IN_PROGRESS'];
const LIVE = ['HELD', 'BOARDED'];
const SHARE_AFTER_MS = 2 * 3600000;       // a share link stops working this long after the trip ends
const STALE_MS = 10 * 60000;
const REPORT_KINDS = ['UNSAFE_DRIVING', 'BEHAVIOUR', 'VEHICLE_MISMATCH', 'PAYMENT', 'HOST_DID_NOT_COME', 'OTHER'];
const MAX_REPORTS_PER_DAY = 5;

const secret = () => process.env.TAG_SHARE_SECRET || process.env.TAG_CODE_SECRET || process.env.PIN_SECRET || process.env.JWT_SECRET || 'dev-only-tag-secret';
const sig = (bookingId) => crypto.createHmac('sha256', secret()).update(`tag-share:${bookingId}`).digest('hex').slice(0, 24);
const shareToken = (bookingId) => `${bookingId}.${sig(bookingId)}`;
const parseToken = (token) => {
  const t = String(token || ''); const i = t.lastIndexOf('.');
  if (i < 8 || !/^[A-Za-z0-9._-]{20,120}$/.test(t)) return null;
  const id = t.slice(0, i); const given = Buffer.from(t.slice(i + 1)); const want = Buffer.from(sig(id));
  return given.length === want.length && crypto.timingSafeEqual(given, want) ? id : null;
};
const baseUrl = () => String(process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || 'https://api.runserv.org').replace(/\/+$/, '');
const settingsOf = async (settings, trip) => (await settings.getEffectiveSettings(trip.route.countryCode)).values;
const ev = (prisma, tripId, type, actorId, payload, bookingId) => prisma.tagTripEvent.create({ data: { tripId, bookingId: bookingId || null, type, actorId: actorId || null, payload: payload || undefined } });
const first = (u) => (u ? `${u.firstName || ''}`.trim() : '');

/** The link a rider shares with family. Only for a live booking (or one that has only just finished). */
const shareLink = async (prisma, user, bookingId, { now = new Date() } = {}) => {
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { trip: true } });
  if (!b || b.commuterId !== user.id) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  const ended = b.trip.completedAt && now.getTime() - new Date(b.trip.completedAt).getTime() > SHARE_AFTER_MS;
  if (!['HELD', 'BOARDED', 'COMPLETED'].includes(b.status) || b.trip.status === 'CANCELLED' || ended) throw err('There is nothing to share for this booking.', 409, 'TAG_BAD_STATE');
  const token = shareToken(bookingId);
  return { token, url: `${baseUrl()}/api/tag/share/${token}/page` };
};

/** What the person with the link sees. No phone numbers, no rider surname, no boarding code. */
const sharedView = async (prisma, token, { now = new Date() } = {}) => {
  const id = parseToken(token);
  if (!id) throw err('This link is not valid.', 404, 'TAG_NOT_FOUND');
  const b = await prisma.tagBooking.findUnique({ where: { id }, include: { commuter: { select: { firstName: true } }, pickupPoint: true, trip: { include: { route: { include: { vehicle: true } }, host: { include: { user: { select: { firstName: true } } } } } } } });
  if (!b) throw err('This link is not valid.', 404, 'TAG_NOT_FOUND');
  const t = b.trip; const r = t.route; const ret = t.direction === 'RETURN';
  const base = { riderName: first(b.commuter), from: ret ? r.destLabel : r.originLabel, to: ret ? r.originLabel : r.destLabel, departAt: t.departAt,
    vehicle: r.vehicle ? { colour: r.vehicle.colour, make: r.vehicle.make, model: r.vehicle.model, plate: r.vehicle.plate } : null, driverName: first(t.host?.user) };
  if (t.status === 'CANCELLED' || ['CANCELLED_FREE', 'CANCELLED_LATE', 'REFUNDED'].includes(b.status)) return { ...base, state: 'cancelled' };
  if (t.status === 'COMPLETED') {
    if (t.completedAt && now.getTime() - new Date(t.completedAt).getTime() > SHARE_AFTER_MS) return { ...base, state: 'expired' };
    return { ...base, state: 'done', finishedAt: t.completedAt };
  }
  if (!RUNNING.includes(t.status)) return { ...base, state: 'waiting' };
  const fresh = t.lastLocationAt && now.getTime() - new Date(t.lastLocationAt).getTime() < STALE_MS;
  return { ...base, state: 'moving', boarded: b.status === 'BOARDED', location: fresh ? { lat: t.lastLat, lng: t.lastLng, ageSeconds: Math.round((now.getTime() - new Date(t.lastLocationAt).getTime()) / 1000) } : null };
};

/**
 * SOS from a rider or the host of a running trip. Idempotent per person per trip: a second tap returns the same report.
 * Returns what the app must show next: the emergency number first, then Runserv's own line.
 */
const sos = async (prisma, user, { tripId, lat, lng } = {}, { settings = require('../countrySettings.service'), opsAlert = require('../opsAlert.service'), notify, now = new Date() } = {}) => {
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { route: { include: { vehicle: true } }, host: { include: { user: { select: { id: true, firstName: true, lastName: true, phone: true } } } } } });
  if (!trip) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  const isHost = trip.host.userId === user.id;
  const booking = isHost ? null : await prisma.tagBooking.findFirst({ where: { tripId, commuterId: user.id, status: { in: [...LIVE, 'COMPLETED'] } }, include: { commuter: { select: { id: true, firstName: true, lastName: true, phone: true } } } });
  if (!isHost && !booking) throw err('You are not part of this trip.', 403, 'TAG_NOT_ALLOWED');
  const values = await settingsOf(settings, trip);
  const contact = { emergencyNumber: String(values.tag_emergency_number || '112'), staffPhone: values.tag_sos_phone || '' };
  const existing = await prisma.tagReport.findFirst({ where: { tripId, reporterId: user.id, kind: 'SOS', status: 'OPEN' } });
  if (existing) return { reportId: existing.id, ...contact, repeated: true };
  const la = Number(lat); const lo = Number(lng); const haveFix = Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
  const car = trip.lastLat != null ? { lat: trip.lastLat, lng: trip.lastLng, at: trip.lastLocationAt } : null;
  const who = isHost ? trip.host.user : booking.commuter;
  const other = isHost ? null : trip.host.user;
  const details = { role: isHost ? 'HOST' : 'RIDER', bookingId: booking?.id || null, phoneLocation: haveFix ? { lat: la, lng: lo } : null, carLocation: car, tripStatus: trip.status };
  const report = await prisma.tagReport.create({ data: { tripId, reporterId: user.id, againstUserId: other?.id || null, kind: 'SOS', details: JSON.stringify(details) } });
  await ev(prisma, tripId, 'SOS', user.id, { role: details.role }, booking?.id);
  const plate = trip.route.vehicle?.plate || 'unknown plate';
  const where = haveFix ? `${la.toFixed(5)}, ${lo.toFixed(5)}` : (car ? `car last seen ${car.lat.toFixed(5)}, ${car.lng.toFixed(5)}` : 'no location');
  try {
    await opsAlert.raiseAndDeliver({ kind: 'TAG_SOS', dedupeKey: `tag-sos:${tripId}:${user.id}`, severity: 'CRITICAL', title: 'Tag Along SOS',
      message: `${isHost ? 'Host' : 'Rider'} ${who.firstName} ${who.lastName || ''} (${who.phone || 'no phone'}) pressed SOS. Car ${plate}. ${isHost ? '' : `Driver ${other.firstName} (${other.phone || 'no phone'}). `}Location: ${where}.`,
      data: { tripId, reportId: report.id, countryCode: trip.route.countryCode, role: details.role } });
  } catch (_) { /* the report is saved even if alert delivery fails; it shows at the top of the admin Reports page */ }
  return { reportId: report.id, ...contact, repeated: false };
};

/** A problem report from someone who is part of the trip. */
const report = async (prisma, user, { tripId, kind, details } = {}, { now = new Date() } = {}) => {
  if (!REPORT_KINDS.includes(kind)) throw err('Choose what went wrong.', 400, 'TAG_BAD_REPORT');
  const text = String(details || '').trim().slice(0, 1000);
  if (kind === 'OTHER' && text.length < 5) throw err('Please describe the problem.', 400, 'TAG_BAD_REPORT');
  const trip = await prisma.tagTrip.findUnique({ where: { id: tripId }, include: { host: true } });
  if (!trip) throw err('Trip not found.', 404, 'TAG_NOT_FOUND');
  const isHost = trip.host.userId === user.id;
  const booking = isHost ? null : await prisma.tagBooking.findFirst({ where: { tripId, commuterId: user.id } });
  if (!isHost && !booking) throw err('You are not part of this trip.', 403, 'TAG_NOT_ALLOWED');
  const today = await prisma.tagReport.count({ where: { reporterId: user.id, createdAt: { gte: new Date(now.getTime() - 86400000) } } });
  if (today >= MAX_REPORTS_PER_DAY) throw err('You have sent several reports today. Our team will look at them first.', 429, 'TAG_RATE_LIMIT');
  const created = await prisma.tagReport.create({ data: { tripId, reporterId: user.id, againstUserId: isHost ? null : trip.host.userId, kind, details: text || null } });
  await ev(prisma, tripId, 'REPORTED', user.id, { kind }, booking?.id);
  require('../staffAlert').staffAlert({ type: 'tag_trip_report', title: 'Trip report to review', message: 'A Tag Along user reported a problem with a trip.', path: `/tag-along/reports?focus=${created.id}` });
  return { reportId: created.id };
};

/** 1 to 5 stars. A rider rates the host, a host rates the rider, once per booking, within the rating window after the trip. */
const rate = async (prisma, user, bookingId, { stars } = {}, { settings = require('../countrySettings.service'), opsAlert = require('../opsAlert.service'), notify, now = new Date() } = {}) => {
  const s = Number(stars);
  if (!Number.isInteger(s) || s < 1 || s > 5) throw err('Choose 1 to 5 stars.', 400, 'TAG_BAD_RATING');
  const b = await prisma.tagBooking.findUnique({ where: { id: bookingId }, include: { trip: { include: { route: true, host: true } } } });
  if (!b) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  const asRider = b.commuterId === user.id; const asHost = b.trip.host.userId === user.id;
  if (!asRider && !asHost) throw err('Booking not found.', 404, 'TAG_NOT_FOUND');
  if (b.status !== 'COMPLETED') throw err('You can rate a trip once it is complete.', 409, 'TAG_BAD_STATE');
  const values = await settingsOf(settings, b.trip);
  const windowMs = Number(values.tag_rating_window_days ?? 7) * 86400000;
  if (b.trip.completedAt && now.getTime() - new Date(b.trip.completedAt).getTime() > windowMs) throw err('The time for rating this trip has passed.', 409, 'TAG_RATING_CLOSED');
  const field = asRider ? 'ratingByCommuter' : 'ratingByHost';
  const claim = await prisma.tagBooking.updateMany({ where: { id: b.id, [field]: null, status: 'COMPLETED' }, data: { [field]: s } });
  if (claim.count !== 1) throw err('You have already rated this trip.', 409, 'TAG_ALREADY_RATED');
  await ev(prisma, b.tripId, 'RATED', user.id, { stars: s, by: asRider ? 'rider' : 'host' }, b.id);
  if (!asRider) return { rated: true };
  // The host's running average.
  const host = await prisma.tagHost.findUnique({ where: { id: b.trip.hostId } });
  const n = host.ratingCount; const avg = Math.round(((num(host.ratingAvg) * n + s) / (n + 1)) * 100) / 100;
  await prisma.tagHost.update({ where: { id: host.id }, data: { ratingAvg: avg, ratingCount: n + 1 } });
  const min = num(values.tag_min_host_rating); const need = Number(values.tag_rating_min_count ?? 5);
  let paused = false;
  if (min > 0 && n + 1 >= need && avg < min) {
    const w = await prisma.tagHost.updateMany({ where: { id: host.id, status: 'APPROVED' }, data: { status: 'SUSPENDED' } });
    paused = w.count === 1;
    if (paused) {
      await require('./tagCancel.service').cancelHostFutureTrips(prisma, host.id, { reason: 'The host account was paused', notify, now }).catch(() => {});
      await ev(prisma, b.tripId, 'HOST_AUTO_PAUSED', null, { avg, count: n + 1, min });
      if (notify) notify({ userId: host.userId, title: 'Host account paused', message: 'Your rating fell below the level we need, so your account is paused while our team reviews it.', type: 'TAG_HOST', data: {} }).catch(() => {});
      try { Promise.resolve(opsAlert.raiseAndDeliver({ kind: 'TAG_HOST_LOW_RATING', dedupeKey: `tag-host-lowrating:${host.id}`, severity: 'WARNING', title: 'Tag Along host paused for low rating', message: `Host ${host.id} is at ${avg} after ${n + 1} ratings (minimum ${min}).`, data: { hostId: host.id, countryCode: b.trip.route.countryCode } })).catch(() => {}); } catch (_) { /* best effort */ }
    }
  }
  return { rated: true, hostAverage: avg, hostPaused: paused };
};

/** Staff: reports, SOS first, then newest. */
const adminReports = async (prisma, { status = 'OPEN', page = 1, limit = 20 } = {}) => {
  const include = { trip: { include: { route: { select: { originLabel: true, destLabel: true } }, host: { include: { user: { select: { firstName: true, lastName: true, phone: true, publicId: true } } } } } } };
  const sosFirst = status === 'OPEN';   // open SOS alerts are always on top of the first page
  const where = status ? { status, ...(sosFirst && { kind: { not: 'SOS' } }) } : {};
  const [sosRows, others, total] = await Promise.all([
    sosFirst && page === 1 ? prisma.tagReport.findMany({ where: { status, kind: 'SOS' }, orderBy: { createdAt: 'desc' }, take: 50, include }) : [],
    prisma.tagReport.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit, include }),
    prisma.tagReport.count({ where }),
  ]);
  const rows = [...sosRows, ...others];
  const ids = [...new Set(rows.flatMap((r) => [r.reporterId, r.againstUserId]).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, phone: true, publicId: true } }) : [];
  const byId = Object.fromEntries(users.map((u) => [u.id, u]));
  const who = (id) => { const u = byId[id]; return u ? { id: u.id, name: `${u.firstName} ${u.lastName || ''}`.trim(), phone: u.phone, publicId: u.publicId } : null; };
  return { total, pages: Math.max(1, Math.ceil(total / limit)), reports: rows.map((r) => {
    let d = null; if (r.kind === 'SOS') { try { d = JSON.parse(r.details); } catch (_) { d = null; } }
    return { id: r.id, kind: r.kind, status: r.status, details: r.kind === 'SOS' ? null : r.details, sos: d, createdAt: r.createdAt, resolution: r.resolution, resolvedAt: r.resolvedAt,
      reporter: who(r.reporterId), against: who(r.againstUserId),
      trip: r.trip ? { id: r.trip.id, departAt: r.trip.departAt, status: r.trip.status, from: r.trip.route?.originLabel, to: r.trip.route?.destLabel, hostId: r.trip.hostId, host: r.trip.host?.user ? `${r.trip.host.user.firstName} ${r.trip.host.user.lastName || ''}`.trim() : null } : null };
  }) };
};

/** Staff close a report with a note, and may suspend the host it is about. */
const resolveReport = async (prisma, admin, reportId, { resolution, suspendHost = false } = {}, { notify } = {}) => {
  const note = String(resolution || '').trim();
  if (note.length < 5) throw err('Write what was done (at least 5 characters).', 400, 'TAG_REASON_REQUIRED');
  const rep = await prisma.tagReport.findUnique({ where: { id: reportId }, include: { trip: true } });
  if (!rep) throw err('Report not found.', 404, 'TAG_NOT_FOUND');
  const won = await prisma.tagReport.updateMany({ where: { id: reportId, status: 'OPEN' }, data: { status: 'RESOLVED', resolvedBy: admin.id, resolution: note.slice(0, 500), resolvedAt: new Date() } });
  if (won.count !== 1) throw err('This report is already closed.', 409, 'TAG_BAD_STATE');
  let suspended = false;
  if (suspendHost && rep.trip) {
    const s = await prisma.tagHost.updateMany({ where: { id: rep.trip.hostId, status: 'APPROVED' }, data: { status: 'SUSPENDED' } });
    suspended = s.count === 1;
    if (suspended) await require('./tagCancel.service').cancelHostFutureTrips(prisma, rep.trip.hostId, { reason: 'The host account was suspended', notify }).catch(() => {});
    if (suspended && notify) { const h = await prisma.tagHost.findUnique({ where: { id: rep.trip.hostId } }); notify({ userId: h.userId, title: 'Host account suspended', message: 'Your host account was suspended after a report. Please contact Runserv support.', type: 'TAG_HOST', data: {} }).catch(() => {}); }
  }
  return { id: reportId, status: 'RESOLVED', suspended };
};

/** The little page a family member sees. All text is filled in by the browser from the JSON, so nothing from the database is placed in HTML here. */
const sharePage = (token) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Runserv trip</title>
<style>body{font-family:Arial,sans-serif;margin:0;background:#fafafa;color:#111}main{max-width:480px;margin:0 auto;padding:20px}h1{font-size:20px;margin:0 0 4px}p{margin:6px 0;color:#444}.card{background:#fff;border:1px solid #ddd;border-radius:14px;padding:16px;margin-top:14px}.big{font-size:18px;font-weight:700}iframe{width:100%;height:280px;border:0;border-radius:10px;margin-top:10px}small{color:#777}</style></head>
<body><main><h1>Runserv Tag Along trip</h1><p id="who">Loading...</p><div class="card"><div class="big" id="state"></div><p id="route"></p><p id="car"></p><div id="mapbox"></div><small id="upd"></small></div><p><small>This link shows the trip only. It stops working a couple of hours after the trip ends.</small></p></main>
<script>
var T=${JSON.stringify(String(token))};
function set(id,t){document.getElementById(id).textContent=t||''}
function ago(s){return s<90?s+' seconds ago':Math.round(s/60)+' minutes ago'}
async function go(){try{var r=await fetch('/api/tag/share/'+encodeURIComponent(T));var j=await r.json();if(!j.success){set('who','This link is not valid.');return}var d=j.data.trip;
set('who',d.riderName+' is travelling with '+(d.driverName||'a Runserv driver'));
var st={waiting:'Not started yet',moving:d.boarded?'On the way':'Driver is on the way to pick up',done:'Trip finished',cancelled:'Trip was cancelled',expired:'This link has expired'};set('state',st[d.state]||'');
set('route',d.from+' to '+d.to+', '+new Date(d.departAt).toLocaleString());
set('car',d.vehicle?(d.vehicle.colour+' '+d.vehicle.make+' '+d.vehicle.model+', plate '+d.vehicle.plate):'');
var box=document.getElementById('mapbox');box.textContent='';
if(d.location){var la=d.location.lat,lo=d.location.lng,e=0.01;var f=document.createElement('iframe');f.src='https://www.openstreetmap.org/export/embed.html?bbox='+(lo-e)+','+(la-e)+','+(lo+e)+','+(la+e)+'&layer=mapnik&marker='+la+','+lo;box.appendChild(f);set('upd','Car location updated '+ago(d.location.ageSeconds))}else if(d.state==='moving'){set('upd','Waiting for the car location')}else{set('upd','')}
}catch(e){set('who','Could not load. Retrying...')}}
go();setInterval(go,15000);
</script></body></html>`;

module.exports = { shareToken, parseToken, shareLink, sharedView, sharePage, sos, report, rate, adminReports, resolveReport, REPORT_KINDS };
