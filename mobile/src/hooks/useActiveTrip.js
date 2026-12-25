// mobile/src/hooks/useActiveTrip.js
// useActiveTrip('driver-ride', true, { bg: { kind: 'socket', role: 'DRIVER' } })  — call from the screen that shows the trip.
// useActiveTripState() -> { active, bg, owners }  — for components that react to it.
import { useEffect, useSyncExternalStore } from 'react';
import { registerActiveTrip, unregisterActiveTrip, subscribeActiveTrip, getActiveTrip } from '../services/activeTrip';

export const useActiveTrip = (owner, active, info) => {
  const key = info?.bg ? `${info.bg.kind}:${info.bg.tripId || info.bg.role || ''}` : '';
  useEffect(() => {
    if (!active) return undefined;
    registerActiveTrip(owner, info || {});
    return () => unregisterActiveTrip(owner);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, active, key]);
};

export const useActiveTripState = () => useSyncExternalStore(subscribeActiveTrip, getActiveTrip, getActiveTrip);
