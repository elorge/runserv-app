// Travel > Settlements: press Settle on finished events, then record the bank transfer to the partner.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, SettlementRow, SettlePreview } from '@/services/api/travel';

const money = (n: number, c: string) => `${c} ${Number(n).toLocaleString('en-US')}`;
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

const TravelSettlements: React.FC = () => {
  const [due, setDue] = useState<{ id: string; title: string; startAt: string; currency: string }[]>([]);
  const [rows, setRows] = useState<SettlementRow[]>([]);
  const [prev, setPrev] = useState<SettlePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { setLoading(true); setErr(''); try { const [a, b] = await Promise.all([travelAdminAPI.settleDue(), travelAdminAPI.settlements()]); setDue(a); setRows(b); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); }, [load]);

  const look = async (id: string) => { try { setPrev(await travelAdminAPI.settlePreview(id)); } catch (e: any) { window.alert(apiError(e)); } };
  const settle = async () => {
    if (!prev || !window.confirm(`Settle "${prev.event.title}"? Runserv revenue ${money(prev.revenueAmount, prev.currency)}, partner ${money(prev.partnerAmount, prev.currency)}. This cannot be undone.`)) return;
    setBusy(true);
    try { await travelAdminAPI.settle(prev.event.id); setPrev(null); await load(); } catch (e: any) { window.alert(apiError(e)); } finally { setBusy(false); }
  };
  const paid = async (r: SettlementRow) => {
    const ref = window.prompt(`Bank transfer reference for the ${money(r.partnerAmount, r.currency)} paid to ${r.partnerName || 'the partner'}:`);
    if (!ref) return;
    try { await travelAdminAPI.settlementPaid(r.id, ref); await load(); } catch (e: any) { window.alert(apiError(e)); }
  };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-gray-900">Travel settlements</h1><p className="text-sm text-gray-500">After an event ends, settle it: Runserv's share moves to revenue and the rest becomes what you owe the partner. Pay the partner by bank transfer, then record the reference here.</p></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        <Card>
          <h2 className="font-semibold mb-3">Finished events waiting to be settled ({due.length})</h2>
          {due.length === 0 ? <p className="text-sm text-gray-500">None.</p> : due.map((e) => (<div key={e.id} className="flex items-center justify-between border-t py-2 text-sm"><div><b>{e.title}</b> <span className="text-gray-500">{day(e.startAt)}</span></div><button onClick={() => look(e.id)} className="px-3 py-1.5 border rounded-lg">Review and settle</button></div>))}
        </Card>
        <Card>
          <h2 className="font-semibold mb-3">Settled events</h2>
          {rows.length === 0 ? <p className="text-sm text-gray-500">None yet.</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="py-2">Event</th><th>Partner</th><th>Runserv revenue</th><th>Owed to partner</th><th>Status</th><th /></tr></thead><tbody>
              {rows.map((r) => (<tr key={r.id} className="border-t"><td className="py-2">{r.event?.title}<div className="text-gray-500">{day(r.settledAt)}</div></td><td>{r.partnerName || 'None'}</td><td>{money(r.revenueAmount, r.currency)}</td><td>{money(r.partnerAmount, r.currency)}</td><td>{r.status === 'PAID' ? `Paid${r.transferRef ? ` (${r.transferRef})` : ''}` : 'To pay'}</td><td className="text-right">{r.status === 'PENDING' && <button onClick={() => paid(r)} className="px-3 py-1.5 bg-primary-600 text-white rounded-lg">Record payment</button>}</td></tr>))}
            </tbody></table>)}
        </Card>
      </>)}
      {prev && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"><div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3">
          <h3 className="font-semibold text-lg">{prev.event.title}</h3>
          <div className="text-sm space-y-1">
            <div className="flex justify-between"><span>Ticket income</span><b>{money(prev.ticketIncome, prev.currency)}</b></div>
            <div className="flex justify-between"><span>Cancellation charges kept</span><b>{money(prev.forfeitIncome, prev.currency)}</b></div>
            <div className="flex justify-between border-t pt-1"><span>In the event account</span><b>{money(prev.poolTotal, prev.currency)}</b></div>
            {prev.supplierCosts > 0 && <div className="flex justify-between"><span>Supplier costs paid by the partner (taken off before the margin)</span><span>- {money(prev.supplierCosts, prev.currency)}</span></div>}
            <div className="flex justify-between"><span>Runserv margin ({prev.marginPercent}%)</span><span>{money(prev.marginAmount, prev.currency)}</span></div>
            <div className="flex justify-between"><span>Runserv share of charges</span><span>{money(prev.forfeitShare, prev.currency)}</span></div>
            <div className="flex justify-between border-t pt-1"><span>Runserv revenue</span><b>{money(prev.revenueAmount, prev.currency)}</b></div>
            <div className="flex justify-between"><span>Owed to {prev.event.partnerName || 'no partner'}</span><b>{money(prev.partnerAmount, prev.currency)}</b></div>
          </div>
          {prev.blockers.length > 0 && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{prev.blockers.map((b, i) => <div key={i}>{b}</div>)}</div>}
          <div className="flex gap-2 justify-end"><button onClick={() => setPrev(null)} className="px-4 py-2 border rounded-lg">Close</button><button disabled={busy || prev.blockers.length > 0} onClick={settle} className="px-4 py-2 bg-primary-600 text-white rounded-lg disabled:opacity-50">Settle</button></div>
        </div></div>)}
    </div>
  );
};
export default TravelSettlements;
