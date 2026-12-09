// mobile/src/components/home/useIncomingRequests.js
// The requests waiting for this driver or courier, for the "Incoming requests" card on Home. It reuses the same calls as the full
// request queue screens (nearby-requests, accept, decline, the live socket events), so the rules are unchanged:
//   * a ride/parcel is accepted with the same endpoint, and a 402 still sends them to top up first
//   * declining a request that was sent to this driver tells the server; open requests are just hidden
// The full-screen queue still opens by itself when a new request arrives, exactly as before; this card is what they see when
// they come back to Home with requests still open, and its Accept / Decline work without opening the queue.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import socketService from '../../services/socket';
import { normalizeRequest, mergeRequests } from '../../utils/earnerHome';

const POLL_MS = 45 * 1000;

export default function useIncomingRequests({
  kind, enabled, navigation, fetchNearby, newEvent, cancelEvent, accept, decline, activeScreen, goTopUp, strings,
}) {
  const [requests, setRequests] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const dismissed = useRef(new Set());
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const refresh = useCallback(async () => {
    if (!enabled) { setRequests([]); return; }
    try {
      const res = await fetchNearby();
      const list = (res?.data?.requests ?? []).map((r) => normalizeRequest(kind, r)).filter((r) => r && !dismissed.current.has(r.id));
      if (alive.current) setRequests(list);
    } catch { /* offline or not eligible right now: keep what is showing */ }
  }, [enabled, kind, fetchNearby]);

  // Load when they go online, whenever Home comes back into view, and every so often while it stays open.
  useEffect(() => {
    refresh();
    const off = navigation?.addListener?.('focus', refresh);
    const timer = enabled ? setInterval(refresh, POLL_MS) : null;
    return () => { off?.(); if (timer) clearInterval(timer); };
  }, [refresh, navigation, enabled]);

  // Live: a new request appears at once; a cancellation re-checks the list.
  useEffect(() => {
    if (!enabled) return undefined;
    const onNew = (data) => {
      const r = normalizeRequest(kind, data);
      if (r && !dismissed.current.has(r.id)) setRequests((cur) => mergeRequests(cur, [r]));
    };
    const onCancel = () => { refresh(); };
    socketService.on(newEvent, onNew);
    socketService.on(cancelEvent, onCancel);
    return () => { socketService.off(newEvent, onNew); socketService.off(cancelEvent, onCancel); };
  }, [enabled, kind, newEvent, cancelEvent, refresh]);

  const onAccept = useCallback(async (req) => {
    if (busyId) return;
    setBusyId(req.id);
    try {
      await accept(req.id);
      setRequests((cur) => cur.filter((r) => r.id !== req.id));
      navigation.navigate(activeScreen.name, activeScreen.params(req.id));
    } catch (err) {
      const status = err?.status ?? err?.statusCode;
      const message = err?.message ?? strings.unavailable;
      if (status === 402) {
        Alert.alert(strings.topUpTitle, message, [
          { text: strings.dismiss, style: 'cancel' },
          { text: strings.topUp, onPress: goTopUp },
        ]);
      } else {
        Alert.alert(strings.couldNotAccept, message);
        setRequests((cur) => cur.filter((r) => r.id !== req.id));
      }
    } finally { if (alive.current) setBusyId(null); }
  }, [busyId, accept, navigation, activeScreen, goTopUp, strings]);

  const onDecline = useCallback((req) => {
    dismissed.current.add(req.id);
    if (decline && req.targeted) decline(req.id).catch(() => {});
    setRequests((cur) => cur.filter((r) => r.id !== req.id));
  }, [decline]);

  return { requests, busyId, onAccept, onDecline, refresh };
}
