// Tag Along > Trips and bookings (read only): what is scheduled, how full it is, and which rider has a seat. Money held is the sum of live bookings.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagTripRow, TagBookingRow } from '@/services/api/tagAlong';

const money = (n: number, c: string) => `${c} ${Number(n).toLocaleString()}`;
const when = (d: string) => new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const TRIP_TABS = [{ id: 'live', label: 'Live now' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'past', label: 'Past' }] as const;
const ago = (d?: string | null) => { if (!d) return 'no location yet'; const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000)); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
const BOOK_STATUS = ['', 'HELD', 'BOARDED', 'COMPLETED', 'CANCELLED_FREE', 'CANCELLED_LATE', 'NO_SHOW', 'REFUNDED'];

const Trips: React.FC = () => {
  const [view, setView] = useState<'trips' | 'bookings'>('trips');
  const [when_, setWhen] = useState<'upcoming' | 'past' | 'live'>('upcoming');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [trips, setTrips] = useState<TagTripRow[]>([]);
  const [books, setBooks] = useState<TagBookingRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pages: 1, heldTotal: 0, heldCount: 0 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      if (view === 'trips') { const r = await tagAdminAPI.trips({ when: when_, page }); setTrips(r.trips); setMeta((m) => ({ ...m, total: r.total, pages: r.pages })); }
      else { const r = await tagAdminAPI.bookings({ status: status || undefined, q: q.trim() || undefined, page }); setBooks(r.bookings); setMeta({ total: r.total, pages: r.pages, heldTotal: r.heldTotal, heldCount: r.heldCount }); }
    } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, [view, when_, status, q, page]);
  useEffect(() => { const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { setPage(1); }, [view, when_, status, q]);

  const cancelTrip = async (t: TagTripRow) => {
    const reason = window.prompt(`Cancel the ${when(t.departAt)} trip by ${t.host.name}? Every rider is refunded in full. Reason (shown in the log):`);
    if (!reason) return;
    const strike = t.seatsTaken > 0 && window.confirm('Count this as a cancellation strike against the host? OK = yes, Cancel = no strike.');
    try { const r = await tagAdminAPI.cancelTrip(t.id, reason, strike); window.alert(`Trip cancelled. ${r.refunded} rider(s) refunded${r.suspended ? '. The host reached the strike limit and was suspended.' : '.'}`); load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const refund = async (b: TagBookingRow) => {
    const held = b.status === 'HELD';
    const reason = window.prompt(held ? `Cancel ${b.reference} and refund ${money(b.total, b.currency)} to the rider? Reason:` : `Goodwill refund for ${b.reference}, paid from Runserv's Tag Along revenue (once per booking). Reason:`);
    if (!reason) return;
    let amount: number | undefined;
    if (!held) { const a = window.prompt('Amount to refund:'); if (!a) return; amount = Number(a); }
    try { const r = await tagAdminAPI.refundBooking(b.id, { reason, amount }); window.alert(`Refunded ${money(r.refunded, b.currency)}.`); load(); } catch (e: any) { window.alert(apiError(e)); }
  };

  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along trips and bookings</h1>
        <p className="text-sm text-gray-500">Trips are created from live routes. A booking's payment is held until the trip is done. Staff can cancel a trip (every rider is refunded in full) or refund a booking here.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={pill(view === 'trips')} onClick={() => setView('trips')}>Trips</button>
        <button className={pill(view === 'bookings')} onClick={() => setView('bookings')}>Bookings</button>
        {view === 'trips' && TRIP_TABS.map((t) => <button key={t.id} className={pill(when_ === t.id)} onClick={() => setWhen(t.id)}>{t.label}</button>)}
        {view === 'bookings' && <>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg">
            {BOOK_STATUS.map((s) => <option key={s} value={s}>{s ? s.replace('_', ' ').toLowerCase() : 'All statuses'}</option>)}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, Runserv ID, email or phone" className="ml-auto w-72 px-3 py-1.5 text-sm border border-gray-300 rounded-lg" />
        </>}
      </div>
      {view === 'bookings' && <Card><p className="text-sm text-gray-700">Held in escrow now: <span className="font-semibold">{meta.heldCount}</span> booking(s), <span className="font-semibold">{Number(meta.heldTotal).toLocaleString()}</span> in total.</p></Card>}
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <Card>
          <div className="overflow-x-auto">
            {view === 'trips' ? (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-3">Departs</th><th className="pr-3">Trip</th><th className="pr-3">Host</th><th className="pr-3">Seats</th><th className="pr-3">Price</th><th className="pr-3">Status</th><th className="pr-3">Location / payout</th><th></th></tr></thead>
                <tbody>{trips.map((t) => (
                  <tr key={t.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 whitespace-nowrap">{when(t.departAt)}</td><td className="pr-3">{t.from} to {t.to}</td>
                    <td className="pr-3">{t.host.name} <span className="text-xs text-gray-400">{t.host.publicId || ''}</span></td>
                    <td className="pr-3">{t.seatsTaken}/{t.seats}</td><td className="pr-3">{money(t.seatPrice, t.currency)} <span className="text-xs text-gray-400">+{t.feePercent}%</span></td><td className="pr-3">{t.status.replace('_', ' ').toLowerCase()}</td>
                    <td className="text-xs text-gray-600">{t.status === 'EN_ROUTE' || t.status === 'IN_PROGRESS' ? <span className={t.lastLocationAt && Date.now() - new Date(t.lastLocationAt).getTime() < 120000 ? 'text-green-700' : 'text-amber-600'}>{ago(t.lastLocationAt)}</span> : t.status === 'COMPLETED' ? (t.payoutDoneAt ? 'paid' : t.payoutDueAt ? `payout due ${when(t.payoutDueAt)}` : '') : ''}</td>
                  <td className="text-right">{['SCHEDULED', 'FULL'].includes(t.status) && <button onClick={() => cancelTrip(t)} className="text-xs text-red-600 hover:underline">Cancel trip</button>}</td>
                  <td className="text-right">{['HELD', 'COMPLETED', 'NO_SHOW', 'CANCELLED_LATE'].includes(b.status) && <button onClick={() => refund(b)} className="text-xs text-red-600 hover:underline">Refund</button>}</td>
                  </tr>))}</tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-3">Reference</th><th className="pr-3">Rider</th><th className="pr-3">Trip</th><th className="pr-3">Paid</th><th className="pr-3">Status</th><th></th></tr></thead>
                <tbody>{books.map((b) => (
                  <tr key={b.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-mono">{b.reference}</td>
                    <td className="pr-3">{b.commuter.name} <span className="text-xs text-gray-400">{b.commuter.publicId || ''}</span><br /><span className="text-xs text-gray-500">{b.commuter.phone || ''}</span></td>
                    <td className="pr-3">{b.trip.from} to {b.trip.to}<br /><span className="text-xs text-gray-500">{when(b.trip.departAt)}</span></td>
                    <td className="pr-3">{money(b.total, b.currency)}<br /><span className="text-xs text-gray-500">fee {money(b.serviceFee, b.currency)}</span></td><td>{b.status.replace('_', ' ').toLowerCase()}</td>
                  </tr>))}</tbody>
              </table>
            )}
            {(view === 'trips' ? trips.length : books.length) === 0 && <p className="text-sm text-gray-500 py-6 text-center">Nothing here.</p>}
          </div>
          {meta.pages > 1 && <div className="flex items-center justify-between pt-3 text-sm text-gray-600">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1 border rounded disabled:opacity-40">Previous</button>
            <span>Page {page} of {meta.pages} ({meta.total})</span>
            <button disabled={page >= meta.pages} onClick={() => setPage(page + 1)} className="px-3 py-1 border rounded disabled:opacity-40">Next</button>
          </div>}
        </Card>
      )}
    </div>
  );
};

export default Trips;
