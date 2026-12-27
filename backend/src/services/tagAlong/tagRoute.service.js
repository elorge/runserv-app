'use strict';
// Tag Along routes: a host's standing offer (for example Agbara to CMS, weekdays, 07:00 out and 18:00 back).
// Hosts create it, staff approve or decline it with a note, and the generator turns it into dated trips.
const { AppError } = require('../../middleware/errorHandler');
const pricing = require('./tagPricing');
const gen = require('./tagGenerator');

const err = (msg, status, code, details) => Object.assign(new AppError(msg, status), { code, ...(details && { details }) });
const clean = (v, max = 80) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const validPoint = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const MAX_STOPS = 3;
const MIN_STOP_FRACTION = 0.3;
const MAX_STOP_FRACTION = 0.95;
const MAX_OPEN_ROUTES = 4;

// ~5 km grid cell, so routes between the same two areas group together even when the typed place names differ.
const cell = (lat, lng) => `${(Math.round(lat * 20) / 20).toFixed(2)},${(Math.round(lng * 20) / 20).toFixed(2)}`;
const corridorKey = (o, d) => `${cell(o.lat, o.lng)}>${cell(d.lat, d.lng)}`;

const haversineKm = (a, b) => {
  const R = 6371; const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
/** Road distance when a routing provider answers, otherwise straight-line x 1.3 (roads are longer than the crow flies). */
const roadDistanceKm = async (o, d) => {
  try {
    const { routeBetween } = require('../maps/routing.service');
    const r = await routeBetween({ latitude: o.lat, longitude: o.lng }, { latitude: d.lat, longitude: d.lng });
    if (r?.distanceM > 0) return Math.round((r.distanceM / 1000) * 10) / 10;
  } catch { /* fall through */ }
  return Math.round(haversineKm(o, d) * 1.3 * 10) / 10;
};

/** Pure. Checks and tidies what the host typed. `merged` = fields already known (an edit). Returns { ok, errors, value }. */
const validateRouteInput = (input = {}, { maxSeats = 4, vehicleSeats = 4, today = new Date().toISOString().slice(0, 10), isEdit = false } = {}) => {
  const errors = {};
  const place = (key, label) => {
    const p = input[key] || {};
    const v = { label: clean(p.label, 120), lat: Number(p.lat), lng: Number(p.lng) };
    if (v.label.length < 2 || !validPoint(v.lat, v.lng)) errors[key] = `Choose the ${label} on the map.`;
    return v;
  };
  const origin = place('origin', 'starting point');
  const dest = place('destination', 'destination');
  if (!errors.origin && !errors.destination && haversineKm(origin, dest) < 1) errors.destination = 'The start and end are too close together.';

  const days = Number(input.daysOfWeek);
  if (!(Number.isInteger(days) && days >= 1 && days <= 127)) errors.daysOfWeek = 'Pick at least one day.';
  if (!isTime(input.outboundTime)) errors.outboundTime = 'Use the 24-hour format, for example 07:00.';
  const hasReturn = input.returnTime !== undefined && input.returnTime !== null && input.returnTime !== '';
  if (hasReturn) {
    if (!isTime(input.returnTime)) errors.returnTime = 'Use the 24-hour format, for example 18:00.';
    else if (isTime(input.outboundTime) && minutes(input.returnTime) < minutes(input.outboundTime) + 60) errors.returnTime = 'The return must be at least an hour after you leave.';
  }
  const seats = Number(input.seats);
  const cap = Math.min(maxSeats, vehicleSeats);
  if (!(Number.isInteger(seats) && seats >= 1 && seats <= cap)) errors.seats = `Offer between 1 and ${cap} seats.`;
  const seatPrice = Number(input.seatPrice);
  if (!(seatPrice > 0)) errors.seatPrice = 'Enter a seat price.';
  const retPriceGiven = hasReturn && input.returnSeatPrice !== undefined && input.returnSeatPrice !== null && input.returnSeatPrice !== '';
  const returnSeatPrice = hasReturn ? (retPriceGiven ? Number(input.returnSeatPrice) : seatPrice) : null;
  if (hasReturn && !(returnSeatPrice > 0)) errors.returnSeatPrice = 'Enter the return seat price.';
  const startsOn = input.startsOn || today;
  if (!isDate(startsOn) || (!isEdit && startsOn < today)) errors.startsOn = 'Choose a start date that is not in the past.';
  const endsOn = input.endsOn || null;
  if (endsOn && (!isDate(endsOn) || endsOn < startsOn)) errors.endsOn = 'The end date must be after the start date.';

  const pts = Array.isArray(input.pickupPoints) ? input.pickupPoints : [];
  const pickupPoints = pts.slice(0, 5).map((p, i) => ({ label: clean(p.label, 120), lat: Number(p.lat), lng: Number(p.lng), sortOrder: i, offsetMinutes: Math.max(0, Math.min(120, parseInt(p.offsetMinutes, 10) || 0)) }));
  if (!pickupPoints.length) errors.pickupPoints = 'Add at least one pickup point.';
  else if (pickupPoints.some((p) => p.label.length < 2 || !validPoint(p.lat, p.lng))) errors.pickupPoints = 'Each pickup point needs a name and a spot on the map.';

  const raw = Array.isArray(input.stops) ? input.stops : [];
  if (raw.length > MAX_STOPS) errors.stops = `You can add up to ${MAX_STOPS} stops.`;
  const stops = raw.slice(0, MAX_STOPS).map((p, i) => ({ label: clean(p.label, 120), lat: Number(p.lat), lng: Number(p.lng), sortOrder: i, priceFraction: Math.round(Number(p.pricePercent ?? Number(p.priceFraction) * 100)) / 100 }));
  if (!errors.stops && stops.length) {
    const total = !errors.origin && !errors.destination ? haversineKm(origin, dest) : null;
    for (const st of stops) {
      if (st.label.length < 2 || !validPoint(st.lat, st.lng)) { errors.stops = 'Each stop needs a name and a spot on the map.'; break; }
      if (!(st.priceFraction >= MIN_STOP_FRACTION && st.priceFraction <= MAX_STOP_FRACTION)) { errors.stops = `A stop's price must be ${Math.round(MIN_STOP_FRACTION * 100)}% to ${Math.round(MAX_STOP_FRACTION * 100)}% of the full seat price.`; break; }
      if (total !== null && (haversineKm(origin, st) < 1 || haversineKm(dest, st) < 1 || haversineKm(origin, st) >= total)) { errors.stops = 'A stop must be between the start and the destination, not at either end.'; break; }
    }
    if (!errors.stops) stops.sort((a, b) => (total === null ? 0 : haversineKm(origin, a) - haversineKm(origin, b))).forEach((st, i) => { st.sortOrder = i; });
    if (!errors.stops && stops.some((x, i) => i > 0 && x.priceFraction <= stops[i - 1].priceFraction)) errors.stops = 'Stops further along the route must cost more than the ones before them.';
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, errors: {}, value: { origin, destination: dest, daysOfWeek: days, outboundTime: input.outboundTime, returnTime: hasReturn ? input.returnTime : null, seats, seatPrice, returnSeatPrice, startsOn, endsOn, pickupPoints, stops } };
};

const routeView = (r) => r && ({
  id: r.id, status: r.status, countryCode: r.countryCode, currency: r.currency, womenOnly: r.womenOnly === true,
  stops: (r.stops || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((x) => ({ id: x.id, label: x.label, lat: x.lat, lng: x.lng, pricePercent: Math.round(Number(x.priceFraction) * 100) })),
  origin: { label: r.originLabel, lat: r.originLat, lng: r.originLng }, destination: { label: r.destLabel, lat: r.destLat, lng: r.destLng },
  distanceKm: r.distanceKm, daysOfWeek: r.daysOfWeek, outboundTime: r.outboundTime, returnTime: r.returnTime, seats: r.seats,
  seatPrice: Number(r.seatPrice), returnSeatPrice: r.returnSeatPrice === null || r.returnSeatPrice === undefined ? null : Number(r.returnSeatPrice),
  startsOn: r.startsOn, endsOn: r.endsOn, reviewNote: r.reviewNote || null, corridorKey: r.corridorKey,
  feePercentOverride: r.feePercentOverride === null || r.feePercentOverride === undefined ? null : Number(r.feePercentOverride),
  priceCapOverride: r.priceCapOverride === null || r.priceCapOverride === undefined ? null : Number(r.priceCapOverride),
  priceFloorOverride: r.priceFloorOverride === null || r.priceFloorOverride === undefined ? null : Number(r.priceFloorOverride),
  etaFactor: r.etaFactor == null ? null : Number(r.etaFactor), etaSamples: r.etaSamples || 0,
  pickupPoints: (r.pickupPoints || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ id: p.id, label: p.label, lat: p.lat, lng: p.lng, offsetMinutes: p.offsetMinutes })),
  vehicle: r.vehicle ? { plate: r.vehicle.plate, make: r.vehicle.make, model: r.vehicle.model, colour: r.vehicle.colour } : undefined,
  createdAt: r.createdAt,
});

const loadHost = async (prisma, userId) => {
  const host = await prisma.tagHost.findUnique({ where: { userId }, include: { vehicles: true } });
  if (!host || host.status !== 'APPROVED') throw err('You need to be an approved host first.', 403, 'TAG_NOT_APPROVED');
  if (host.licenceExpiry && new Date(host.licenceExpiry) < new Date(new Date().toISOString().slice(0, 10))) throw err('Your driver\'s licence has expired. Please update it.', 403, 'TAG_LICENCE_EXPIRED');
  const vehicle = host.vehicles.find((v) => v.status === 'ACTIVE') || host.vehicles[0];
  if (!vehicle) throw err('Add your car first.', 403, 'TAG_NO_VEHICLE');
  return { host, vehicle };
};

/** Allowed price range for a prospective route (the create screen shows it before the host types a price). */
const quoteBand = async (prisma, user, { origin, destination }, { settings = require('../countrySettings.service'), distance = roadDistanceKm } = {}) => {
  const { values, currency } = await settings.getEffectiveSettings(user.countryCode || 'NG');
  const distanceKm = await distance(origin, destination);
  return { distanceKm, currency, band: pricing.priceBand({ distanceKm, values, currency }), feePercent: Number(values.tag_service_fee_percent), maxSeats: Number(values.tag_max_seats_per_car) };
};

const createRoute = async (prisma, user, input, { settings = require('../countrySettings.service'), distance = roadDistanceKm, now = new Date() } = {}) => {
  const { host, vehicle } = await loadHost(prisma, user.id);
  const country = user.countryCode || 'NG';
  const { values, currency } = await settings.getEffectiveSettings(country);
  await require('./tagTerms.service').requireAccepted(prisma, user.id, 'HOST', values);
  const womenOnly = input.womenOnly === true;
  if (womenOnly) {
    if (values.tag_women_only_enabled !== true) throw err('Women-only routes are not available yet.', 409, 'TAG_WOMEN_OFF');
    if (!(await require('./tagWomen.service').isVerified(prisma, user.id))) throw err('Only verified women can offer a women-only route. Verify yourself first.', 403, 'TAG_WOMEN_ONLY');
  }
  const open = await prisma.tagRoute.count({ where: { hostId: host.id, status: { in: ['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED'] } } });
  if (open >= MAX_OPEN_ROUTES) throw err(`You can have up to ${MAX_OPEN_ROUTES} routes open at a time. Close one first.`, 409, 'TAG_ROUTE_LIMIT');

  const check = validateRouteInput(input, { maxSeats: Number(values.tag_max_seats_per_car), vehicleSeats: vehicle.seatsOffered, today: now.toISOString().slice(0, 10) });
  if (!check.ok) throw err('Please check the highlighted details.', 422, 'TAG_ROUTE_INVALID', { fields: check.errors });
  const v = check.value;

  const distanceKm = await distance(v.origin, v.destination);
  const band = pricing.priceBand({ distanceKm, values, currency });
  const fields = {};
  const a = pricing.checkSeatPrice(v.seatPrice, band); if (!a.ok) fields.seatPrice = a.message;
  if (v.returnSeatPrice) { const b = pricing.checkSeatPrice(v.returnSeatPrice, band); if (!b.ok) fields.returnSeatPrice = b.message; }
  if (Object.keys(fields).length) throw err('The price is outside the allowed range for this route.', 422, 'TAG_PRICE_OUT_OF_BAND', { fields, band });

  const auto = Number(values.tag_auto_approve_after_trips) > 0 && host.completedTrips >= Number(values.tag_auto_approve_after_trips);
  const route = await prisma.tagRoute.create({
    data: {
      hostId: host.id, vehicleId: vehicle.id, countryCode: country, currency,
      originLabel: v.origin.label, originLat: v.origin.lat, originLng: v.origin.lng,
      destLabel: v.destination.label, destLat: v.destination.lat, destLng: v.destination.lng,
      corridorKey: corridorKey(v.origin, v.destination), distanceKm, womenOnly,
      daysOfWeek: v.daysOfWeek, outboundTime: v.outboundTime, returnTime: v.returnTime, seats: v.seats,
      seatPrice: v.seatPrice, returnSeatPrice: v.returnSeatPrice, startsOn: new Date(v.startsOn), endsOn: v.endsOn ? new Date(v.endsOn) : null,
      status: auto ? 'ACTIVE' : 'PENDING_REVIEW', ...(auto && { reviewedAt: now, reviewNote: 'Approved automatically (trusted host).' }),
      pickupPoints: { create: v.pickupPoints },
      ...(v.stops.length && { stops: { create: v.stops } }),
    },
    include: { pickupPoints: true, stops: true, vehicle: true },
  });
  if (route.status === 'ACTIVE') { await gen.generateForRoute(prisma, route, { settings, now }); await require('./tagAlert.service').notifyForRoute(prisma, route, { settings, now }); }
  return routeView(route);
};

const myRoutes = async (prisma, userId) => {
  const host = await prisma.tagHost.findUnique({ where: { userId } });
  if (!host) return [];
  const rows = await prisma.tagRoute.findMany({ where: { hostId: host.id, status: { not: 'CLOSED' } }, orderBy: { createdAt: 'desc' }, include: { pickupPoints: true, stops: true, vehicle: true } });
  return rows.map(routeView);
};

const ownRoute = async (prisma, userId, routeId) => {
  const host = await prisma.tagHost.findUnique({ where: { userId } });
  const route = host ? await prisma.tagRoute.findUnique({ where: { id: routeId }, include: { pickupPoints: true, stops: true, vehicle: true } }) : null;
  if (!route || route.hostId !== host.id) throw err('Route not found.', 404, 'TAG_NOT_FOUND');
  return route;
};

/** Edit times, days, seats, prices, end date and pickup points. The start and end places cannot change: make a new route. */
const updateRoute = async (prisma, user, routeId, patch, { settings = require('../countrySettings.service'), now = new Date() } = {}) => {
  const route = await ownRoute(prisma, user.id, routeId);
  if (route.status === 'CLOSED') throw err('This route is closed.', 409, 'TAG_BAD_STATE');
  const { host, vehicle } = await loadHost(prisma, user.id);
  const { values, currency } = await settings.getEffectiveSettings(route.countryCode || 'NG');
  const merged = {
    origin: { label: route.originLabel, lat: route.originLat, lng: route.originLng }, destination: { label: route.destLabel, lat: route.destLat, lng: route.destLng },
    daysOfWeek: route.daysOfWeek, outboundTime: route.outboundTime, returnTime: route.returnTime, seats: route.seats,
    seatPrice: Number(route.seatPrice), returnSeatPrice: route.returnSeatPrice === null ? null : Number(route.returnSeatPrice),
    startsOn: route.startsOn.toISOString().slice(0, 10), endsOn: route.endsOn ? route.endsOn.toISOString().slice(0, 10) : null,
    pickupPoints: route.pickupPoints,
    stops: (route.stops || []).map((x) => ({ label: x.label, lat: x.lat, lng: x.lng, pricePercent: Math.round(Number(x.priceFraction) * 100) })),
  };
  for (const k of ['daysOfWeek', 'outboundTime', 'returnTime', 'seats', 'seatPrice', 'returnSeatPrice', 'endsOn', 'pickupPoints', 'stops']) if (patch[k] !== undefined) merged[k] = patch[k];
  const check = validateRouteInput(merged, { maxSeats: Number(values.tag_max_seats_per_car), vehicleSeats: vehicle.seatsOffered, today: now.toISOString().slice(0, 10), isEdit: true });
  if (!check.ok) throw err('Please check the highlighted details.', 422, 'TAG_ROUTE_INVALID', { fields: check.errors });
  const v = check.value;
  const band = pricing.priceBand({ distanceKm: route.distanceKm, values, currency, capOverride: route.priceCapOverride, floorOverride: route.priceFloorOverride });
  const fields = {};
  const a = pricing.checkSeatPrice(v.seatPrice, band); if (!a.ok) fields.seatPrice = a.message;
  if (v.returnSeatPrice) { const b = pricing.checkSeatPrice(v.returnSeatPrice, band); if (!b.ok) fields.returnSeatPrice = b.message; }
  if (Object.keys(fields).length) throw err('The price is outside the allowed range for this route.', 422, 'TAG_PRICE_OUT_OF_BAND', { fields, band });

  const data = {
    daysOfWeek: v.daysOfWeek, outboundTime: v.outboundTime, returnTime: v.returnTime, seats: v.seats, seatPrice: v.seatPrice, returnSeatPrice: v.returnSeatPrice,
    endsOn: v.endsOn ? new Date(v.endsOn) : null,
    ...(route.status === 'REJECTED' && { status: 'PENDING_REVIEW', reviewNote: null }),
  };
  if (patch.pickupPoints !== undefined) { await prisma.tagPickupPoint.deleteMany({ where: { routeId } }); data.pickupPoints = { create: v.pickupPoints }; }
  if (patch.stops !== undefined) {
    const key = (x) => JSON.stringify([x.label, Math.round(x.lat * 1e5), Math.round(x.lng * 1e5), Math.round(Number(x.priceFraction) * 100)]);
    const same = JSON.stringify((route.stops || []).slice().sort((a, b) => a.sortOrder - b.sortOrder).map(key)) === JSON.stringify(v.stops.map(key));
    if (!same) {
      const used = await prisma.tagBooking.count({ where: { stopId: { not: null }, stop: { routeId }, status: { in: ['HELD', 'BOARDED'] } } });
      if (used > 0) throw err('Riders have booked a drop-off stop on this route, so the stops cannot change until those trips are done.', 409, 'TAG_STOPS_BOOKED');
      await prisma.tagStop.deleteMany({ where: { routeId } });
      if (v.stops.length) data.stops = { create: v.stops };
    }
  }
  const updated = await prisma.tagRoute.update({ where: { id: routeId }, data, include: { pickupPoints: true, stops: true, vehicle: true } });
  // Trips nobody has booked follow the new terms; booked trips keep what people paid for.
  await gen.pruneFutureTrips(prisma, routeId, now);
  if (updated.status === 'ACTIVE') await gen.generateForRoute(prisma, updated, { settings, now });
  return routeView(updated);
};

const HOST_ACTIONS = { pause: { from: ['ACTIVE'], to: 'PAUSED' }, resume: { from: ['PAUSED'], to: 'ACTIVE' }, close: { from: ['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED'], to: 'CLOSED' } };

/**
 * Closing a route also cancels its future trips that already have riders (riders refunded in full; a host who closes their own route
 * with riders booked gets a strike, staff closing it does not). Pausing keeps booked trips going (riders keep their seats) unless staff
 * pause with cancelBooked = true.
 */
const changeStatus = async (prisma, { route, action, notify, audit, admin, note, settings, cancelBooked = false, now = new Date() }) => {
  const d = HOST_ACTIONS[action];
  if (!d.from.includes(route.status)) throw err(`This route is ${route.status.toLowerCase().replace('_', ' ')}; that action does not apply.`, 409, 'TAG_BAD_STATE');
  if (action === 'resume' && !route.reviewedAt) throw err('This route has not been approved yet.', 409, 'TAG_BAD_STATE');
  const r = await prisma.tagRoute.updateMany({ where: { id: route.id, status: route.status }, data: { status: d.to } });
  if (r.count !== 1) throw err('This route just changed. Please refresh.', 409, 'TAG_BAD_STATE');
  let cancelledTrips = 0;
  if (d.to !== 'ACTIVE') {
    await gen.pruneFutureTrips(prisma, route.id, now);
    if (d.to === 'CLOSED' || (action === 'pause' && admin && cancelBooked === true)) {
      cancelledTrips = await require('./tagCancel.service').cancelRouteTrips(prisma, route.id, { reason: d.to === 'CLOSED' ? 'This route was closed' : 'This route was paused by Runserv', strike: !admin && d.to === 'CLOSED', notify, now, settings });
    }
  } else await gen.generateForRoute(prisma, { ...route, status: 'ACTIVE' }, { settings: settings || require('../countrySettings.service'), now });
  return { id: route.id, status: d.to, cancelledTrips };
};

const hostChange = async (prisma, user, routeId, action, ctx = {}) => changeStatus(prisma, { route: await ownRoute(prisma, user.id, routeId), action, ...ctx });

// ── Staff ────────────────────────────────────────────────────────────────────
const REVIEW = {
  approve: { to: 'ACTIVE', needNote: false, title: 'Your route is live', msg: (r) => `Your route ${r.originLabel} to ${r.destLabel} was approved. Riders can now book seats.` },
  reject:  { to: 'REJECTED', needNote: true, title: 'Route update', msg: (r, n) => `Your route ${r.originLabel} to ${r.destLabel} was not approved: ${n} You can edit it and send it again.` },
};

const review = async (prisma, { routeId, action, admin, note, notify, audit, settings = require('../countrySettings.service'), now = new Date() }) => {
  const d = REVIEW[action];
  const text = clean(note, 300);
  if (d.needNote && text.length < 5) throw err('Please give a short note the host can read.', 400, 'TAG_REASON_REQUIRED');
  const route = await prisma.tagRoute.findUnique({ where: { id: routeId }, include: { host: true, pickupPoints: true } });
  if (!route) throw err('Route not found.', 404, 'TAG_NOT_FOUND');
  if (route.status !== 'PENDING_REVIEW') throw err('This route is not waiting for review.', 409, 'TAG_BAD_STATE');
  if (action === 'approve' && route.host.status !== 'APPROVED') throw err('The host is not approved.', 409, 'TAG_BAD_STATE');
  const r = await prisma.tagRoute.updateMany({ where: { id: routeId, status: 'PENDING_REVIEW' }, data: { status: d.to, reviewNote: text || null, reviewedBy: admin.id, reviewedAt: now } });
  if (r.count !== 1) throw err('Another reviewer just decided this route.', 409, 'TAG_BAD_STATE');
  if (action === 'approve') { await gen.generateForRoute(prisma, { ...route, status: 'ACTIVE' }, { settings, now }); await require('./tagAlert.service').notifyForRoute(prisma, { ...route, status: 'ACTIVE' }, { settings, now, ...(notify && { notify }) }); }
  if (audit) await audit({ userId: admin.id, action: `tag_route_${action}`, entityType: 'tagRoute', entityId: routeId, details: { note: text || null } });
  if (notify) await notify({ userId: route.host.userId, title: d.title, message: d.msg(route, text), type: 'TAG_ROUTE', data: { routeId, status: d.to } }).catch(() => {});
  return { id: routeId, status: d.to };
};

const setOverrides = async (prisma, { routeId, admin, body, audit, settings = require('../countrySettings.service'), now = new Date() }) => {
  const pick = (v, min, max) => { if (v === null || v === '' || v === undefined) return null; const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw err('That value is not allowed.', 400, 'TAG_BAD_VALUE'); return n; };
  const data = { feePercentOverride: pick(body.feePercentOverride, 0, 40), priceCapOverride: pick(body.priceCapOverride, 0, 10_000_000), priceFloorOverride: pick(body.priceFloorOverride, 0, 10_000_000) };
  if (data.priceCapOverride !== null && data.priceFloorOverride !== null && data.priceFloorOverride > data.priceCapOverride) throw err('The lowest price cannot be above the highest.', 400, 'TAG_BAD_VALUE');
  const route = await prisma.tagRoute.findUnique({ where: { id: routeId } });
  if (!route) throw err('Route not found.', 404, 'TAG_NOT_FOUND');
  const reset = body.resetEtaFactor === true ? { etaFactor: null, etaSamples: 0 } : {};
  const updated = await prisma.tagRoute.update({ where: { id: routeId }, data: { ...data, ...reset } });
  // Unbooked future trips carry the old fee: rebuild them. Booked trips keep what people paid.
  if (route.status === 'ACTIVE') { await gen.pruneFutureTrips(prisma, routeId, now); await gen.generateForRoute(prisma, { ...route, ...updated }, { settings, now }); }
  if (audit) await audit({ userId: admin.id, action: 'tag_route_overrides', entityType: 'tagRoute', entityId: routeId, details: { ...data, ...reset } });
  return { id: routeId, ...data, ...reset };
};

module.exports = { MAX_STOPS, validateRouteInput, createRoute, updateRoute, myRoutes, hostChange, changeStatus, review, setOverrides, quoteBand, routeView, corridorKey, haversineKm, roadDistanceKm, MAX_OPEN_ROUTES };
