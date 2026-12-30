// Tag Along > Hosts: review car owners who want to sell seats. Documents open only through the audited, short-lived link.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2, XCircle, ShieldOff, RotateCcw, FileText } from 'lucide-react';
import { Button, Card, Spinner, Modal } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagHostRow, HostStatus, TagHostList } from '@/services/api/tagAlong';
import { documentsAPI } from '@/services/api/documents';

const TABS: { id: HostStatus; label: string }[] = [
  { id: 'PENDING', label: 'Waiting for review' }, { id: 'APPROVED', label: 'Approved' }, { id: 'REJECTED', label: 'Rejected' }, { id: 'SUSPENDED', label: 'Suspended' },
];
const DOCS: { field: 'idDocUrl' | 'selfieUrl' | 'licenceDocUrl'; flag: 'hasId' | 'hasSelfie' | 'hasLicence'; label: string }[] = [
  { field: 'idDocUrl', flag: 'hasId', label: 'ID' }, { field: 'selfieUrl', flag: 'hasSelfie', label: 'Selfie' }, { field: 'licenceDocUrl', flag: 'hasLicence', label: 'Driver\'s licence' },
];
const fmt = (d?: string | null) => (d ? new Date(d).toLocaleDateString() : '-');
const expired = (d?: string | null) => !!d && new Date(d).getTime() < Date.now();

const HostApplications: React.FC = () => {
  const [tab, setTab] = useState<HostStatus>('PENDING');
  const [q, setQ] = useState('');
  const [data, setData] = useState<TagHostList | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [acting, setActing] = useState<{ host: TagHostRow; action: 'reject' | 'suspend' } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { setData(await tagAdminAPI.hosts({ status: tab, q: q.trim() || undefined })); }
    catch (e: any) { setErr(apiError(e)); }
    finally { setLoading(false); }
  }, [tab, q]);
  useEffect(() => { const t = setTimeout(load, q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);

  const openDoc = async (h: TagHostRow, field: 'idDocUrl' | 'selfieUrl' | 'licenceDocUrl') => {
    const win = window.open('', '_blank');   // opened first so the browser does not block it
    try {
      const r = await documentsAPI.access({ source: 'TAG_HOST', id: h.id, field, reason: 'Tag Along host review' });
      if (win) win.location.href = r.url; else toast.error('Allow pop-ups to view documents.');
    } catch (e: any) { win?.close(); toast.error(apiError(e)); }
  };

  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); setActing(null); setReason(''); await load(); }
    catch (e: any) { toast.error(apiError(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along hosts</h1>
        <p className="text-sm text-gray-500">Car owners who want to sell empty seats. Check the ID, selfie and licence match the person, the licence is valid, and the car matches its photos. Rejection reasons are shown to the applicant.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-full text-sm border ${tab === t.id ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
            {t.label}{data?.counts?.[t.id] ? ` (${data.counts[t.id]})` : ''}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone or Runserv ID"
          className="ml-auto w-72 px-3 py-1.5 text-sm border border-gray-300 rounded-lg" />
      </div>

      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading && !data ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {data?.hosts.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">Nothing here.</p></Card>}
          {data?.hosts.map((h) => (
            <Card key={h.id}><span data-focus={h.id} />
              <div className="flex flex-wrap gap-4 justify-between">
                <div className="min-w-[220px]">
                  <p className="font-semibold text-gray-900">{h.user.firstName} {h.user.lastName} <span className="text-xs text-gray-400 font-normal">{h.user.publicId || ''}</span></p>
                  <p className="text-sm text-gray-600">{h.user.email}</p>
                  <p className="text-sm text-gray-600">{h.user.phone || 'No phone'} - {h.user.countryCode}</p>
                  <p className="text-xs text-gray-500 mt-1">Applied {fmt(h.createdAt)}</p>
                </div>
                <div className="min-w-[220px] text-sm">
                  <p className="text-gray-900">Licence {h.licenceNumber || '-'}</p>
                  <p className={expired(h.licenceExpiry) ? 'text-red-600 font-medium' : 'text-gray-600'}>Expires {fmt(h.licenceExpiry)}{expired(h.licenceExpiry) ? ' (expired)' : ''}</p>
                  {h.vehicles.map((v) => (
                    <p key={v.id} className="text-gray-600 mt-1">{v.colour} {v.make} {v.model}{v.year ? ` ${v.year}` : ''}, plate <span className="font-mono text-gray-900">{v.plate}</span>, {v.seatsOffered} seats</p>
                  ))}
                  {h.strikes > 0 && <p className="text-amber-600 mt-1">{h.strikes} strike(s)</p>}
                </div>
                <div className="flex flex-col gap-1.5 text-sm">
                  {DOCS.map((d) => h[d.flag]
                    ? <button key={d.field} onClick={() => openDoc(h, d.field)} className="inline-flex items-center gap-1.5 text-primary-700 hover:underline"><FileText className="w-4 h-4" />{d.label}</button>
                    : <span key={d.field} className="text-gray-400">{d.label}: missing</span>)}
                </div>
              </div>
              {h.vehicles[0]?.photoUrls?.length > 0 && (
                <div className="flex gap-2 mt-3 overflow-x-auto">
                  {h.vehicles[0].photoUrls.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Car" className="h-24 w-36 object-cover rounded-lg border border-gray-200" /></a>)}
                </div>
              )}
              {h.rejectionReason && <p className="text-sm text-gray-600 mt-3"><span className="font-medium">Note:</span> {h.rejectionReason}</p>}
              <div className="flex flex-wrap gap-2 mt-4">
                {h.status === 'PENDING' && <>
                  <Button size="sm" variant="success" disabled={busy || expired(h.licenceExpiry)} onClick={() => run(() => tagAdminAPI.approve(h.id), 'Host approved')}><CheckCircle2 className="w-4 h-4 mr-1" />Approve</Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setActing({ host: h, action: 'reject' })}><XCircle className="w-4 h-4 mr-1" />Reject with a note</Button>
                </>}
                {h.status === 'APPROVED' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setActing({ host: h, action: 'suspend' })}><ShieldOff className="w-4 h-4 mr-1" />Suspend</Button>}
                {(h.status === 'SUSPENDED' || h.status === 'REJECTED') && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => tagAdminAPI.reinstate(h.id), 'Host restored')}><RotateCcw className="w-4 h-4 mr-1" />Approve / restore</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal isOpen={!!acting} onClose={() => { setActing(null); setReason(''); }} title={acting?.action === 'reject' ? 'Reject application' : 'Suspend host'}
        footer={<>
          <Button variant="outline" onClick={() => { setActing(null); setReason(''); }}>Cancel</Button>
          <Button variant="danger" loading={busy} disabled={reason.trim().length < 5}
            onClick={() => acting && run(() => (acting.action === 'reject' ? tagAdminAPI.reject(acting.host.id, reason.trim()) : tagAdminAPI.suspend(acting.host.id, reason.trim())), acting.action === 'reject' ? 'Application rejected' : 'Host suspended')}>
            {acting?.action === 'reject' ? 'Reject' : 'Suspend'}
          </Button>
        </>}>
        <p className="text-sm text-gray-600 mb-2">The applicant reads this note, so say what to fix. At least 5 characters.</p>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={300} className="w-full border border-gray-300 rounded-lg p-2 text-sm" placeholder="For example: your licence photo is blurry. Please upload a clear photo." />
      </Modal>
    </div>
  );
};

export default HostApplications;
