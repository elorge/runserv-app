// Tag Along > Finance and health: money held and earned, the daily escrow check, and trips that need a person.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagFinance, TagReconcileResult } from '@/services/api/tagAlong';

const money = (n: number, c: string) => `${c} ${Number(n || 0).toLocaleString()}`;
const when = (d?: string | null) => (d ? new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const KIND: Record<string, string> = { RUNNING_TOO_LONG: 'Running too long', NO_LOCATION: 'No car location', PAYOUT_OVERDUE: 'Payout overdue' };

const Finance: React.FC = () => {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<TagFinance | null>(null);
  const [rec, setRec] = useState<TagReconcileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const r = await tagAdminAPI.finance(days); setData(r); setRec(r.lastReconcile); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, [days]);
  useEffect(() => { load(); }, [load]);

  const runCheck = async () => {
    setBusy(true);
    try { setRec(await tagAdminAPI.reconcile()); } catch (e: any) { window.alert(apiError(e)); } finally { setBusy(false); }
  };
  const forceClose = async (id: string) => {
    const reason = window.prompt('Close this trip now? Riders still waiting are refunded; riders on board count as ridden and the host is paid for them. Reason:');
    if (!reason) return;
    try { const r = await tagAdminAPI.forceClose(id, reason); window.alert(`Trip ${r.status.toLowerCase()}. ${r.refunded} rider(s) refunded.`); load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;

  if (loading && !data) return <div className="py-12 flex justify-center"><Spinner /></div>;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along finance and health</h1>
        <p className="text-sm text-gray-500">Money held for riders, what Runserv has earned, the escrow check and trips that need a person.</p>
      </div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {data && <>
        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map((n) => <button key={n} className={pill(days === n)} onClick={() => setDays(n)}>Last {n} days</button>)}
          <span className="ml-auto text-sm text-gray-600">Open SOS: <b className={data.openSos ? 'text-red-600' : ''}>{data.openSos}</b> · Open reports: <b>{data.openReports}</b> · Hosts: {Object.entries(data.hosts).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ') || 'none'}</span>
        </div>

        {data.currencies.length === 0 && <Card><p className="text-sm text-gray-500 py-4 text-center">No Tag Along money has moved yet.</p></Card>}
        {data.currencies.map((c) => (
          <Card key={c.currency}>
            <div className="grid sm:grid-cols-3 gap-4">
              <div><div className="text-xs text-gray-500">Held for riders right now</div><div className="text-xl font-semibold">{money(c.heldNow, c.currency)}</div><div className="text-xs text-gray-500">{c.heldCount} booking(s) not yet paid out or refunded</div></div>
              <div><div className="text-xs text-gray-500">Runserv revenue, last {data.days} days</div><div className="text-xl font-semibold">{money(c.revenue - c.revenueReversed, c.currency)}</div><div className="text-xs text-gray-500">{money(c.revenue, c.currency)} earned, {money(c.revenueReversed, c.currency)} given back as goodwill</div></div>
              <div><div className="text-xs text-gray-500">Paid to hosts, last {data.days} days</div><div className="text-xl font-semibold">{money(Object.values(c.bookings).reduce((a, b) => a + b.hostPayout, 0), c.currency)}</div></div>
            </div>
            <table className="w-full text-sm mt-4">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-1 pr-3">Bookings made in this period</th><th className="pr-3">Count</th><th className="pr-3">Rider paid</th><th className="pr-3">Service fee</th><th className="pr-3">Host got</th><th>Charges kept</th></tr></thead>
              <tbody>{Object.entries(c.bookings).map(([s, b]) => (
                <tr key={s} className="border-b last:border-0"><td className="py-1 pr-3">{s.replace('_', ' ').toLowerCase()}</td><td className="pr-3">{b.count}</td><td className="pr-3">{money(b.total, c.currency)}</td><td className="pr-3">{money(b.serviceFee, c.currency)}</td><td className="pr-3">{money(b.hostPayout, c.currency)}</td><td>{money(b.cancelFee, c.currency)}</td></tr>))}
              </tbody>
            </table>
          </Card>
        ))}

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><div className="font-semibold text-gray-900">Escrow check</div><div className="text-sm text-gray-500">Every trip's held money must equal what its bookings say is held. Runs every day on its own. Last run: {when(rec?.checkedAt)}{rec ? `, ${rec.trips} trip(s)` : ''}</div></div>
            <button disabled={busy} onClick={runCheck} className="px-3 py-1.5 text-sm border rounded-lg hover:bg-gray-50 disabled:opacity-50">{busy ? 'Checking...' : 'Run now'}</button>
          </div>
          {rec && (rec.problems.length === 0
            ? <p className="text-sm text-green-700 mt-3">All balanced.</p>
            : <table className="w-full text-sm mt-3"><thead><tr className="text-left text-gray-500 border-b"><th className="py-1 pr-3">Trip</th><th className="pr-3">Ledger holds</th><th className="pr-3">Bookings say</th><th>Difference</th></tr></thead>
              <tbody>{rec.problems.map((p) => <tr key={p.tripId} className="border-b last:border-0 text-red-700"><td className="py-1 pr-3 font-mono text-xs">{p.tripId}</td><td className="pr-3">{money(p.ledger, p.currency)}</td><td className="pr-3">{money(p.expected, p.currency)}</td><td>{money(p.difference, p.currency)}</td></tr>)}</tbody></table>)}
        </Card>

        <Card>
          <div className="font-semibold text-gray-900 mb-2">Trips that need a person ({data.stuck.length})</div>
          {data.stuck.length === 0 ? <p className="text-sm text-gray-500">Nothing is stuck.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-1 pr-3">Problem</th><th className="pr-3">Trip</th><th className="pr-3">Host</th><th></th></tr></thead>
              <tbody>{data.stuck.map((s) => (
                <tr key={`${s.kind}${s.tripId}`} className="border-b last:border-0">
                  <td className="py-1 pr-3"><span className="font-medium">{KIND[s.kind] || s.kind}</span><br /><span className="text-xs text-gray-500">{s.detail}</span></td>
                  <td className="pr-3">{s.route}<br /><span className="text-xs text-gray-500">{when(s.departAt)}</span></td>
                  <td className="pr-3">{s.host || ''}<br /><span className="text-xs text-gray-500">{s.hostPhone || ''}</span></td>
                  <td className="text-right">{s.kind !== 'PAYOUT_OVERDUE' && <button onClick={() => forceClose(s.tripId)} className="text-xs text-red-600 hover:underline">Close trip</button>}</td>
                </tr>))}</tbody>
            </table>)}
        </Card>
      </>}
    </div>
  );
};

export default Finance;
