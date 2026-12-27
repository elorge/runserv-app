'use strict';
// "Notify me": a rider saves where they start and end. When an approved route starts near both, they get one notification.
const { AppError } = require('../../middleware/errorHandler');
const { haversineKm } = require('./tagRoute.service');

const MAX_ALERTS = 5;
const err = (msg, status, code) => Object.assign(new AppError(msg, status), { code });
const point = (p, name) => {
  const lat = Number(p?.lat); const lng = Number(p?.lng);
  const label = String(p?.label || '').trim().slice(0, 120);
  if (!label || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw err(`Choose the ${name} on the map.`, 400, 'TAG_BAD_PLACE');
  return { label, lat, lng };
};
const view = (a) => ({ id: a.id, from: { label: a.originLabel, lat: a.originLat, lng: a.originLng }, to: { label: a.destLabel, lat: a.destLat, lng: a.destLng }, createdAt: a.createdAt, lastHitAt: a.lastHitAt || null });

const create = async (prisma, user, { origin, destination }, { settings = require('../countrySettings.service') } = {}) => {
  const cc = user.countryCode || 'NG';
  const { values } = await settings.getEffectiveSettings(cc);
  if (values.tag_alerts_enabled === false) throw err('Route alerts are not available right now.', 409, 'TAG_ALERTS_OFF');
  const o = point(origin, 'start'); const d = point(destination, 'destination');
  if (haversineKm(o, d) < 1) throw err('The start and the destination are too close.', 400, 'TAG_BAD_PLACE');
  const mine = await prisma.tagRouteAlert.findMany({ where: { userId: user.id } });
  if (mine.length >= MAX_ALERTS) throw err(`You can have ${MAX_ALERTS} alerts. Remove one first.`, 409, 'TAG_ALERT_LIMIT');
  const radius = Number(values.tag_alert_radius_km) || 5;
  const dup = mine.find((a) => haversineKm({ lat: a.originLat, lng: a.originLng }, o) <= radius / 2 && haversineKm({ lat: a.destLat, lng: a.destLng }, d) <= radius / 2);
  if (dup) return view(dup);
  const row = await prisma.tagRouteAlert.create({ data: { userId: user.id, countryCode: cc, originLabel: o.label, originLat: o.lat, originLng: o.lng, destLabel: d.label, destLat: d.lat, destLng: d.lng } });
  return view(row);
};

const list = async (prisma, user) => (await prisma.tagRouteAlert.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } })).map(view);

const remove = async (prisma, user, id) => {
  const r = await prisma.tagRouteAlert.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) throw err('Alert not found.', 404, 'TAG_NOT_FOUND');
  return { id };
};

/** A route just went live. Tell everyone whose saved start and end are both near it (once per alert and route). Never throws. */
const notifyForRoute = async (prisma, route, { notify = require('../notification.service').notify, settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  try {
    const { values } = await settings.getEffectiveSettings(route.countryCode || 'NG');
    if (values.tag_alerts_enabled === false) return { sent: 0 };
    const radius = Number(values.tag_alert_radius_km) || 5;
    const o = { lat: route.originLat, lng: route.originLng }; const d = { lat: route.destLat, lng: route.destLng };
    const alerts = await prisma.tagRouteAlert.findMany({ where: { countryCode: route.countryCode || 'NG' }, take: 5000 });
    let ok = null;
    if (route.womenOnly === true) ok = new Set((await prisma.user.findMany({ where: { id: { in: alerts.map((x) => x.userId) }, womenStatus: 'VERIFIED' }, select: { id: true } })).map((x) => x.id));
    let sent = 0;
    for (const a of alerts) {
      if (ok && !ok.has(a.userId)) continue;
      if (haversineKm({ lat: a.originLat, lng: a.originLng }, o) > radius || haversineKm({ lat: a.destLat, lng: a.destLng }, d) > radius) continue;
      try { await prisma.tagRouteAlertHit.create({ data: { alertId: a.id, routeId: route.id } }); } catch (_) { continue; }   // already told
      await prisma.tagRouteAlert.update({ where: { id: a.id }, data: { lastHitAt: now } }).catch(() => {});
      sent += 1;
      Promise.resolve(notify({ userId: a.userId, title: 'A new Tag along route', message: `${route.originLabel} to ${route.destLabel} now has seats. Tap to see the trips.`, type: 'TAG_ALERT', data: { routeId: route.id, originLat: a.originLat, originLng: a.originLng, destLat: a.destLat, destLng: a.destLng } })).catch(() => {});
    }
    return { sent };
  } catch (_) { return { sent: 0 }; }
};

module.exports = { create, list, remove, notifyForRoute, MAX_ALERTS };
