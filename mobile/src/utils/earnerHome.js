// mobile/src/utils/earnerHome.js — pure helpers for the driver and courier home screens (no React, easy to test).
export const ROLE_DRIVER = 'DRIVER';
export const ROLE_COURIER = 'DELIVERY_PARTNER';

/** 'morning' | 'afternoon' | 'evening' for the greeting. */
export const greetingKey = (date = new Date()) => {
  const h = date.getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
};

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/**
 * Today's numbers from GET /drivers/earnings or /partners/earnings (period=today).
 * Trips done on a FLEET vehicle are paid to the fleet, not to this person (the server sets paidToFleet on each one and leaves
 * them out of netEarnings). So a fleet driver's "earnings" would read ₦0 and mislead: for them the home shows what was paid to
 * the fleet instead.
 *   mode 'own'   → no fleet trips today: show netEarnings
 *   mode 'mixed' → some of each: show netEarnings, and say how many trips went to the fleet
 *   mode 'fleet' → every trip went to the fleet: show "Paid to your fleet" with the gross amount
 */
export const summarizeToday = (data, role) => {
  const courier = role === ROLE_COURIER;
  const list = Array.isArray(courier ? data?.deliveries : data?.rides) ? (courier ? data.deliveries : data.rides) : [];
  const fromServer = courier ? data?.totalDeliveries : data?.totalRides;
  const trips = Number.isFinite(Number(fromServer)) && fromServer !== undefined && fromServer !== null ? Number(fromServer) : list.length;
  const fleetListed = list.filter((x) => x?.paidToFleet);
  const fleetFromServer = courier ? data?.fleetDeliveries : data?.fleetTrips;
  const fleetTrips = Number.isFinite(Number(fleetFromServer)) && fleetFromServer !== undefined && fleetFromServer !== null ? Number(fleetFromServer) : fleetListed.length;
  const fleetGross = fleetListed.reduce((sum, x) => sum + num(courier ? x.grossFee : x.grossFare), 0);
  const own = num(data?.netEarnings);
  const mode = fleetTrips <= 0 ? 'own' : fleetTrips >= trips ? 'fleet' : 'mixed';
  return { trips, fleetTrips, fleetGross, ownEarnings: own, mode };
};

/** One incoming request (socket payload, or a row from /nearby-requests) as the home card needs it. Null if it has no id. */
export const normalizeRequest = (kind, raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const delivery = kind === 'delivery';
  const id = delivery ? (raw.deliveryId ?? raw.id) : (raw.rideId ?? raw.id);
  if (!id) return null;
  const km = Number(raw.distance);
  const amount = Number(delivery ? raw.estimatedFee : raw.estimatedFare);
  return {
    id: String(id), kind: delivery ? 'delivery' : 'ride',
    pickup: raw.pickupAddress || '—', dropoff: raw.dropoffAddress || '—',
    distanceKm: Number.isFinite(km) && km > 0 ? km : null,
    amount: Number.isFinite(amount) ? amount : 0,
    targeted: !!raw.targeted,
    ...(raw.pickupBearingDeg != null && raw.pickupDistanceKm != null && Number.isFinite(Number(raw.pickupBearingDeg)) && Number.isFinite(Number(raw.pickupDistanceKm))
      ? { pickupBearingDeg: Number(raw.pickupBearingDeg), pickupDistanceKm: Number(raw.pickupDistanceKm) } : {}),   // where it is on the radar (list only)
    ...(Number.isFinite(Number(raw.pickupEtaMin)) && raw.pickupEtaMin != null ? { pickupEtaMin: Number(raw.pickupEtaMin) } : {}),   // how far the rider is from this driver (list only)
  };
};

/** Merge new requests into the list: no duplicates, newest first, never more than `max`. */
export const mergeRequests = (current, incoming, max = 10) => {
  const seen = new Set();
  const out = [];
  for (const r of [...(incoming || []), ...(current || [])]) {
    if (!r || seen.has(r.id)) continue;
    seen.add(r.id); out.push(r);
    if (out.length >= max) break;
  }
  return out;
};

/** "2:10 pm" in the phone's own language and clock style; null for anything that is not a time. */
export const formatClock = (ts, locale) => {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return null;
  try { return d.toLocaleTimeString(locale || undefined, { hour: 'numeric', minute: '2-digit' }); }
  catch { return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
};

/** 'Accepted' figures: the server's rate when it is a real number, otherwise a dash. Whole numbers stay whole. */
export const formatPercent = (value) => {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return '—';
  const c = Math.max(0, Math.min(100, n));
  return `${Number.isInteger(c) ? c : Math.round(c * 10) / 10}%`;
};

/** Rating to one decimal; a dash until someone has rated this person (0 means "no ratings yet"). */
export const formatRating = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n.toFixed(1) : '—';
};

/**
 * Hours online is not tracked on the server, so the home shows "Online since 2:10 pm". The time is when THIS phone last
 * switched them online; if that is missing or more than a day old we say nothing rather than guess.
 */
export const ONLINE_SINCE_MAX_MS = 24 * 60 * 60 * 1000;
export const validOnlineSince = (ts, now = Date.now()) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 && n <= now + 60 * 1000 && now - n <= ONLINE_SINCE_MAX_MS ? n : null;
};
