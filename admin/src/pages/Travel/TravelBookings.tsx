// Travel > Bookings: every booking with its payments, refunds and timeline. Staff can give a goodwill refund out of forfeited money,
// and mark a seat attended or a no-show. A check button shows whether event money adds up.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, TravelBookingRow } from '@/services/api/travel';

const STATUS = ['', 'HELD', 'RESERVED', 'PAID', 'LAPSED', 'CANCELLED_BY_USER', 'CANCELLED_BY_EVENT', 'EXPIRED', 'COMPLETED', 'NO_SHOW'];
const LABEL: Record<string, string> = { '': 'All', HELD: 'On hold', RESERVED: 'Deposit paid', PAID: 'Paid in full', LAPSED: 'Lapsed', CANCELLED_BY_USER: 'Withdrawn', CANCELLED_BY_EVENT: 'Event cancelled', EXPIRED: 'Hold expired', COMPLETED: 'Completed', NO_SHOW: 'No-show' };
const n = (v: string | number | undefined | null) => Number(v || 0).toLocaleString('en-US');
const when = (s?: string | null) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');

const TravelBookings: React.FC = () => {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<TravelBookingRow[]>([]);
  const [sel, setSel] = useState<TravelBookingRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [check, setCheck] = useState('');

  const load = useCallback(async () => { setLoading(true); setErr(''); try { setRows(await travelAdminAPI.bookings({ status: status || undefined, q: q.trim() || undefined })); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } }, [status, q]);
  useEffect(() => { load(); }, [load]);
  const open = async (id: string) => { try { setSel(await travelAdminAPI.booking(id)); } catch (e: any) { window.alert(apiError(e)); } };
  const refund = async (b: TravelBookingRow) => {
    const amt = Number(window.prompt(`Refund how much? Up to ${n(b.forfeitedTotal)} (money that was kept) goes back to the customer's wallet.`) || 0);
    if (!(amt > 0)) return;
    const reason = window.prompt('Why? (kept on the booking)') || '';
    try { await travelAdminAPI.refund(b.id, amt, reason); await open(b.id); load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const mark = async (b: TravelBookingRow, what: 'attended' | 'no-show') => { try { await travelAdminAPI.mark(b.id, what); await open(b.id); load(); } catch (e: any) { window.alert(apiError(e)); } };
  const reconcile = async () => { setCheck('Checking…'); try { const r = await travelAdminAPI.reconcile(); setCheck(r.problems.length ? `PROBLEM: ${r.problems.length} event account(s) do not match. First: ${r.problems[0].eventId} (ledger ${r.problems[0].ledger}, expected ${r.problems[0].expected}).` : `All good. ${r.events} event account(s) match the bookings.`); } catch (e: any) { setCheck(apiError(e)); } };
  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">Travel bookings</h1><p className="text-sm text-gray-500">Seats held and booked. Money for each event sits in its own account until the event is settled.</p></div>
        <div className="flex items-center gap-2"><button onClick={reconcile} className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50">Check the money</button><input className="border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="Reference (TRV-…)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {check && <div className={`p-3 rounded-lg text-sm ${check.startsWith('PROBLEM') ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>{check}</div>}
      <div className="flex flex-wrap gap-2">{STATUS.map((s) => <button key={s} className={pill(status === s)} onClick={() => setStatus(s)}>{LABEL[s]}</button>)}</div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <Card>
          <div className="overflow-x-auto"><table className="w-full text-sm text-left">
            <thead><tr className="text-gray-500"><th className="py-2 pr-3">Ref</th><th className="pr-3">Customer</th><th className="pr-3">Event</th><th className="pr-3">Seats</th><th className="pr-3">Paid</th><th className="pr-3">Total</th><th className="pr-3">Status</th><th></th></tr></thead>
            <tbody>{rows.map((b) => (
              <tr key={b.id} className="border-t"><td className="py-2 pr-3 font-medium">{b.ref}</td><td className="pr-3">{b.user?.firstName} {b.user?.lastName}<div className="text-xs text-gray-500">{b.user?.phone}</div></td><td className="pr-3">{b.event?.title}</td><td className="pr-3">{b.qty}</td><td className="pr-3">{n(b.paidTotal)}</td><td className="pr-3">{n(b.total)}</td><td className="pr-3">{LABEL[b.status] || b.status}</td><td><button onClick={() => open(b.id)} className="px-3 py-1 border rounded-lg hover:bg-gray-50">Open</button></td></tr>))}
            {rows.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-gray-500">No bookings here.</td></tr>}</tbody>
          </table></div>
        </Card>)}
      {sel && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{sel.ref} · {sel.event?.title} · {LABEL[sel.status] || sel.status}</h2>
            <div className="flex gap-2">
              {['PAID', 'COMPLETED', 'RESERVED'].includes(sel.status) && <><button onClick={() => mark(sel, 'attended')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Mark attended</button><button onClick={() => mark(sel, 'no-show')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">No-show</button></>}
              {Number(sel.forfeitedTotal) > 0 && ['LAPSED', 'CANCELLED_BY_USER', 'NO_SHOW', 'COMPLETED'].includes(sel.status) && <button onClick={() => refund(sel)} className="px-3 py-1 text-sm bg-primary-600 text-white rounded-lg">Goodwill refund</button>}
              <button onClick={() => setSel(null)} className="px-3 py-1 text-sm border rounded-lg">Close</button>
            </div>
          </div>
          <div className="grid md:grid-cols-4 gap-3 text-sm mt-3">
            <div><div className="text-gray-500">Customer</div>{sel.user?.firstName} {sel.user?.lastName}<div className="text-xs text-gray-500">{sel.user?.phone} {sel.user?.email}</div></div>
            <div><div className="text-gray-500">Paid / total</div>{n(sel.paidTotal)} / {n(sel.total)}</div>
            <div><div className="text-gray-500">Kept / refunded</div>{n(sel.forfeitedTotal)} / {n(sel.refundedTotal)}</div>
            <div><div className="text-gray-500">Balance due</div>{when(sel.balanceDueAt) || '—'}{sel.autoPay ? ' · auto-pay on' : ''}</div>
          </div>
          {(sel.attendees || []).length > 0 && <p className="text-sm mt-2"><b>Going:</b> {(sel.attendees || []).map((a) => a.name).join(', ')}</p>}
          <div className="grid md:grid-cols-2 gap-4 mt-3 text-sm">
            <div><div className="font-medium mb-1">Payments</div>{(sel.payments || []).map((p) => <div key={p.id} className="flex justify-between border-t py-1"><span>{when(p.createdAt)} · {p.kind}</span><span>{n(p.amount)}</span></div>)}{(sel.refunds || []).map((r) => <div key={r.id} className="flex justify-between border-t py-1 text-gray-600"><span>{when(r.createdAt)} · refund ({r.reason}) kept {n(r.forfeited)}</span><span>{n(r.amount)}</span></div>)}</div>
            <div><div className="font-medium mb-1">Timeline</div>{(sel.timeline || []).map((t, i) => <div key={i} className="border-t py-1"><span className="text-gray-500">{when(t.at)}</span> · {t.type.replace(/_/g, ' ').toLowerCase()}{t.data && (t.data as any).amount ? ` · ${n((t.data as any).amount as number)}` : ''}</div>)}</div>
          </div>
        </Card>)}
    </div>
  );
};
export default TravelBookings;
