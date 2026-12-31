import { useCallback, useEffect, useState } from 'react';
import api from '@/services/api';
import { useAuthStore } from '@/store/authStore';

type Item = { id: string; subject: string; body: string; createdAt: string; recipients?: number; read?: number; waiting?: number; readAt?: string | null };
const field = 'mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const why = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

export default function Mail() {
  const role = useAuthStore((s: any) => s.user?.role);
  const staff = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const [items, setItems] = useState<Item[]>([]);
  const [f, setF] = useState({ audience: 'ONE', to: '', subject: '', body: '', email: false, service: false });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const r = await api.get(staff ? '/mail/admin' : '/mail'); setItems(staff ? r.data.data.campaigns : r.data.data.items); }
    catch (e) { setNote(why(e)); }
  }, [staff]);
  useEffect(() => { load(); }, [load]);

  const send = async () => {
    setBusy(true); setNote('');
    try {
      const first = (await api.post('/mail/admin', f)).data.data;
      if (!window.confirm(`Send "${f.subject}" to ${first.recipients} ${first.recipients === 1 ? 'person' : 'people'}${f.email ? ' in the app and by email' : ''}? This cannot be undone.`)) return;
      const done = (await api.post('/mail/admin', { ...f, confirmCount: first.recipients })).data.data;
      if (!done.sent) { setNote('The number of recipients changed. Press Send again.'); return; }
      setNote(`Sent to ${done.sent}.`); setF({ ...f, subject: '', body: '' }); await load();
    } catch (e) { setNote(why(e)); } finally { setBusy(false); }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">Mail</h1>
      {staff && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <label className="block text-sm">Send to
            <select className={field} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
              <option value="ONE">One person</option><option value="CUSTOMER">All customers</option><option value="DRIVER">All drivers</option><option value="COURIER">All couriers</option><option value="ALL">Everyone</option>
            </select>
          </label>
          {f.audience === 'ONE' && <label className="block text-sm">Their email or phone<input className={field} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>}
          <label className="block text-sm">Subject<input className={field} maxLength={150} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></label>
          <label className="block text-sm">Message<textarea className={field} rows={8} maxLength={10000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} />Also send by email (marketing goes only to people who ticked the box)</label>
          {f.email && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.service} onChange={(e) => setF({ ...f, service: e.target.checked })} />Service notice, not marketing: email everyone chosen</label>}
          <button disabled={busy || !f.subject.trim() || !f.body.trim()} onClick={send} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm disabled:opacity-50">{busy ? 'Please wait…' : 'Send'}</button>
        </div>
      )}
      {note && <p role="status" className="text-sm text-gray-700">{note}</p>}
      {items.map((m) => (
        <details key={m.id} className="bg-white border border-gray-200 rounded-xl p-4" onToggle={(e) => { if (!staff && (e.target as HTMLDetailsElement).open) api.post(`/mail/${m.id}/read`).catch(() => {}); }}>
          <summary className="cursor-pointer"><span className={!staff && !m.readAt ? 'font-bold' : 'font-medium'}>{m.subject}</span><span className="ml-2 text-xs text-gray-500">{new Date(m.createdAt).toLocaleString()}{staff && ` · read by ${m.read} of ${m.recipients}${m.waiting ? ` · ${m.waiting} emails still queued` : ''}`}</span></summary>
          <p className="mt-2 text-sm whitespace-pre-wrap">{m.body}</p>
        </details>
      ))}
    </div>
  );
}
