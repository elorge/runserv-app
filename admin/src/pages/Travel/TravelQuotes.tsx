// Travel > Company seats: what companies have bought, and the team outing quote requests waiting for a reply.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, TravelQuoteAdminRow, TravelPurchaseAdminRow } from '@/services/api/travel';

const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

const TravelQuotes: React.FC = () => {
  const [quotes, setQuotes] = useState<TravelQuoteAdminRow[]>([]);
  const [buys, setBuys] = useState<TravelPurchaseAdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ response: '', quoteAmount: '' });

  const load = useCallback(async () => { setLoading(true); setErr(''); try { const [q, b] = await Promise.all([travelAdminAPI.quotes(), travelAdminAPI.sponsorships()]); setQuotes(q); setBuys(b); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); }, [load]);
  const send = async (id: string, close = false) => {
    try { await travelAdminAPI.respondQuote(id, { response: form.response, quoteAmount: form.quoteAmount === '' ? null : Number(form.quoteAmount), close }); setOpen(null); setForm({ response: '', quoteAmount: '' }); await load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-gray-900">Travel company seats</h1><p className="text-sm text-gray-500">Seats companies bought for their staff, and team outing quote requests.</p></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        <Card>
          <h2 className="font-semibold mb-3">Quote requests</h2>
          {quotes.length === 0 ? <p className="text-sm text-gray-500">None.</p> : quotes.map((x) => (
            <div key={x.id} data-focus={x.id} className="border-t py-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><div><b>{x.title}</b> · {x.people} people{x.preferredDate ? ` · ${day(x.preferredDate)}` : ''}<div className="text-gray-500">{x.company?.name} · {x.company?.email} · {x.company?.phone}</div></div><span className="text-gray-500">{x.status}</span></div>
              {x.notes && <div className="mt-1">{x.notes}</div>}
              {x.response && <div className="mt-1 bg-gray-50 rounded-lg p-2">{x.response}{x.quoteAmount != null && <b> · {Number(x.quoteAmount).toLocaleString('en-US')}</b>}</div>}
              {x.status !== 'CLOSED' && (open === x.id ? (
                <div className="mt-2 grid md:grid-cols-3 gap-2"><textarea className={`${inp} md:col-span-2`} rows={3} placeholder="Your reply to the company" value={form.response} onChange={(e) => setForm({ ...form, response: e.target.value })} />
                  <div className="space-y-2"><input className={inp} type="number" placeholder="Quote amount (optional)" value={form.quoteAmount} onChange={(e) => setForm({ ...form, quoteAmount: e.target.value })} /><div className="flex gap-2"><button onClick={() => send(x.id)} className="px-3 py-2 bg-primary-600 text-white rounded-lg">Send reply</button><button onClick={() => send(x.id, true)} className="px-3 py-2 border rounded-lg">Close</button></div></div></div>
              ) : <button onClick={() => { setOpen(x.id); setForm({ response: '', quoteAmount: '' }); }} className="mt-2 px-3 py-1.5 border rounded-lg">Reply</button>)}
            </div>))}
        </Card>
        <Card>
          <h2 className="font-semibold mb-3">Company purchases</h2>
          {buys.length === 0 ? <p className="text-sm text-gray-500">None yet.</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="py-2">Company</th><th>Event</th><th>Seats</th><th>Claimed</th><th>Unused</th><th>Handed back</th><th>Total</th><th>Bought</th></tr></thead><tbody>
              {buys.map((p) => (<tr key={p.id} className="border-t"><td className="py-2">{p.company}</td><td>{p.event}</td><td>{p.qty}</td><td>{p.claimed}</td><td>{p.open}</td><td>{p.returned}</td><td>{p.currency} {Number(p.total).toLocaleString('en-US')}</td><td>{day(p.createdAt)}</td></tr>))}
            </tbody></table>)}
        </Card>
      </>)}
    </div>
  );
};
export default TravelQuotes;
