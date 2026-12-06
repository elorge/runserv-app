import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { UserPlus } from 'lucide-react';
import { Button, Card, Modal } from '@/components/common';
import { fleetPortalAPI } from '@/services/api/fleetPortal';
import type { PortalDriverPreview } from '@/types/fleetPortal';
import { FleetPage, Loading, LoadError, StatusBadge, EmptyRow, Th, Field, fieldCls, selectCls, apiError, fmtDate, personName, useFleet, useLoad } from './shared';

const AssignModal: React.FC<{ open: boolean; onClose: () => void; onDone: () => void }> = ({ open, onClose, onDone }) => {
  // Preferred: the driver gives the owner a fleet code from the Driver app; the owner sees who it is before linking. Email is the fallback.
  const [mode, setMode] = useState<'code' | 'email'>('code');
  const [code, setCode] = useState(''); const [driver, setDriver] = useState<PortalDriverPreview | null>(null);
  const [email, setEmail] = useState(''); const [vehicleId, setVehicleId] = useState(''); const [busy, setBusy] = useState(false); const [finding, setFinding] = useState(false);
  const { data: vehicles } = useLoad(() => fleetPortalAPI.vehicles({ limit: 100 }), []);
  const free = (vehicles?.vehicles ?? []).filter((v) => v.status === 'ACTIVE' && !v.compliance.blockers.length && !v.assignments?.length);
  const codeReady = code.replace(/[^A-Za-z0-9]/g, '').length === 8;
  const find = async () => {
    setFinding(true);
    try { setDriver(await fleetPortalAPI.lookupDriver(code)); } catch (e) { setDriver(null); toast.error(apiError(e)); } finally { setFinding(false); }
  };
  const submit = async () => {
    setBusy(true);
    try {
      await fleetPortalAPI.assign(mode === 'code' ? { vehicleId, driverCode: code } : { vehicleId, driverEmail: email.trim() });
      toast.success('Driver assigned'); onDone();
    } catch (e) { toast.error(apiError(e)); } finally { setBusy(false); }
  };
  const canSubmit = !!vehicleId && (mode === 'code' ? !!driver : email.includes('@'));
  return (
    <Modal isOpen={open} onClose={onClose} title="Assign a driver or courier to a vehicle" size="md"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!canSubmit} onClick={submit}>Assign</Button></>}>
      <div className="space-y-3 text-sm">
        {mode === 'code' ? (
          <>
            <Field label="Fleet code" hint="The driver or courier opens their Runserv app, taps Join a fleet, and reads you the code. It works once and expires in 48 hours.">
              <div className="flex gap-2">
                <input className={fieldCls + ' font-mono uppercase tracking-widest'} value={code} maxLength={9} placeholder="ABCD-EF23" autoComplete="off"
                  onChange={(e) => { setCode(e.target.value.toUpperCase()); setDriver(null); }} />
                <Button variant="outline" loading={finding} disabled={!codeReady || !!driver} onClick={find}>Find driver</Button>
              </div>
            </Field>
            {driver && (
              <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 p-3" role="status">
                {driver.photoUrl
                  ? <img src={driver.photoUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
                  : <div className="h-12 w-12 rounded-full bg-gray-200 flex items-center justify-center font-semibold text-gray-600">{driver.firstName[0]}{driver.lastName[0]}</div>}
                <div>
                  <p className="font-semibold text-gray-900">{driver.firstName} {driver.lastName}</p>
                  <p className="text-xs text-gray-600">{driver.phoneEnding ? `Phone ending ${driver.phoneEnding}` : 'No phone on file'}{driver.driverVehicleType ? ` • registered for ${driver.driverVehicleType.toLowerCase()} ${driver.kind === 'COURIER' ? 'deliveries' : 'driving'}` : ''}</p>
                  <p className="text-xs text-green-700">Approved Runserv {driver.kind === 'COURIER' ? 'courier' : 'driver'}. Check this is the person you expect before assigning.</p>
                </div>
              </div>
            )}
          </>
        ) : (
          <Field label="Driver’s Runserv email" hint="The driver must already have a Runserv account that Runserv has approved as a driver."><input className={fieldCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        )}
        <Field label="Vehicle" hint="Only approved vehicles with valid mandatory documents and no current driver are listed.">
          <select className={fieldCls} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">Select a vehicle…</option>
            {free.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber} — {v.make} {v.model}</option>)}
          </select></Field>
        {vehicles && !free.length && <p className="text-xs text-amber-700">No vehicle is currently available to assign.</p>}
        <button type="button" className="text-xs text-indigo-600 hover:underline" onClick={() => { setMode(mode === 'code' ? 'email' : 'code'); setDriver(null); }}>
          {mode === 'code' ? 'No code? Link by the driver’s email instead' : 'Use the driver’s fleet code instead (safer: you see who it is first)'}
        </button>
      </div>
    </Modal>
  );
};

const FleetDrivers: React.FC = () => {
  const { can, active } = useFleet();
  const [status, setStatus] = useState('ACTIVE'); const [adding, setAdding] = useState(false); const [busy, setBusy] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => fleetPortalAPI.drivers({ status: status || undefined }), [status]);
  const end = async (id: string, name: string) => {
    if (!window.confirm(`End ${name}’s assignment? They will stop receiving jobs on this vehicle.`)) return;
    setBusy(id);
    try { await fleetPortalAPI.endAssignment(id); toast.success('Assignment ended'); reload(); } catch (e) { toast.error(apiError(e)); } finally { setBusy(null); }
  };
  return (
    <FleetPage title="Drivers" subtitle="Which driver is on which vehicle. One active driver per vehicle, one active vehicle per driver."
      actions={can.assignDrivers && <Button disabled={!active} title={active ? undefined : 'Available once Runserv approves your fleet account'} onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Assign driver</Button>}>
      <Card>
        <div className="mb-4"><select aria-label="Filter by status" className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ACTIVE">Current assignments</option><option value="ENDED">Ended</option><option value="">All</option></select></div>
        {loading && <Loading />}
        {error && <LoadError message={error} onRetry={reload} />}
        {data && (!data.length ? <EmptyRow text="No assignments." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-gray-100"><Th>Driver</Th>{can.seeDriverIdentity && <Th>Contact</Th>}<Th>Vehicle</Th><Th>Since</Th><Th>Status</Th><Th right>{can.assignDrivers ? 'Actions' : ''}</Th></tr></thead>
            <tbody className="divide-y divide-gray-50">
              {data.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 pr-4 font-medium">{personName(a.driver)}{a.driver.role === 'DELIVERY_PARTNER' && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Courier</span>}</td>
                  {can.seeDriverIdentity && <td className="py-3 pr-4 text-gray-600 text-xs">{a.driver.phone}<br />{a.driver.email}</td>}
                  <td className="py-3 pr-4"><span className="font-mono">{a.vehicle.registrationNumber}</span><p className="text-xs text-gray-400">{a.vehicle.make} {a.vehicle.model}</p></td>
                  <td className="py-3 pr-4 text-gray-600">{fmtDate(a.startsAt)}{a.endsAt ? ` – ${fmtDate(a.endsAt)}` : ''}</td>
                  <td className="py-3 pr-4"><StatusBadge status={a.status} /></td>
                  <td className="py-3 text-right">{can.assignDrivers && a.status === 'ACTIVE' && <Button size="sm" variant="outline" loading={busy === a.id} onClick={() => end(a.id, personName(a.driver))}>End assignment</Button>}</td>
                </tr>))}
            </tbody></table></div>))}
      </Card>
      {adding && <AssignModal open onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </FleetPage>
  );
};
export default FleetDrivers;
