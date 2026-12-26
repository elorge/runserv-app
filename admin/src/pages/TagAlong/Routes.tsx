// Tag Along > Routes: approve or decline a host's standing offer (with a note), and tune price and fee for one route.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2, XCircle, Pause, Play, Ban, SlidersHorizontal } from 'lucide-react';
import { Button, Card, Spinner, Modal } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagRouteRow, RouteStatus, TagRouteList } from '@/services/api/tagAlong';

const TABS: { id: RouteStatus; label: string }[] = [
  { id: 'PENDING_REVIEW', label: 'Waiting for review' }, { id: 'ACTIVE', label: 'Live' }, { id: 'PAUSED', label: 'Paused' }, { id: 'REJECTED', label: 'Declined' }, { id: 'CLOSED', label: 'Closed' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayText = (m: number) => DAYS.filter((_, i) => m & (1 << i)).join(', ');
const money = (n: number | null | undefined, c: string) => (n === null || n === undefined ? '-' : `${c} ${Number(n).toLocaleString()}`);

type Acting = { route: TagRouteRow; kind: 'reject' | 'close' | 'pause' | 'tune' };

const Routes: React.FC = () => {
  const [tab, setTab] = useState<RouteStatus>('PENDING_REVIEW');
  const [data, setData] = useState<TagRouteList | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [acting, setActing] = useState<Acting | null>(null);
  const [note, setNote] = useState('');
  const [fee, setFee] = useState(''); const [cap, setCap] = useState(''); const [floor, setFloor] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelBooked, setCancelBooked] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { setData(await tagAdminAPI.routes({ status: tab })); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const close = () => { setActing(null); setNote(''); };
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); toast.success(r?.cancelledTrips ? `${ok} - ${r.cancelledTrips} booked trip(s) cancelled and refunded` : ok); close(); await load(); } catch (e: any) { toast.error(apiError(e)); } finally { setBusy(false); }
  };
  const openTune = (r: TagRouteRow) => { setFee(r.feePercentOverride === null ? '' : String(r.feePercentOverride)); setCap(r.priceCapOverride === null ? '' : String(r.priceCapOverride)); setFloor(r.priceFloorOverride === null ? '' : String(r.priceFloorOverride)); setActing({ route: r, kind: 'tune' }); };
  const asNum = (s: string) => (s.trim() === '' ? null : Number(s));

  const titles = { reject: 'Decline route', close: 'Close route', pause: 'Pause route', tune: 'Price and fee for this route' } as const;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along routes</h1>
        <p className="text-sm text-gray-500">A route is a host's regular trip. Approving it makes dated trips appear for riders. The note on a decline is shown to the host. Price and fee can be changed per route to follow demand; trips already booked keep the price paid.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-full text-sm border ${tab === t.id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
            {t.label}{data?.counts?.[t.id] ? ` (${data.counts[t.id]})` : ''}
          </button>
        ))}
      </div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading && !data ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {data?.routes.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">Nothing here.</p></Card>}
          {data?.routes.map((r) => {
            const outOfBand = r.seatPrice < r.band.min || r.seatPrice > r.band.max;
            return (
              <Card key={r.id}>
                <div className="flex flex-wrap gap-4 justify-between">
                  <div className="min-w-[260px]">
                    <p className="font-semibold text-gray-900">{r.origin.label} <span className="text-gray-400">to</span> {r.destination.label}</p>
                    <p className="text-sm text-gray-600">{dayText(r.daysOfWeek)} - out {r.outboundTime}{r.returnTime ? `, back ${r.returnTime}` : ', one way'}</p>
                    <p className="text-sm text-gray-600">{r.distanceKm ? `${r.distanceKm} km` : 'Distance unknown'} - {r.seats} seat(s) - starts {new Date(r.startsOn).toLocaleDateString()}</p>
                    {r.vehicle && <p className="text-sm text-gray-600">{r.vehicle.colour} {r.vehicle.make} {r.vehicle.model}, <span className="font-mono">{r.vehicle.plate}</span></p>}
                  </div>
                  <div className="min-w-[200px] text-sm">
                    <p className="text-gray-900">Seat price <span className="font-semibold">{money(r.seatPrice, r.currency)}</span>{r.returnSeatPrice && r.returnSeatPrice !== r.seatPrice ? ` / back ${money(r.returnSeatPrice, r.currency)}` : ''}</p>
                    <p className={outOfBand ? 'text-amber-600' : 'text-gray-500'}>Allowed {money(r.band.min, r.currency)} to {money(r.band.max, r.currency)}{outOfBand ? ' (now outside: settings changed)' : ''}</p>
                    <p className="text-gray-500">Service fee {r.feePercentOverride === null ? `${r.defaultFeePercent}% (default)` : `${r.feePercentOverride}% (this route)`}</p>
                    <p className="text-gray-500">Arrival traffic allowance {r.etaFactor === null ? 'country setting (not learned yet)' : `x${r.etaFactor} learned from ${r.etaSamples} trip(s)`}</p>
                  </div>
                  <div className="min-w-[200px] text-sm">
                    <p className="text-gray-900">{r.host.user.firstName} {r.host.user.lastName} <span className="text-xs text-gray-400">{r.host.user.publicId || ''}</span></p>
                    <p className="text-gray-600">{r.host.user.phone || 'No phone'}</p>
                    <p className="text-gray-500">{r.host.completedTrips} trips done{r.host.strikes ? `, ${r.host.strikes} strike(s)` : ''}</p>
                  </div>
                </div>
                {r.pickupPoints.length > 0 && <p className="text-sm text-gray-600 mt-3"><span className="font-medium">Pickup points:</span> {r.pickupPoints.map((p) => `${p.label}${p.offsetMinutes ? ` (+${p.offsetMinutes} min)` : ''}`).join('; ')}</p>}
                {r.reviewNote && <p className="text-sm text-gray-600 mt-2"><span className="font-medium">Note:</span> {r.reviewNote}</p>}
                <div className="flex flex-wrap gap-2 mt-4">
                  {r.status === 'PENDING_REVIEW' && <>
                    <Button size="sm" variant="success" disabled={busy || r.host.status !== 'APPROVED'} onClick={() => run(() => tagAdminAPI.approveRoute(r.id), 'Route approved')}><CheckCircle2 className="w-4 h-4 mr-1" />Approve</Button>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => setActing({ route: r, kind: 'reject' })}><XCircle className="w-4 h-4 mr-1" />Decline with a note</Button>
                  </>}
                  {r.status === 'ACTIVE' && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setCancelBooked(false); setActing({ route: r, kind: 'pause' }); }}><Pause className="w-4 h-4 mr-1" />Pause</Button>}
                  {r.status === 'PAUSED' && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => tagAdminAPI.routeAction(r.id, 'resume'), 'Route resumed')}><Play className="w-4 h-4 mr-1" />Resume</Button>}
                  {r.status !== 'CLOSED' && r.status !== 'REJECTED' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setActing({ route: r, kind: 'close' })}><Ban className="w-4 h-4 mr-1" />Close</Button>}
                  {r.status !== 'CLOSED' && <Button size="sm" variant="outline" disabled={busy} onClick={() => openTune(r)}><SlidersHorizontal className="w-4 h-4 mr-1" />Price and fee</Button>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal isOpen={!!acting} onClose={close} title={acting ? titles[acting.kind] : ''}
        footer={<>
          <Button variant="outline" onClick={close}>Cancel</Button>
          {acting?.kind === 'tune'
            ? <>{acting.route.etaFactor !== null && <Button variant="outline" loading={busy} onClick={() => run(() => tagAdminAPI.routeOverrides(acting.route.id, { feePercentOverride: asNum(fee), priceCapOverride: asNum(cap), priceFloorOverride: asNum(floor), resetEtaFactor: true }), 'Arrival timing reset')}>Reset learned timing</Button>}<Button loading={busy} onClick={() => run(() => tagAdminAPI.routeOverrides(acting.route.id, { feePercentOverride: asNum(fee), priceCapOverride: asNum(cap), priceFloorOverride: asNum(floor) }), 'Saved')}>Save</Button></>
            : <Button variant="danger" loading={busy} disabled={acting?.kind === 'reject' && note.trim().length < 5}
                onClick={() => acting && run(() => (acting.kind === 'reject' ? tagAdminAPI.rejectRoute(acting.route.id, note.trim()) : tagAdminAPI.routeAction(acting.route.id, acting.kind as 'pause' | 'close', note.trim() || undefined, acting.kind === 'pause' ? cancelBooked : undefined)),
                  acting.kind === 'reject' ? 'Route declined' : acting.kind === 'pause' ? 'Route paused' : 'Route closed')}>
                {acting?.kind === 'reject' ? 'Decline' : acting?.kind === 'pause' ? 'Pause' : 'Close'}
              </Button>}
        </>}>
        {acting?.kind === 'tune' ? (
          <div className="space-y-3 text-sm">
            <p className="text-gray-600">Leave a box empty to use the country setting. The seat price a host may ask is limited by the lowest and highest price here.</p>
            <label className="block">Service fee % (0 to 40)<input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" placeholder={`Default ${acting.route.defaultFeePercent}`} className="mt-1 w-full border border-gray-300 rounded-lg p-2" /></label>
            <label className="block">Highest seat price ({acting.route.currency})<input value={cap} onChange={(e) => setCap(e.target.value)} inputMode="decimal" placeholder={`Default ${acting.route.band.max}`} className="mt-1 w-full border border-gray-300 rounded-lg p-2" /></label>
            <label className="block">Lowest seat price ({acting.route.currency})<input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="decimal" placeholder={`Default ${acting.route.band.min}`} className="mt-1 w-full border border-gray-300 rounded-lg p-2" /></label>
            <p className="text-xs text-gray-500">A new fee applies to trips made from now on. Seats already booked keep their price and fee.</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-gray-600 mb-2">{acting?.kind === 'reject' ? 'The host reads this note, so say what to fix. At least 5 characters.' : 'Optional note, sent to the host.'}</p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={300} className="w-full border border-gray-300 rounded-lg p-2 text-sm" placeholder="For example: please add a pickup point nearer the estate gate." />
            {acting?.kind === 'pause' && <label className="flex items-start gap-2 text-sm mt-3"><input type="checkbox" className="mt-1" checked={cancelBooked} onChange={(e) => setCancelBooked(e.target.checked)} /><span>Also cancel trips that already have riders (they are refunded in full and the host gets no strike). Leave unticked to let booked trips run.</span></label>}
            {acting?.kind === 'close' && <p className="text-sm text-amber-700 mt-3">Closing also cancels trips that already have riders. They are refunded in full.</p>}
          </>
        )}
      </Modal>
    </div>
  );
};

export default Routes;
