// Operations > Trip chat: switch in-app chat Live/Off, set the rules, and review reported messages.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle, Power, Save, Flag } from 'lucide-react';
import { Button, Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { chatAdminAPI, ChatSettings, ChatReport } from '@/services/api/chat';

const TripChatSettings: React.FC = () => {
  const [s, setS] = useState<ChatSettings | null>(null);
  const [draft, setDraft] = useState<ChatSettings | null>(null);
  const [reports, setReports] = useState<ChatReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const v = await chatAdminAPI.settings(); setS(v); setDraft(v); setReports(await chatAdminAPI.reports().catch(() => [])); }
    catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async () => {
    if (!s) return;
    const next = !s.enabled;
    if (!window.confirm(next ? 'Switch chat ON? Drivers/partners and customers can message each other from the moment a trip is accepted.' : 'Switch chat OFF? Chat buttons disappear in the app. Existing messages are kept.')) return;
    setBusy(true);
    try { const v = await chatAdminAPI.save({ enabled: next }); setS(v); setDraft(v); toast.success(next ? 'Chat is LIVE' : 'Chat is OFF'); } catch (e: any) { toast.error(apiError(e)); } finally { setBusy(false); }
  };
  const dirty = !!s && !!draft && JSON.stringify({ ...s, enabled: 0 }) !== JSON.stringify({ ...draft, enabled: 0 });
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try { const { readOnlyMinutes, retentionDays, perMinute, phoneHandling } = draft; const v = await chatAdminAPI.save({ readOnlyMinutes, retentionDays, perMinute, phoneHandling }); setS(v); setDraft(v); toast.success('Saved'); } catch (e: any) { toast.error(apiError(e)); } finally { setBusy(false); }
  };

  if (loading) return <div className="p-10 flex justify-center"><Spinner /></div>;
  if (err || !s || !draft) return <div className="p-6 text-red-600">{err || 'Could not load chat settings.'}</div>;
  const field = (label: string, key: 'readOnlyMinutes' | 'retentionDays' | 'perMinute', hint: string) => (
    <label className="block">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      <input type="number" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })} />
      <span className="text-xs text-gray-500">{hint}</span>
    </label>
  );
  return (
    <div className="space-y-6 p-6 max-w-3xl">
      <div className="flex items-center gap-3"><MessageCircle className="w-6 h-6 text-primary-600" /><h1 className="text-2xl font-bold">Trip chat</h1></div>
      <Card>
        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <p className="font-semibold">{s.enabled ? 'Chat is LIVE' : 'Chat is OFF'}</p>
            <p className="text-sm text-gray-500">Opens when a driver or delivery partner accepts. Only the two people on the trip can read it.</p>
          </div>
          <Button onClick={toggle} disabled={busy} variant={s.enabled ? 'secondary' : 'primary'}><Power className="w-4 h-4 mr-2" />{s.enabled ? 'Switch off' : 'Switch on'}</Button>
        </div>
      </Card>
      <Card>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          {field('Read-only after trip ends (minutes)', 'readOnlyMinutes', 'Then the chat closes. Default 30.')}
          {field('Keep messages for (days)', 'retentionDays', 'Older messages are deleted daily. Default 90.')}
          {field('Messages per minute (per person)', 'perMinute', 'Stops spam. Default 20.')}
          <label className="block">
            <span className="text-sm font-medium text-gray-700">Phone numbers typed in chat</span>
            <select className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" value={draft.phoneHandling} onChange={(e) => setDraft({ ...draft, phoneHandling: e.target.value as 'FLAG' | 'BLOCK' })}>
              <option value="FLAG">Allow, but mark the message</option>
              <option value="BLOCK">Block the message</option>
            </select>
            <span className="text-xs text-gray-500">Keeps people on in-app calls (protects your fee).</span>
          </label>
        </div>
        <div className="px-5 pb-5"><Button onClick={save} disabled={!dirty || busy}><Save className="w-4 h-4 mr-2" />Save rules</Button></div>
      </Card>
      <Card>
        <div className="p-5">
          <div className="flex items-center gap-2 mb-3"><Flag className="w-4 h-4" /><h2 className="font-semibold">Reported messages</h2></div>
          {reports.length === 0 ? <p className="text-sm text-gray-500">No reports.</p> : (
            <ul className="divide-y">{reports.map((r) => (
              <li key={r.id} data-focus={r.message.id} className="py-3 text-sm">
                <p className="text-gray-900">“{r.message.body}”</p>
                <p className="text-xs text-gray-500">{r.message.kind} trip {r.message.tripId} · sender {r.message.senderId} · reported {new Date(r.createdAt).toLocaleString()}{r.reason ? ` · ${r.reason}` : ''}</p>
              </li>))}</ul>
          )}
        </div>
      </Card>
    </div>
  );
};
export default TripChatSettings;
