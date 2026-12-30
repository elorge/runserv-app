// Travel > International: passport details and documents per international trip, and holiday (vacation) requests.
import React, { useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import TravellerPanel from '@/components/TravellerPanel';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, travelIntlAPI, TravelEventRow, VacationRow } from '@/services/api/travel';

const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : '-');

const TravelInternational: React.FC = () => {
  const [events, setEvents] = useState<TravelEventRow[]>([]);
  const [eventId, setEventId] = useState('');
  const [reqs, setReqs] = useState<VacationRow[]>([]);
  const [loading, setLoading] = useState(true); const [err, setErr] = useState('');
  const [draft, setDraft] = useState<Record<string, { reply: string; amount: string }>>({});
  const loadReqs = async () => { try { setReqs(await travelIntlAPI.vacations()); } catch (e: any) { setErr(apiError(e)); } };
  const wanted = new URLSearchParams(window.location.search).get('event');
  useEffect(() => { (async () => { try { const l = await travelAdminAPI.events({}); const intl = l.filter((e: TravelEventRow) => (e.isInternational || e.id === wanted) && e.status !== 'DRAFT'); setEvents(intl); const first = intl.find((e) => e.id === wanted) || intl[0]; if (first) setEventId(first.id); await loadReqs(); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } })(); }, []);
  const reply = async (r: VacationRow, close = false) => {
    const x = draft[r.id] || { reply: '', amount: '' };
    try { await travelIntlAPI.replyVacation(r.id, { reply: x.reply || undefined, amount: x.amount ? Number(x.amount) : undefined, close }); setDraft({ ...draft, [r.id]: { reply: '', amount: '' } }); await loadReqs(); } catch (e: any) { window.alert(apiError(e)); }
  };
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-gray-900">Travel international</h1><p className="text-sm text-gray-500">Passport details and documents for international trips, and holiday requests from customers.</p></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        {events.length === 0 ? <Card><p className="text-sm text-gray-500">No international trips yet.</p></Card> : (<>
          <select className={inp} value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id}>{e.title} · {day(e.startAt)} · {e.status}</option>)}</select>
          {eventId && <TravellerPanel key={eventId} eventId={eventId} />}
        </>)}
        <Card>
          <h2 className="font-semibold mb-3">Holiday requests</h2>
          {reqs.length === 0 && <p className="text-sm text-gray-500">No requests.</p>}
          {reqs.map((r) => (<div key={r.id} className="border-t py-3 text-sm">
            <div className="flex justify-between"><div><b>{r.destination}</b> · {r.travellers} traveller{r.travellers > 1 ? 's' : ''} · {day(r.fromDate)} to {day(r.toDate)}{r.budget ? ` · budget ${r.budget.toLocaleString('en-US')}` : ''}</div><span className="text-gray-500">{r.status}</span></div>
            <div className="text-gray-500">{r.user ? `${r.user.firstName} ${r.user.lastName} · ${r.user.phone || r.user.email || ''}` : ''}</div>
            {r.notes && <p className="mt-1">{r.notes}</p>}
            {r.reply && <p className="mt-1 text-gray-700">Your reply: {r.reply}{r.replyAmount ? ` (${r.replyAmount.toLocaleString('en-US')})` : ''}</p>}
            {r.status !== 'CLOSED' && (<div className="grid md:grid-cols-6 gap-2 mt-2"><textarea className={`${inp} md:col-span-3`} rows={2} placeholder="Reply to the customer" value={draft[r.id]?.reply || ''} onChange={(e) => setDraft({ ...draft, [r.id]: { reply: e.target.value, amount: draft[r.id]?.amount || '' } })} />
              <input className={`${inp} md:col-span-1`} placeholder="Price" value={draft[r.id]?.amount || ''} onChange={(e) => setDraft({ ...draft, [r.id]: { reply: draft[r.id]?.reply || '', amount: e.target.value } })} />
              <button className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm" onClick={() => reply(r)}>Send reply</button><button className="px-3 py-1.5 border rounded-lg text-sm" onClick={() => reply(r, true)}>Close</button></div>)}
          </div>))}
        </Card>
      </>)}
    </div>
  );
};
export default TravelInternational;
