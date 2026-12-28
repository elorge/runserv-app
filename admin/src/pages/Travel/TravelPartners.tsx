// Travel > Partners: licensed operators (for example Movejeje) and the people who sign in to approve for them.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, TravelPartnerRow } from '@/services/api/travel';

const blank = { name: '', legalName: '', rcNumber: '', licenceType: '', licenceNumber: '', licenceExpiresAt: '', contactEmail: '', phone: '', notes: '', marginPercent: '', forfeitRunservSharePercent: '' };
const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';

const TravelPartners: React.FC = () => {
  const [rows, setRows] = useState<TravelPartnerRow[]>([]);
  const [sel, setSel] = useState<TravelPartnerRow | null>(null);
  const [form, setForm] = useState<Record<string, string>>(blank);
  const [editing, setEditing] = useState<string | null>(null);   // partner id, 'new' or null
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [member, setMember] = useState({ contact: '', role: 'APPROVER' });

  const load = useCallback(async () => { setLoading(true); setErr(''); try { setRows(await travelAdminAPI.partners()); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); }, [load]);
  const openPartner = async (id: string) => { try { setSel(await travelAdminAPI.partner(id)); } catch (e: any) { window.alert(apiError(e)); } };

  const startEdit = (p: TravelPartnerRow | null) => {
    setEditing(p ? p.id : 'new');
    setForm(p ? { name: p.name || '', legalName: p.legalName || '', rcNumber: p.rcNumber || '', licenceType: p.licenceType || '', licenceNumber: p.licenceNumber || '', licenceExpiresAt: (p.licenceExpiresAt || '').slice(0, 10), contactEmail: p.contactEmail || '', phone: p.phone || '', notes: p.notes || '', marginPercent: p.marginPercent == null ? '' : String(p.marginPercent), forfeitRunservSharePercent: p.forfeitRunservSharePercent == null ? '' : String(p.forfeitRunservSharePercent) } : blank);
  };
  const save = async () => {
    try {
      if (form.marginPercent === '' || isNaN(Number(form.marginPercent))) { setErr('Enter the Runserv commission percent for this partner (0 to 100).'); return; }
      const body: Record<string, unknown> = { ...form, licenceExpiresAt: form.licenceExpiresAt || null, marginPercent: Number(form.marginPercent), forfeitRunservSharePercent: form.forfeitRunservSharePercent === '' ? undefined : Number(form.forfeitRunservSharePercent) };
      if (editing === 'new') await travelAdminAPI.createPartner(body); else await travelAdminAPI.updatePartner(editing as string, body);
      setEditing(null); await load(); if (sel) openPartner(sel.id);
    } catch (e: any) { window.alert(apiError(e)); }
  };
  const toggle = async (p: TravelPartnerRow) => {
    const to = p.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    if (to === 'SUSPENDED' && !window.confirm(`Suspend ${p.name}? Their people cannot sign in to approve, and no new events can use them.`)) return;
    try { await travelAdminAPI.updatePartner(p.id, { status: to }); await load(); if (sel?.id === p.id) openPartner(p.id); } catch (e: any) { window.alert(apiError(e)); }
  };
  const addMember = async () => {
    if (!sel || !member.contact.trim()) return;
    const c = member.contact.trim();
    try { await travelAdminAPI.addPartnerUser(sel.id, { ...(c.includes('@') ? { email: c } : { phone: c }), role: member.role }); setMember({ contact: '', role: 'APPROVER' }); openPartner(sel.id); load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const removeMember = async (userId: string) => { if (!sel || !window.confirm('Remove this person?')) return; try { await travelAdminAPI.removePartnerUser(sel.id, userId); openPartner(sel.id); load(); } catch (e: any) { window.alert(apiError(e)); } };
  const f = (k: string, label: string, type = 'text') => <label className="block text-sm"><span className="text-gray-600">{label}</span><input type={type} className={inp} value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">Travel partners</h1><p className="text-sm text-gray-500">Licensed operators who approve international trips. Add the people who will sign in with their Runserv account (they must sign up in the Runserv app first).</p></div>
        <button onClick={() => startEdit(null)} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm">Add partner</button>
      </div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {editing && (
        <Card>
          <h2 className="font-semibold mb-3">{editing === 'new' ? 'New partner' : 'Edit partner'}</h2>
          <div className="grid md:grid-cols-3 gap-3">{f('marginPercent', 'Runserv commission on their ticket income (%) - required', 'number')}{f('forfeitRunservSharePercent', 'Runserv share of cancellation charges (%)', 'number')}{f('name', 'Name shown to customers')}{f('legalName', 'Registered name')}{f('rcNumber', 'RC number')}{f('licenceType', 'Licence type')}{f('licenceNumber', 'Licence number')}{f('licenceExpiresAt', 'Licence expires', 'date')}{f('contactEmail', 'Contact email', 'email')}{f('phone', 'Phone')}{f('notes', 'Internal notes')}</div>
          <div className="mt-3 flex gap-2"><button onClick={save} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm">Save</button><button onClick={() => setEditing(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button></div>
        </Card>)}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {rows.map((p) => (
            <Card key={p.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="font-semibold text-gray-900">{p.name} <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${p.status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{p.status === 'ACTIVE' ? 'Active' : 'Suspended'}</span></div>
                  <div className="text-sm text-gray-500">{p.licenceType || 'Licence not recorded'}{p.licenceNumber ? ` · ${p.licenceNumber}` : ''}{p.licenceExpiresAt ? ` · expires ${p.licenceExpiresAt.slice(0, 10)}` : ''} · {p._count?.users ?? 0} people · {p._count?.events ?? 0} events</div></div>
                <div className="flex gap-2"><button onClick={() => openPartner(p.id)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">People</button><button onClick={() => startEdit(p)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Edit</button><button onClick={() => toggle(p)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">{p.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}</button></div>
              </div>
              {sel?.id === p.id && (
                <div className="mt-3 border-t pt-3 space-y-2">
                  {(sel.users || []).map((u) => <div key={u.userId} className="flex items-center justify-between text-sm"><span>{u.user.firstName} {u.user.lastName} · {u.user.email}{u.user.phone ? ` · ${u.user.phone}` : ''} · <b>{u.role === 'OWNER' ? 'Owner' : u.role === 'APPROVER' ? 'Approver' : 'View only'}</b></span><button onClick={() => removeMember(u.userId)} className="text-red-600 text-sm">Remove</button></div>)}
                  {(sel.users || []).length === 0 && <p className="text-sm text-gray-500">No one can sign in for this partner yet.</p>}
                  <div className="flex flex-wrap gap-2 pt-2"><input className={`${inp} max-w-xs`} placeholder="Email or phone they signed up with" value={member.contact} onChange={(e) => setMember({ ...member, contact: e.target.value })} />
                    <select className={`${inp} max-w-[160px]`} value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value })}><option value="APPROVER">Approver</option><option value="OWNER">Owner</option><option value="VIEWER">View only</option></select>
                    <button onClick={addMember} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm">Add person</button></div>
                </div>)}
            </Card>))}
          {rows.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">No partners yet. Add Movejeje to start.</p></Card>}
        </div>)}
    </div>
  );
};
export default TravelPartners;
