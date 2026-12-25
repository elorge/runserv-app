// mobile/src/services/activeTrip.js
// One small registry of "a trip is happening right now" (customer ride, delivery, driver ride, courier run, Tag Along trip as host
// or rider). Screens register with useActiveTrip(); ActiveTripManager (components/ActiveTripManager.js) reacts: it keeps the screen
// awake, starts the background location service when an entry asks for it, and AppNavigator shows the unlock overlay (instead of
// replacing the whole app) while any trip is active.
const entries = new Map();          // owner -> { bg?: { kind:'tag', tripId } | { kind:'socket', role } }
const listeners = new Set();
let version = 0;
let snapshot = { active: false, bg: null, owners: [] };

const rebuild = () => {
  const owners = [...entries.keys()];
  const bg = [...entries.values()].map((e) => e.bg).find(Boolean) || null;
  snapshot = { active: owners.length > 0, bg, owners };
  version += 1;
  listeners.forEach((l) => { try { l(); } catch (_) { /* a bad listener must not break the others */ } });
};

export const registerActiveTrip = (owner, info = {}) => { entries.set(owner, info); rebuild(); };
export const unregisterActiveTrip = (owner) => { if (entries.delete(owner)) rebuild(); };
export const subscribeActiveTrip = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getActiveTrip = () => snapshot;
export const _resetActiveTrips = () => { entries.clear(); rebuild(); };
export const _version = () => version;
