// Travel partner portal: the events Runserv wants this partner to approve. Open one, read it, approve or reject with a reason.
import PartnerEventForm from './PartnerEventForm';
import { useSearchParams } from 'react-router-dom';
import TripDemand from '@/components/TripDemand';
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import TravellerPanel from '@/components/TravellerPanel';
import { travelPartnerAPI, PartnerEventRow, SettlementRow } from '@/services/api/travel';
import { useAuthStore } from '@/store/authStore';

const when = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const money = (n: number, c: string) => `${c} ${Number(n).toLocaleString('en-US')}`;
const STATUS: Record<string, string> = { PENDING: 'Waiting for you', APPROVED: 'Approved', REJECTED: 'Rejected', NOT_REQUIRED: '' };
type Tab = 'WAITING' | 'DONE';

const PartnerEvents: React.FC = () => {
  const me = useAuthStore((s) => s.user?.travelPartner);
  const canDecide = me?.role === 'OWNER' || me?.role === 'APPROVER';
  const [tab, setTab] = useState<Tab>('WAITING');
  const [params, setParams] = useSearchParams();
  const focus = params.get('event');   // set when opened from the notification bell
  const [rows, setRows] = useState<PartnerEventRow[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [owed, setOwed] = useState<SettlementRow[]>([]);
  useEffect(() => { travelPartnerAPI.settlements().then(setOwed).catch(() => {}); }, []);
  const [people, setPeople] = useState<Record<string, Awaited<ReturnType<typeof travelPartnerAPI.attendees>>>>({});
  const showPeople = async (id: string) => { try { setPeople({ ...people, [id]: await travelPartnerAPI.attendees(id) }); } catch (e: any) { window.alert(apiError(e)); } };

  const load = useCallback(async () => { setLoading(true); setErr(''); try { setRows(await travelPartnerAPI.events()); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); }, [load, focus]);

  const [editing, setEditing] = useState<PartnerEventRow | 'new' | null>(null);

  const decide = async (r: PartnerEventRow, action: 'approve' | 'reject') => {
    let note: string | undefined;
    if (action === 'reject') { note = window.prompt('Why are you rejecting it? Runserv staff will read this and fix it.') || undefined; if (!note) return; }
    else if (!window.confirm(`Approve "${r.title}"? It goes live in the Runserv app straight away.`)) return;
    setBusy(true);
    try { await travelPartnerAPI.decide(r.id, action, note); await load(); } catch (e: any) { window.alert(apiError(e)); } finally { setBusy(false); }
  };

  const shown = rows.filter((r) => (focus ? r.id === focus : tab === 'WAITING' ? r.partnerApproval === 'PENDING' && r.status === 'PENDING_APPROVAL' : !(r.partnerApproval === 'PENDING' && r.status === 'PENDING_APPROVAL')));
  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Your events</h1>
        <TripDemand url="/partner/travel/plans" />
        {canDecide && <button className="my-2 px-4 py-2 rounded-lg bg-primary-600 text-white text-sm" onClick={() => setEditing('new')}>Post an event</button>}
        {editing && <PartnerEventForm key={editing === 'new' ? 'new' : editing.id} event={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setTab('DONE'); load(); }} />}
        <p className="text-sm text-gray-500">Runserv sends you trips and events that you are licensed to run. Read each one. Approve it if the price, dates, what is included and the travel documents are right. If something is wrong, reject it and say what to fix.</p>
        <p className="text-sm text-gray-500 mt-1">Sending us a photo for your event? Use 1600 × 900 px (16:9, landscape), at least 1200 × 675, in JPG, PNG or WebP, up to 5 MB. Keep faces, logos and words in the middle, because the app crops the edges.</p>
        {!canDecide && <p className="text-sm text-amber-700 mt-1">Your account can view but not approve. Ask your owner to change your role.</p>}
      </div>
      <div className="flex gap-2"><button className={pill(tab === 'WAITING')} onClick={() => setTab('WAITING')}>Waiting for you</button><button className={pill(tab === 'DONE')} onClick={() => setTab('DONE')}>My events</button></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {focus && <button className="underline text-sm" onClick={() => setParams({})}>Show all events</button>}
          {shown.map((r) => (
            <Card key={r.id}>
              <div className="flex gap-4">
                {r.coverUrl && <img src={r.coverUrl} alt="" className="w-28 h-20 object-cover rounded-lg flex-shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><div className="font-semibold text-gray-900">{r.title}</div><div className="text-sm text-gray-500">{when(r.startAt)}{r.city ? ` · ${r.city}` : ''}{r.isInternational ? ` · International (${r.destinationCountry})` : ''}</div></div>
                    <div className="text-sm text-gray-600">{money(r.price, r.currency)} · {r.capacity} seats <span className="ml-2 font-medium">{r.status === 'PUBLISHED' ? 'Live' : r.status === 'PENDING_APPROVAL' && r.partnerApproval === 'APPROVED' ? 'Waiting for Runserv' : STATUS[r.partnerApproval]}</span>
                    {canDecide && r.status === 'DRAFT' && r.partnerApproval === 'REJECTED' && <button className="ml-2 underline" onClick={() => setEditing(r)}>Fix and resend</button>}</div>
                  </div>
                  {r.partnerNote && <div className="text-sm text-gray-600 mt-1">Note: {r.partnerNote}</div>}
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => setOpen(open === r.id ? null : r.id)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">{open === r.id ? 'Hide details' : 'Read details'}</button>
                    {r.seatsTaken > 0 && <button onClick={() => showPeople(r.id)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">People going ({r.seatsTaken})</button>}
                    {canDecide && r.partnerApproval === 'PENDING' && r.status === 'PENDING_APPROVAL' && <>
                      <button disabled={busy} onClick={() => decide(r, 'approve')} className="px-3 py-1 text-sm bg-green-600 text-white rounded-lg disabled:opacity-50">Approve</button>
                      <button disabled={busy} onClick={() => decide(r, 'reject')} className="px-3 py-1 text-sm border border-red-300 text-red-700 rounded-lg disabled:opacity-50">Reject</button></>}
                  </div>
                  {r.isInternational && r.seatsTaken > 0 && <div className="mt-3"><TravellerPanel eventId={r.id} partner /></div>}
                  {people[r.id] && (
                    <div className="mt-3 border-t pt-3 text-sm overflow-x-auto">
                      <table className="w-full text-left"><thead><tr className="text-gray-500"><th className="pr-3">Ref</th><th className="pr-3">Name</th><th className="pr-3">Phone</th><th className="pr-3">Seats</th><th className="pr-3">Who is going</th><th className="pr-3">Paid</th><th>Pickup</th></tr></thead>
                        <tbody>{people[r.id].map((p) => <tr key={p.ref} className="border-t"><td className="pr-3 py-1">{p.ref}</td><td className="pr-3">{p.name}</td><td className="pr-3">{p.phone}</td><td className="pr-3">{p.seats}</td><td className="pr-3">{p.names.join(', ')}</td><td className="pr-3">{p.fullyPaid ? 'Paid in full' : `Balance ${p.balance.toLocaleString('en-US')}`}</td><td>{p.pickupPoint || ''}</td></tr>)}</tbody></table>
                    </div>)}
                  {open === r.id && (
                    <div className="mt-3 text-sm text-gray-700 space-y-2 border-t pt-3">
                      {r.summary && <p className="font-medium">{r.summary}</p>}
                      {r.description && <p className="whitespace-pre-line">{r.description}</p>}
                      {(r.venueName || r.venueAddress) && <p><b>Where:</b> {[r.venueName, r.venueAddress].filter(Boolean).join(', ')}</p>}
                      {r.endAt && <p><b>Ends:</b> {when(r.endAt)}</p>}
                      {r.includes.length > 0 && <p><b>Included:</b> {r.includes.join('; ')}</p>}
                      {r.excludes.length > 0 && <p><b>Not included:</b> {r.excludes.join('; ')}</p>}
                      {r.travelDocsRequired.length > 0 && <p><b>Travel documents:</b> {r.travelDocsRequired.join(', ')}</p>}
                      {r.itinerary.length > 0 && <div><b>Plan:</b><ul className="list-disc ml-5">{r.itinerary.map((x, i) => <li key={i}>{x.when ? `${x.when}: ` : ''}{x.title}{x.detail ? ` — ${x.detail}` : ''}</li>)}</ul></div>}
                    </div>)}
                </div>
              </div>
            </Card>))}
          {shown.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">{tab === 'WAITING' ? 'Nothing is waiting for you.' : 'Nothing here yet.'}</p></Card>}
        </div>)}
      {owed.length > 0 && (
        <Card>
          <h2 className="font-semibold mb-3">What Runserv owes you</h2>
          <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="py-2">Event</th><th>Amount</th><th>Status</th></tr></thead><tbody>
            {owed.map((o) => (<tr key={o.id} className="border-t"><td className="py-2">{o.event?.title}</td><td>{money(o.partnerAmount, o.currency)}</td><td>{o.status === 'PAID' ? `Paid${o.transferRef ? `, reference ${o.transferRef}` : ''}` : 'To be paid'}</td></tr>))}
          </tbody></table>
        </Card>)}
    </div>
  );
};
export default PartnerEvents;
