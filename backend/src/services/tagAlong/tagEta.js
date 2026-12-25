'use strict';
// Tag Along arrival times and the "your driver is N minutes away" alerts.
//
// The alerts are NOT a fixed time before departure. Each rider's alert is worked out from where the host's phone is NOW and the
// road distance to THAT rider's pickup point, so a rider whose pickup is the last stop is warned later than one at the first stop,
// and a short hop fires straight away. For every rider we send at most one "first" alert (default 30 min) and one "second" alert
// (default 20 min); if the host is already inside the second window when we first look, the first is skipped (never two at once).
const { haversineKm } = require('./tagRoute.service');

const ROUTING_MAX_STRAIGHT_KM = 25;   // farther than this the arrival time is a rough estimate anyway: do not spend a routing call
const ROAD_FACTOR = 1.3;              // straight line to road distance, when there is no routing

const point = (p) => ({ latitude: Number(p.lat ?? p.latitude), longitude: Number(p.lng ?? p.longitude) });

/**
 * Minutes for the host to reach a point by road. Uses road routing when it answers (x traffic factor); otherwise a straight-line
 * estimate at the fallback speed. Never throws.
 * @returns {{minutes:number, distanceKm:number, source:'road'|'estimate'}}
 */
const etaToPoint = async ({ from, to, values = {}, routing }) => {
  const speed = Number(values.tag_fallback_speed_kmh) > 0 ? Number(values.tag_fallback_speed_kmh) : 30;
  const traffic = Number(values.tag_eta_traffic_factor) >= 1 ? Number(values.tag_eta_traffic_factor) : 1.3;
  const straight = haversineKm({ lat: from.lat ?? from.latitude, lng: from.lng ?? from.longitude }, { lat: to.lat ?? to.latitude, lng: to.lng ?? to.longitude });
  const estimate = () => ({ minutes: Math.max(1, Math.ceil(((straight * ROAD_FACTOR) / speed) * 60)), distanceKm: Math.round(straight * ROAD_FACTOR * 10) / 10, source: 'estimate' });
  if (!routing || straight > ROUTING_MAX_STRAIGHT_KM) return estimate();
  try {
    const r = await routing.routeBetween(point(from), point(to));
    if (r && Number.isFinite(r.durationS) && r.durationS >= 0) return { minutes: Math.max(1, Math.ceil((r.durationS * traffic) / 60)), distanceKm: Math.round((r.distanceM / 1000) * 10) / 10, source: 'road' };
  } catch (_) { /* fall through to the estimate */ }
  return estimate();
};

/** Where a booking's rider waits: the chosen pickup point (outbound) or the route's far end (return trips start there). */
const pickupOf = (booking, trip) => {
  if (booking.pickupPoint) { const p = booking.pickupPoint; return { id: p.id, label: p.label, lat: p.lat, lng: p.lng, sortOrder: p.sortOrder ?? 0 }; }
  if (trip.direction === 'RETURN' && trip.route) return { id: 'return-start', label: trip.route.destLabel, lat: trip.route.destLat, lng: trip.route.destLng, sortOrder: 0 };
  return null;
};

/** Pickups still to be served before this one (riders not yet arrived-at or on board), so each stop adds a few minutes. */
const stopsBefore = (booking, bookings, trip) => {
  const me = pickupOf(booking, trip); if (!me) return 0;
  const ids = new Set();
  for (const b of bookings) {
    if (b.id === booking.id || b.status !== 'HELD' || b.arrivedAt) continue;
    const p = pickupOf(b, trip);
    if (p && p.id !== me.id && p.sortOrder < me.sortOrder) ids.add(p.id);
  }
  return ids.size;
};

const ETA_MIN_FACTOR = 1; const ETA_MAX_FACTOR = 3.5; const ETA_LEARN_WEIGHT = 0.25;

/** The traffic allowance for a route: what the system has learned on that route, else the country setting. */
const factorFor = (route, values) => (route && Number(route.etaFactor) >= 1 ? Number(route.etaFactor) : (Number(values.tag_eta_traffic_factor) >= 1 ? Number(values.tag_eta_traffic_factor) : 1.3));

/**
 * Learn from a real arrival: we predicted `predictedMin` minutes (by road, with factor f) and the host took `actualMin`.
 * New factor = moving average (25% weight to the new trip), kept between 1 and 3.5. Short or absurd samples are ignored.
 * @returns {number|null} the new factor, or null if the sample was not usable
 */
const learnedFactor = ({ current, predictedMin, actualMin }) => {
  if (!(predictedMin >= 8) || !(actualMin >= 1) || actualMin > 120 || !(current >= 1)) return null;
  const sample = Math.min(ETA_MAX_FACTOR, Math.max(ETA_MIN_FACTOR, current * (actualMin / predictedMin)));
  const next = current + ETA_LEARN_WEIGHT * (sample - current);
  return Math.round(Math.min(ETA_MAX_FACTOR, Math.max(ETA_MIN_FACTOR, next)) * 100) / 100;
};

const msg = (n) => (n <= 1 ? 'about 1 minute' : `about ${n} minutes`);

/**
 * Work out each waiting rider's arrival time from the host's position and send any alert that has become due.
 * `bookings` = this trip's bookings (with pickupPoint). Each alert is claimed with a conditional update first, so two overlapping
 * location pings can never send the same alert twice.
 * @returns {Promise<Array<{bookingId:string, kind:'first'|'second', minutes:number}>>}
 */
const evaluateAlerts = async ({ prisma, trip, bookings, pos, values, routing, notify, now = new Date() }) => {
  const first = Number(values.tag_alert_first_minutes) || 30;
  const second = Number(values.tag_alert_second_minutes) || 20;
  const dwell = Number(values.tag_stop_minutes) || 0;
  values = { ...values, tag_eta_traffic_factor: factorFor(trip.route, values) };
  const sent = [];
  for (const b of bookings) {
    if (b.status !== 'HELD' || b.arrivedAt) continue;
    const pk = pickupOf(b, trip); if (!pk) continue;
    const eta = await etaToPoint({ from: pos, to: pk, values, routing });
    const minutes = eta.minutes + stopsBefore(b, bookings, trip) * dwell;
    if (b.lastEtaMin !== minutes) await prisma.tagBooking.updateMany({ where: { id: b.id }, data: { lastEtaMin: minutes } }).catch(() => {});
    let kind = null;
    if (!b.alert2SentAt && minutes <= second) kind = 'second';
    else if (!b.alert1SentAt && !b.alert2SentAt && minutes <= first && minutes > second) kind = 'first';
    if (!kind) continue;
    const claim = await prisma.tagBooking.updateMany({
      where: { id: b.id, status: 'HELD', ...(kind === 'second' ? { alert2SentAt: null } : { alert1SentAt: null, alert2SentAt: null }) },
      data: {
        ...(kind === 'second' ? { alert2SentAt: now, ...(b.alert1SentAt ? {} : { alert1SentAt: now }) } : { alert1SentAt: now }),
        // remembered so the real arrival can teach the route's traffic allowance (only road-routed predictions are used)
        etaPredMin: eta.source === 'road' ? minutes : null, etaPredAt: eta.source === 'road' ? now : null,
      },
    });
    if (claim.count !== 1) continue;
    sent.push({ bookingId: b.id, kind, minutes });
    if (notify) {
      notify({
        userId: b.commuterId,
        title: kind === 'second' ? 'Your driver is almost there' : 'Your driver is on the way',
        message: kind === 'second' ? `Your driver is ${msg(minutes)} from ${pk.label}. Please get ready.` : `Your driver is ${msg(minutes)} from ${pk.label}.`,
        type: 'TAG_ALERT', data: { tripId: trip.id, bookingId: b.id, minutes, kind },
      }).catch(() => {});
    }
  }
  return sent;
};

module.exports = { factorFor, learnedFactor, etaToPoint, evaluateAlerts, pickupOf, stopsBefore, ROUTING_MAX_STRAIGHT_KM };
