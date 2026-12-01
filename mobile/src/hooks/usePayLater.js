// mobile/src/hooks/usePayLater.js — offers (for the Home banner) and eligible lines (for the payment selector).
import { useCallback, useEffect, useState } from 'react';
import { payLaterAPI } from '../services/api';
import { unwrap } from '../utils/payLater';

export function usePayLater({ auto = true } = {}) {
  const [state, setState] = useState({ loading: auto, enabled: false, offers: [], lines: [] });
  const refresh = useCallback(async () => {
    const [o, l] = await Promise.allSettled([payLaterAPI.offers(), payLaterAPI.lines()]);
    const offers = o.status === 'fulfilled' ? (unwrap(o.value).offers ?? []) : [];
    const enabled = o.status === 'fulfilled' ? unwrap(o.value).enabled === true : false;
    const lines = l.status === 'fulfilled' ? (unwrap(l.value).lines ?? []) : [];
    setState({ loading: false, enabled, offers, lines });     // any failure = nothing shown, never a broken promise
  }, []);
  useEffect(() => { if (auto) refresh(); }, [auto, refresh]);
  return { ...state, refresh };
}
