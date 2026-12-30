// Tag Along > Reports: SOS alerts first (they are always on top while open), then problem reports from riders and hosts.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagReportRow } from '@/services/api/tagAlong';

const when = (d: string) => new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const KIND: Record<string, string> = { SOS: 'SOS', UNSAFE_DRIVING: 'Unsafe driving', BEHAVIOUR: 'Behaviour', VEHICLE_MISMATCH: 'Car did not match', PAYMENT: 'Payment problem', HOST_DID_NOT_COME: 'Driver did not come', OTHER: 'Other' };
const mapLink = (p: { lat: number; lng: number }) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=16/${p.lat}/${p.lng}`;

const Reports: React.FC = () => {
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED'>('OPEN');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<TagReportRow[]>([]);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const r = await tagAdminAPI.reports({ status, page }); setRows(r.reports); setMeta({ total: r.total, pages: r.pages }); }
    catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, [status, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [status]);

  const resolve = async (r: TagReportRow) => {
    const resolution = window.prompt(`What was done about this ${KIND[r.kind] || r.kind} report?`);
    if (!resolution) return;
    const suspendHost = !!r.trip && window.confirm('Also suspend the host of this trip? OK = suspend, Cancel = leave the host active.');
    try { await tagAdminAPI.resolveReport(r.id, { resolution, suspendHost }); load(); } catch (e: any) { window.alert(apiError(e)); }
  };

  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;
  const person = (p: TagReportRow['reporter']) => (p ? <>{p.name} <span className="text-xs text-gray-400">{p.publicId || ''}</span>{p.phone && <><br /><span className="text-xs text-gray-500">{p.phone}</span></>}</> : <span className="text-gray-400">none</span>);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along reports</h1>
        <p className="text-sm text-gray-500">Open SOS alerts are always at the top. For an SOS, call the person first, then close it with a note.</p>
      </div>
      <div className="flex gap-2"><button className={pill(status === 'OPEN')} onClick={() => setStatus('OPEN')}>Open</button><button className={pill(status === 'RESOLVED')} onClick={() => setStatus('RESOLVED')}>Closed</button></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id}><span data-focus={r.id} />
              <div className={r.kind === 'SOS' && r.status === 'OPEN' ? 'border-l-4 border-red-600 pl-3' : ''}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-gray-900">{r.kind === 'SOS' ? 'SOS alert' : (KIND[r.kind] || r.kind)} <span className="text-xs font-normal text-gray-500">{when(r.createdAt)}</span></div>
                  {r.status === 'OPEN' && <button onClick={() => resolve(r)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Close with a note</button>}
                </div>
                <div className="grid sm:grid-cols-2 gap-3 mt-2 text-sm">
                  <div><div className="text-xs text-gray-500">From</div>{person(r.reporter)}</div>
                  <div><div className="text-xs text-gray-500">About</div>{person(r.against)}</div>
                </div>
                {r.trip && <p className="text-sm text-gray-600 mt-2">Trip {r.trip.from} to {r.trip.to}, {when(r.trip.departAt)} ({r.trip.status.replace('_', ' ').toLowerCase()}), host {r.trip.host || 'unknown'}</p>}
                {r.details && <p className="text-sm text-gray-800 mt-2">{r.details}</p>}
                {r.sos && (
                  <p className="text-sm mt-2">
                    {r.sos.role === 'HOST' ? 'Pressed by the host' : 'Pressed by the rider'}.{' '}
                    {r.sos.phoneLocation && <a className="text-primary-700 underline" href={mapLink(r.sos.phoneLocation)} target="_blank" rel="noreferrer">Phone location</a>}{' '}
                    {r.sos.carLocation && <a className="text-primary-700 underline" href={mapLink(r.sos.carLocation)} target="_blank" rel="noreferrer">Car last seen</a>}
                  </p>
                )}
                {r.status === 'RESOLVED' && <p className="text-sm text-green-700 mt-2">Closed {r.resolvedAt ? when(r.resolvedAt) : ''}: {r.resolution}</p>}
              </div>
            </Card>
          ))}
          {rows.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">Nothing here.</p></Card>}
          {meta.pages > 1 && <div className="flex items-center justify-between pt-1 text-sm text-gray-600">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1 border rounded disabled:opacity-40">Previous</button>
            <span>Page {page} of {meta.pages} ({meta.total})</span>
            <button disabled={page >= meta.pages} onClick={() => setPage(page + 1)} className="px-3 py-1 border rounded disabled:opacity-40">Next</button>
          </div>}
        </div>
      )}
    </div>
  );
};

export default Reports;
