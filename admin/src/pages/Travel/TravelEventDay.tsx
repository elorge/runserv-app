// Travel > Event day: pickup points, shuttles and drivers, the pickup list (who boards where), and updates sent to everyone going.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, PickupPoint, ShuttleRow, ManifestGroup, UpdateRow, TravelEventRow } from '@/services/api/travel';

const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const when = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const TravelEventDay: React.FC = () => {
  const [events, setEvents] = useState<TravelEventRow[]>([]);
  const [eventId, setEventId] = useState('');
  const [points, setPoints] = useState<PickupPoint[]>([]);
  const [shuttles, setShuttles] = useState<ShuttleRow[]>([]);
  const [groups, setGroups] = useState<ManifestGroup[]>([]);
  const [updates, setUpdates] = useState<UpdateRow[]>([]);
  const [msg, setMsg] = useState(''); const [kind, setKind] = useState('INFO');
  const [sh, setSh] = useState({ label: '', pickupId: '', fleetName: '', driverName: '', driverPhone: '', plate: '', seats: '' });
  const [loading, setLoading] = useState(true); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => { (async () => { try { const l = await travelAdminAPI.events({}); const live = l.filter((e: TravelEventRow) => ['PUBLISHED', 'CLOSED', 'COMPLETED'].includes(e.status)); setEvents(live); if (live[0]) setEventId(live[0].id); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } })(); }, []);
  const load = useCallback(async () => {
    if (!eventId) return; setErr('');
    try { const ev = events.find((e) => e.id === eventId); setPoints(((ev as any)?.pickupPoints as PickupPoint[]) || []); const [s, m, u] = await Promise.all([travelAdminAPI.shuttles(eventId), travelAdminAPI.manifest(eventId), travelAdminAPI.updates(eventId)]); setShuttles(s); setGroups(m.groups); setUpdates(u); } catch (e: any) { setErr(apiError(e)); }
  }, [eventId, events]);
  useEffect(() => { load(); }, [load]);

  const savePoints = async () => { setBusy(true); try { await travelAdminAPI.setPickups(eventId, points.filter((p) => p.name.trim())); const l = await travelAdminAPI.events({}); setEvents(l.filter((e: TravelEventRow) => ['PUBLISHED', 'CLOSED', 'COMPLETED'].includes(e.status))); window.alert('Saved.'); } catch (e: any) { window.alert(apiError(e)); } finally { setBusy(false); } };
  const addShuttle = async () => { try { await travelAdminAPI.addShuttle(eventId, { ...sh, seats: sh.seats ? Number(sh.seats) : null, pickupId: sh.pickupId || null }); setSh({ label: '', pickupId: '', fleetName: '', driverName: '', driverPhone: '', plate: '', seats: '' }); await load(); } catch (e: any) { window.alert(apiError(e)); } };
  const board = async (id: string, on: boolean) => { try { await travelAdminAPI.board(id, on); await load(); } catch (e: any) { window.alert(apiError(e)); } };
  const send = async () => { if (!window.confirm('Send this message to everyone who is going?')) return; setBusy(true); try { const u = await travelAdminAPI.postUpdate(eventId, msg, kind); setMsg(''); window.alert(`Sent to ${u.notified} people.`); await load(); } catch (e: any) { window.alert(apiError(e)); } finally { setBusy(false); } };
  const csv = async () => { try { const b = await travelAdminAPI.manifestCsv(eventId); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'pickup-list.csv'; a.click(); URL.revokeObjectURL(a.href); } catch (e: any) { window.alert(apiError(e)); } };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-gray-900">Travel event day</h1><p className="text-sm text-gray-500">Pickup points, shuttles and drivers, who boards where, and messages to everyone going.</p></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        <select className={inp} value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id}>{e.title} · {when(e.startAt)} · {e.status}</option>)}</select>
        {eventId && (<>
          <Card>
            <h2 className="font-semibold mb-3">Pickup points</h2>
            {points.map((p, i) => (<div key={i} className="grid grid-cols-12 gap-2 mb-2">
              <input className={`${inp} col-span-4`} placeholder="Name" value={p.name} onChange={(e) => setPoints(points.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className={`${inp} col-span-5`} placeholder="Address" value={p.address || ''} onChange={(e) => setPoints(points.map((x, j) => (j === i ? { ...x, address: e.target.value } : x)))} />
              <input className={`${inp} col-span-2`} placeholder="06:30" value={p.time || ''} onChange={(e) => setPoints(points.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} />
              <button className="col-span-1 border rounded-lg" onClick={() => setPoints(points.filter((_, j) => j !== i))}>×</button></div>))}
            <div className="flex gap-2"><button className="px-3 py-1.5 border rounded-lg text-sm" onClick={() => setPoints([...points, { name: '', address: '', time: '' }])}>Add pickup point</button><button disabled={busy} className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm" onClick={savePoints}>Save pickup points</button></div>
            <p className="text-xs text-gray-500 mt-2">To charge for the shuttle, add an extra marked "shuttle" in the event form. People who pick it must choose a pickup point.</p>
          </Card>
          <Card>
            <h2 className="font-semibold mb-3">Shuttles and drivers</h2>
            {shuttles.map((s) => (<div key={s.id} className="flex justify-between border-t py-2 text-sm"><div><b>{s.label}</b> {s.plate && `· ${s.plate}`} {s.seats ? `· ${s.seats} seats` : ''}<div className="text-gray-500">{[s.fleetName, s.driverName, s.driverPhone].filter(Boolean).join(' · ')} {s.pickupId && `· for ${points.find((p) => p.id === s.pickupId)?.name || 'a pickup point'}`}</div></div><button className="text-red-600" onClick={async () => { await travelAdminAPI.removeShuttle(s.id); await load(); }}>Remove</button></div>))}
            <div className="grid md:grid-cols-4 gap-2 mt-3">
              <input className={inp} placeholder="Name, e.g. Bus 1" value={sh.label} onChange={(e) => setSh({ ...sh, label: e.target.value })} />
              <select className={inp} value={sh.pickupId} onChange={(e) => setSh({ ...sh, pickupId: e.target.value })}><option value="">All pickup points</option>{points.filter((p) => p.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input className={inp} placeholder="Fleet partner" value={sh.fleetName} onChange={(e) => setSh({ ...sh, fleetName: e.target.value })} />
              <input className={inp} placeholder="Driver name" value={sh.driverName} onChange={(e) => setSh({ ...sh, driverName: e.target.value })} />
              <input className={inp} placeholder="Driver phone" value={sh.driverPhone} onChange={(e) => setSh({ ...sh, driverPhone: e.target.value })} />
              <input className={inp} placeholder="Plate number" value={sh.plate} onChange={(e) => setSh({ ...sh, plate: e.target.value })} />
              <input className={inp} placeholder="Seats" type="number" value={sh.seats} onChange={(e) => setSh({ ...sh, seats: e.target.value })} />
              <button className="px-3 py-2 bg-primary-600 text-white rounded-lg text-sm" onClick={addShuttle}>Add shuttle</button>
            </div>
          </Card>
          <Card>
            <div className="flex justify-between items-center mb-3"><h2 className="font-semibold">Pickup list</h2><button className="px-3 py-1.5 border rounded-lg text-sm" onClick={csv}>Download CSV</button></div>
            {groups.map((g, i) => (<div key={i} className="mb-4"><div className="font-medium">{g.pickup.name} {g.pickup.time && `· ${g.pickup.time}`} <span className="text-gray-500 font-normal">· {g.seats} seat(s), {g.boarded} on board</span></div>
              {g.people.length === 0 ? <div className="text-sm text-gray-400">Nobody</div> : g.people.map((p) => (<div key={p.bookingId} className="flex items-center justify-between border-t py-1.5 text-sm"><div>{p.name} · {p.phone || 'no phone'} · {p.seats} seat(s){!p.fullyPaid && <span className="text-amber-700"> · balance owing</span>}{p.pickupText && <span className="text-gray-500"> · {p.pickupText}</span>}</div><button className={`px-3 py-1 rounded-lg border ${p.boarded ? 'bg-green-50 border-green-300' : ''}`} onClick={() => board(p.bookingId, !p.boarded)}>{p.boarded ? 'On board' : 'Mark boarded'}</button></div>))}</div>))}
          </Card>
          <Card>
            <h2 className="font-semibold mb-3">Send an update to everyone going</h2>
            <div className="grid md:grid-cols-4 gap-2"><textarea className={`${inp} md:col-span-3`} rows={2} maxLength={280} placeholder="For example: The bus leaves Ikeja in 10 minutes" value={msg} onChange={(e) => setMsg(e.target.value)} />
              <div className="space-y-2"><select className={inp} value={kind} onChange={(e) => setKind(e.target.value)}><option value="INFO">Information</option><option value="DELAY">Delay</option><option value="URGENT">Important</option></select><button disabled={busy || msg.trim().length < 3} className="w-full px-3 py-2 bg-primary-600 text-white rounded-lg text-sm disabled:opacity-50" onClick={send}>Send</button></div></div>
            {updates.map((u) => (<div key={u.id} className="border-t mt-3 pt-2 text-sm"><span className="text-gray-500">{when(u.createdAt)} · sent to {u.notified}</span><div>{u.message}</div></div>))}
          </Card>
        </>)}
      </>)}
    </div>
  );
};
export default TravelEventDay;
