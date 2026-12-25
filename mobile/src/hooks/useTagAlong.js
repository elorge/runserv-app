// mobile/src/hooks/useTagAlong.js
// Whether Tag Along is switched on for this user's country, plus the rules the screens show. Off on any error, so the tile stays hidden.
import { useEffect, useState } from 'react';
import { tagAPI } from '../services/api';

export function useTagAlong() {
  const [state, setState] = useState({ enabled: false, config: null, loading: true });
  useEffect(() => {
    let alive = true;
    tagAPI.config()
      .then((r) => { if (alive) setState({ enabled: !!r?.data?.enabled, config: r?.data?.config ?? null, loading: false }); })
      .catch(() => { if (alive) setState({ enabled: false, config: null, loading: false }); });
    return () => { alive = false; };
  }, []);
  return state;
}
