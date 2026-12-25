// mobile/src/hooks/useShareTripLocation.js
// Sends this phone's position to the server while a Tag Along trip is running, so riders can follow the car and the
// "your driver is N minutes away" alerts can be worked out. Foreground only: the app must stay open on the trip screen.
import { useEffect, useRef, useState } from 'react';
import * as Location from '../shims/Location';
import { tagAPI } from '../services/api';

export default function useShareTripLocation(tripId, active) {
  const [state, setState] = useState('idle');      // idle | starting | sharing | denied | error
  const [lastSentAt, setLastSentAt] = useState(null);
  const sub = useRef(null);
  const busy = useRef(false);

  useEffect(() => {
    if (!tripId || !active) { setState('idle'); return undefined; }
    let alive = true;
    (async () => {
      setState('starting');
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm?.status !== 'granted') { if (alive) setState('denied'); return; }
        sub.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy?.High ?? 4, timeInterval: 8000, distanceInterval: 15 },
          (pos) => {
            if (!alive || busy.current || !pos?.coords) return;
            busy.current = true;
            tagAPI.sendLocation(tripId, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy })
              .then(() => { if (alive) { setLastSentAt(Date.now()); setState('sharing'); } })
              .catch((e) => { if (alive && e?.code !== 'TAG_RATE_LIMIT') setState('error'); })
              .finally(() => { busy.current = false; });
          },
        );
        if (alive) setState('sharing');
      } catch (_) { if (alive) setState('error'); }
    })();
    return () => { alive = false; try { sub.current?.remove?.(); } catch (_) { /* already gone */ } sub.current = null; };
  }, [tripId, active]);

  return { state, lastSentAt };
}
