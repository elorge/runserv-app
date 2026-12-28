// Company portal > Travel seats: buy seats for staff from the company wallet, share the codes, hand back unused seats, ask for a team outing quote.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Card, Button, Spinner, Modal, Input } from '@/components/common';
import { companyTravelAPI, errMsg, TravelPurchase, TravelEventLite, TravelQuote } from '@/services/api/company';
import { formatMoney } from '@/utils/money';
import { useAuthStore } from '@/store/authStore';
import { PageHeader, Empty, CopyChip } from './ui';

const newKey = () => `buy-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const sel = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';

const TravelSeatsPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const canBuy = !!(user?.company?.permissions as any)?.buyTravel;
  const [events, setEvents] = useState<TravelEventLite[]>([]);
  const [buys, setBuys] = useState<TravelPurchase[]>([]);
  const [quotes, setQuotes] = useState<TravelQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [eventId, setEventId] = useState('');
  const [qty, setQty] = useState('5');
  const [labels, setLabels] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<TravelPurchase | null>(null);
  const [q, setQ] = useState({ title: '', people: '', preferredDate: '', notes: '' });
  const [askOpen, setAskOpen] = useState(false);
  const keyRef = useRef(newKey());

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const [e, p, qs] = await Promise.all([companyTravelAPI.events(), companyTravelAPI.purchases(), companyTravelAPI.quotes()]); setEvents(e); setBuys(p); setQuotes(qs); if (!eventId && e[0]) setEventId(e[0].id); }
    catch (x: any) { setErr(errMsg(x)); } finally { setLoading(false); }
  }, [eventId]);
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ev = events.find((x) => x.id === eventId);
  const total = ev ? ev.price * (Number(qty) || 0) : 0;
  const buy = async () => {
    if (!ev) return;
    if (!window.confirm(`Buy ${qty} seat(s) for ${ev.title}? ${formatMoney(total, ev.currency)} will be taken from your company wallet now.`)) return;
    setBusy(true);
    try {
      const names = labels.split('\n').map((x) => x.trim()).filter(Boolean);
      const p = await companyTravelAPI.buy(ev.id, Number(qty), keyRef.current, names);
      keyRef.current = newKey(); setLabels(''); toast.success('Seats bought. Share the codes with your staff.'); await load(); setOpen(p);
    } catch (x: any) { toast.error(errMsg(x)); } finally { setBusy(false); }
  };
  const giveBack = async (p: TravelPurchase) => {
    if (!window.confirm(`Hand back the ${p.open} unused seat(s)? ${formatMoney(p.open * p.unitPrice, p.currency)} goes back to your company wallet.`)) return;
    try { const r = await companyTravelAPI.giveBack(p.id); toast.success(`${r.returned} seat(s) handed back. ${formatMoney(r.refunded, p.currency)} refunded.`); await load(); setOpen(null); } catch (x: any) { toast.error(errMsg(x)); }
  };
  const receipt = async (p: TravelPurchase) => {
    try { const html = await companyTravelAPI.receipt(p.id); const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); w.focus(); } } catch (x: any) { toast.error(errMsg(x)); }
  };
  const ask = async () => {
    try { await companyTravelAPI.askQuote({ title: q.title, people: Number(q.people), preferredDate: q.preferredDate || undefined, notes: q.notes || undefined }); toast.success('Sent. We will reply here.'); setAskOpen(false); setQ({ title: '', people: '', preferredDate: '', notes: '' }); await load(); } catch (x: any) { toast.error(errMsg(x)); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Travel seats" subtitle="Buy trip and event seats for your staff from your company wallet. Each seat gets a code; staff type it in the Runserv app under Travel." />
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        {canBuy && (
          <Card>
            <h2 className="font-semibold mb-3">Buy seats</h2>
            {events.length === 0 ? <Empty>No trips or events are open right now.</Empty> : (
              <div className="grid md:grid-cols-3 gap-3">
                <label className="text-sm md:col-span-2"><span className="text-gray-600">Event</span>
                  <select className={sel} value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id} disabled={e.soldOut}>{e.title} · {day(e.startAt)} · {formatMoney(e.price, e.currency)} each · {e.soldOut ? 'sold out' : `${e.seatsLeft} left`}</option>)}</select></label>
                <label className="text-sm"><span className="text-gray-600">Seats</span><input className={sel} type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} /></label>
                <label className="text-sm md:col-span-3"><span className="text-gray-600">Names for the codes (optional, one per line)</span><textarea className={sel} rows={3} value={labels} onChange={(e) => setLabels(e.target.value)} /></label>
                <div className="md:col-span-3 flex items-center gap-3"><Button onClick={buy} disabled={busy || !ev || !(Number(qty) >= 1)}>{busy ? 'Buying…' : 'Buy from company wallet'}</Button>{ev && <span className="text-sm text-gray-600">Total {formatMoney(total, ev.currency)}</span>}</div>
              </div>)}
          </Card>)}
        <Card>
          <h2 className="font-semibold mb-3">Your purchases</h2>
          {buys.length === 0 ? <Empty>No purchases yet.</Empty> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="py-2">Event</th><th>Bought</th><th>Seats</th><th>Claimed</th><th>Unused</th><th>Total</th><th /></tr></thead><tbody>
              {buys.map((p) => (<tr key={p.id} className="border-t"><td className="py-2"><b>{p.event?.title}</b><div className="text-gray-500">{day(p.event?.startAt)} · {p.ref}</div></td><td>{day(p.createdAt)}</td><td>{p.qty}</td><td>{p.claimed}</td><td>{p.open}</td><td>{formatMoney(p.total, p.currency)}</td>
                <td className="text-right space-x-2"><button className="px-3 py-1 border rounded-lg" onClick={() => setOpen(p)}>Codes</button><button className="px-3 py-1 border rounded-lg" onClick={() => receipt(p)}>Receipt</button></td></tr>))}
            </tbody></table>)}
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-3"><h2 className="font-semibold">Team outing quotes</h2>{canBuy && <Button onClick={() => setAskOpen(true)}>Ask for a quote</Button>}</div>
          <p className="text-sm text-gray-500 mb-3">Planning a private outing for your team? Tell us what you have in mind and we will send a price.</p>
          {quotes.length === 0 ? <Empty>No requests yet.</Empty> : quotes.map((x) => (<div key={x.id} className="border-t py-3 text-sm"><div className="flex justify-between"><b>{x.title}</b><span className="text-gray-500">{x.status === 'OPEN' ? 'Waiting for a reply' : x.status === 'QUOTED' ? 'Replied' : 'Closed'}</span></div><div className="text-gray-500">{x.people} people{x.preferredDate ? ` · ${day(x.preferredDate)}` : ''}</div>{x.response && <div className="mt-1 bg-gray-50 rounded-lg p-2">{x.response}{x.quoteAmount != null && <div className="font-semibold mt-1">Quote: {formatMoney(x.quoteAmount, 'NGN')}</div>}</div>}</div>))}
        </Card>
      </>)}
      {open && (
        <Modal isOpen onClose={() => setOpen(null)} title={`${open.event?.title} · ${open.ref}`}>
          <div className="space-y-2 text-sm">
            {open.codes.map((c) => (<div key={c.id} className="flex items-center justify-between border-b py-1.5"><div><span className="font-mono">{c.code}</span>{c.label && <span className="text-gray-500"> · {c.label}</span>}</div>
              <div>{c.status === 'AVAILABLE' ? <CopyChip text={c.code} /> : c.status === 'CLAIMED' ? <span className="text-green-700">Used by {c.claimedByName || 'staff'}</span> : <span className="text-gray-400">Handed back</span>}</div></div>))}
            {canBuy && open.open > 0 && <Button onClick={() => giveBack(open)}>Hand back {open.open} unused seat(s)</Button>}
          </div>
        </Modal>)}
      {askOpen && (
        <Modal isOpen onClose={() => setAskOpen(false)} title="Ask for a team outing quote">
          <div className="space-y-3">
            <Input label="What do you have in mind?" value={q.title} onChange={(e: any) => setQ({ ...q, title: e.target.value })} />
            <Input label="How many people?" type="number" value={q.people} onChange={(e: any) => setQ({ ...q, people: e.target.value })} />
            <Input label="Preferred date (optional)" type="date" value={q.preferredDate} onChange={(e: any) => setQ({ ...q, preferredDate: e.target.value })} />
            <label className="block text-sm"><span className="text-gray-600">Anything else</span><textarea className={sel} rows={3} value={q.notes} onChange={(e) => setQ({ ...q, notes: e.target.value })} /></label>
            <Button onClick={ask}>Send request</Button>
          </div>
        </Modal>)}
    </div>
  );
};
export default TravelSeatsPage;
