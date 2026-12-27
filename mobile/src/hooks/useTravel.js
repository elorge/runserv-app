// mobile/src/hooks/useTravel.js
// Whether Travel and Tours is switched on for this user's country. Off on any error, so the tile stays hidden.
import { useEffect, useState } from 'react';
import { travelAPI } from '../services/api';

export function useTravel() {
  const [state, setState] = useState({ enabled: false, config: null, loading: true });
  useEffect(() => {
    let alive = true;
    travelAPI.config()
      .then((r) => { if (alive) setState({ enabled: !!r?.data?.enabled, config: r?.data?.config ?? null, loading: false }); })
      .catch(() => { if (alive) setState({ enabled: false, config: null, loading: false }); });
    return () => { alive = false; };
  }, []);
  return state;
}
