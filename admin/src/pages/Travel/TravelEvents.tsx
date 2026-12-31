// Travel > Events: staff create trips and events, send them for partner approval when needed, publish, close and finish them.
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import TripDemand from '@/components/TripDemand';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, TravelEventRow, TravelPartnerRow, TRAVEL_CATEGORIES } from '@/services/api/travel';

const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const FILTERS = ['', 'DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED'];
const LABEL: Record<string, string> = { '': 'All', DRAFT: 'Draft', PENDING_APPROVAL: 'Waiting for approval', PUBLISHED: 'Live', CLOSED: 'Sales closed', COMPLETED: 'Finished', CANCELLED: 'Cancelled' };
const toLocal = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const iso = (v: string) => (v ? new Date(v).toISOString() : null);
const lines = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);
const when = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

type Form = Record<string, any>;
const blank = (): Form => ({ title: '', category: 'WEEKEND_TRIP', summary: '', description: '', coverUrl: '', city: '', venueName: '', venueAddress: '', startAt: '', endAt: '', capacity: '20', minParticipants: '0', decisionAt: '', price: '', isInternational: false, destinationCountry: '', travelDocs: '', partnerId: '', includes: '', excludes: '', extras: '', supplierCosts: '', organiserLabel: '', featured: false, depositPercent: '', finalDueDaysBefore: '', graceHours: '', cancellationText: '', internalNotes: '' });
const fromRow = (e: TravelEventRow): Form => ({ title: e.title, category: e.category, summary: e.summary || '', description: e.description || '', coverUrl: e.coverUrl || '', city: e.city || '', venueName: e.venueName || '', venueAddress: e.venueAddress || '', startAt: toLocal(e.startAt), endAt: toLocal(e.endAt), capacity: String(e.capacity), minParticipants: String(e.minParticipants), decisionAt: toLocal(e.decisionAt), price: String(e.price), isInternational: e.isInternational, destinationCountry: e.destinationCountry || '', travelDocs: (e.travelDocsRequired || []).join(', '), partnerId: e.partnerId || '', includes: (e.includes || []).join('\n'), excludes: (e.excludes || []).join('\n'), extras: ((e as any).extras || []).map((x: any) => `${x.name} | ${x.price}${x.transport ? ' | shuttle' : ''}`).join('\n'), supplierCosts: ((e as any).supplierCosts || []).map((x: any) => `${x.label} | ${x.amount}`).join('\n'), organiserLabel: e.organiserLabel || '', featured: e.featured, depositPercent: String(e.depositPercent), finalDueDaysBefore: String(e.finalDueDaysBefore), graceHours: String(e.graceHours), cancellationText: e.cancellationText || '', internalNotes: e.internalNotes || '' });
const body = (f: Form, editing: boolean): Record<string, unknown> => {
  const b: Record<string, unknown> = {
    title: f.title, category: f.category, summary: f.summary, description: f.description, coverUrl: f.coverUrl, city: f.city, venueName: f.venueName, venueAddress: f.venueAddress,
    startAt: iso(f.startAt), endAt: iso(f.endAt), capacity: Number(f.capacity), minParticipants: Number(f.minParticipants || 0), decisionAt: iso(f.decisionAt), price: Number(f.price),
    isInternational: !!f.isInternational, destinationCountry: f.isInternational ? f.destinationCountry : null, travelDocsRequired: f.travelDocs.split(',').map((x: string) => x.trim()).filter(Boolean),
    partnerId: f.partnerId || null, includes: lines(f.includes), excludes: lines(f.excludes), extras: lines(f.extras).map((l: string) => { const [name, price, flag] = l.split('|').map((x) => x.trim()); return { name, price: Number(price || 0), ...(flag && /shuttle|transport/i.test(flag) ? { transport: true } : {}) }; }), supplierCosts: lines(f.supplierCosts).map((l: string) => { const [label, amount] = l.split('|').map((x) => x.trim()); return { label, amount: Number(amount || 0) }; }), organiserLabel: f.organiserLabel, featured: !!f.featured, cancellationText: f.cancellationText, internalNotes: f.internalNotes,
  };
  for (const k of ['depositPercent', 'finalDueDaysBefore', 'graceHours']) if (f[k] !== '') b[k] = Number(f[k]);   // blank = use the country default
  if (!editing) b.countryCode = 'NG';
  return b;
};

const TravelEvents: React.FC = () => {
  const [status, setStatus] = useState('');
  const [params, setParams] = useSearchParams();
  const focus = params.get('event');   // set when opened from the notification bell
  const [rows, setRows] = useState<TravelEventRow[]>([]);
  const [partners, setPartners] = useState<TravelPartnerRow[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { setLoading(true); setErr(''); try { const [e, p] = await Promise.all([travelAdminAPI.events({ status: focus ? undefined : status || undefined }), travelAdminAPI.partners()]); setRows(e); setPartners(p); } catch (x: any) { setErr(apiError(x)); } finally { setLoading(false); } }, [status, focus]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!form) return; setBusy(true);
    try { if (editId) await travelAdminAPI.update(editId, body(form, true)); else await travelAdminAPI.create(body(form, false)); setForm(null); setEditId(null); await load(); } catch (x: any) { window.alert(apiError(x)); } finally { setBusy(false); }
  };
  const step = async (e: TravelEventRow, a: 'submit' | 'publish' | 'unpublish' | 'close' | 'cancel' | 'complete') => {
    const ask: Record<string, string> = { publish: `Publish "${e.title}" to customers now?`, unpublish: 'Take this event down and make it a draft?', close: 'Stop new bookings for this event?', cancel: `Cancel "${e.title}"? Everyone who booked is refunded IN FULL to their wallet, straight away. This cannot be undone.`, complete: 'Mark this event as finished?', submit: e.partnerId || e.isInternational ? 'Send this event to the travel partner for approval? It goes live when they approve.' : 'Publish this event now? It needs no partner.' };
    if (!window.confirm(ask[a])) return;
    try { await travelAdminAPI.step(e.id, a); await load(); } catch (x: any) { window.alert(apiError(x)); }
  };
  const csv = async (e: TravelEventRow) => { try { const b = await travelAdminAPI.attendeesCsv(e.id); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `attendees-${e.slug}.csv`; a.click(); URL.revokeObjectURL(a.href); } catch (x: any) { window.alert(apiError(x)); } };
  const upload = async (file?: File | null) => { if (!file || !form) return; try { const r = await travelAdminAPI.uploadImage(file); setForm({ ...form, coverUrl: r.url }); } catch (x: any) { window.alert(apiError(x)); } };

  const set = (k: string, v: any) => setForm((f) => ({ ...(f as Form), [k]: v }));
  const t = (k: string, label: string, type = 'text', ph = '') => <label className="block text-sm"><span className="text-gray-600">{label}</span><input type={type} placeholder={ph} className={inp} value={form?.[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></label>;
  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;
  const needsPartner = form && (form.isInternational || form.partnerId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">Travel events</h1><TripDemand url="/admin/travel/plans" /><p className="text-sm text-gray-500">Trips, tours and events customers can book. Basic local events need no partner. International trips need a licensed partner to approve before they go live.</p></div>
        <button onClick={() => { setEditId(null); setForm(blank()); }} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm">New event</button>
      </div>
      {form && (
        <Card>
          <h2 className="font-semibold mb-3">{editId ? 'Edit event' : 'New event'}</h2>
          <div className="grid md:grid-cols-3 gap-3">
            {t('title', 'Title')}
            <label className="block text-sm"><span className="text-gray-600">Category</span><select className={inp} value={form.category} onChange={(e) => set('category', e.target.value)}>{TRAVEL_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ').toLowerCase()}</option>)}</select></label>
            {t('organiserLabel', 'Organiser name shown (optional)')}
            {t('city', 'City')}{t('venueName', 'Venue or meeting point')}{t('venueAddress', 'Address')}
            {t('startAt', 'Starts', 'datetime-local')}{t('endAt', 'Ends', 'datetime-local')}{t('price', 'Price per person (NGN)', 'number')}
            {t('capacity', 'Seats', 'number')}{t('minParticipants', 'Minimum people (0 = none)', 'number')}{t('decisionAt', 'Go / no-go date (needed with a minimum)', 'datetime-local')}
            {t('summary', 'One-line summary')}
          </div>
          <label className="block text-sm mt-3"><span className="text-gray-600">Description</span><textarea className={inp} rows={5} value={form.description} onChange={(e) => set('description', e.target.value)} /></label>
          <div className="grid md:grid-cols-2 gap-3 mt-3">
            <label className="block text-sm"><span className="text-gray-600">What is included (one per line)</span><textarea className={inp} rows={4} value={form.includes} onChange={(e) => set('includes', e.target.value)} /></label>
            <label className="block text-sm md:col-span-2"><span className="text-gray-600">Optional extras, one per line: name | price per person | shuttle (add "shuttle" if it is the transport option). Example: Shuttle from Lagos | 8000 | shuttle</span><textarea className={inp} rows={3} value={form.extras} onChange={(e) => set('extras', e.target.value)} /></label>
            {form.partnerId && <label className="block text-sm md:col-span-2"><span className="text-gray-600">Supplier costs the partner pays (flights, visas, hotels), one per line: label | amount. They are taken off ticket income before Runserv commission. Staff only, customers never see this.</span><textarea className={inp} rows={3} value={form.supplierCosts} onChange={(e) => set('supplierCosts', e.target.value)} /></label>}
            <label className="block text-sm"><span className="text-gray-600">What is not included (one per line)</span><textarea className={inp} rows={4} value={form.excludes} onChange={(e) => set('excludes', e.target.value)} /></label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {form.coverUrl && <img src={form.coverUrl} alt="How the app list crops this photo" className="w-48 h-20 object-cover rounded-lg" />}
            <label className="text-sm"><span className="text-gray-600 block">Cover photo</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => upload(e.target.files?.[0])} /><span className="block mt-1 text-xs text-gray-500 max-w-md">Recommended: 1600 × 900 px (16:9, landscape), at least 1200 × 675. JPG, PNG or WebP, up to 5 MB. The app crops the edges, so keep faces, logos and words in the middle (about 880 × 580 px). Put dates and prices in the event fields, not on the photo.</span></label>
          </div>
          <div className="mt-4 p-3 bg-gray-50 rounded-lg space-y-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.isInternational} onChange={(e) => set('isInternational', e.target.checked)} /> International trip (needs a licensed partner)</label>
            <div className="grid md:grid-cols-3 gap-3">
              {form.isInternational && t('destinationCountry', 'Destination country (2 letters, e.g. GH)')}
              {form.isInternational && t('travelDocs', 'Documents needed (comma separated)', 'text', 'Passport, Yellow card')}
              <label className="block text-sm"><span className="text-gray-600">Travel partner {needsPartner ? '(approves before it goes live)' : '(optional)'}</span><select className={inp} value={form.partnerId} onChange={(e) => set('partnerId', e.target.value)}><option value="">None</option>{partners.filter((p) => p.status === 'ACTIVE').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            </div>
          </div>
          <div className="mt-4 grid md:grid-cols-3 gap-3">
            {t('depositPercent', 'Deposit % (blank = country default)', 'number')}{t('finalDueDaysBefore', 'Balance due days before (blank = default)', 'number')}{t('graceHours', 'Grace hours after due date (blank = default)', 'number')}
          </div>
          <label className="block text-sm mt-3"><span className="text-gray-600">Extra cancellation words shown to customers (optional)</span><textarea className={inp} rows={2} value={form.cancellationText} onChange={(e) => set('cancellationText', e.target.value)} /></label>
          <label className="block text-sm mt-3"><span className="text-gray-600">Internal notes (customers never see these)</span><textarea className={inp} rows={2} value={form.internalNotes} onChange={(e) => set('internalNotes', e.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm mt-3"><input type="checkbox" checked={!!form.featured} onChange={(e) => set('featured', e.target.checked)} /> Show at the top of the list</label>
          <p className="text-xs text-gray-500 mt-2">Withdrawal rules start from the standard steps (local: 14 and 7 days; international: 45 and 30 days). Customers see the exact amounts on the event page.</p>
          <div className="mt-3 flex gap-2"><button disabled={busy} onClick={save} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button><button onClick={() => { setForm(null); setEditId(null); }} className="px-4 py-2 border rounded-lg text-sm">Cancel</button></div>
        </Card>)}
      <div className="flex flex-wrap gap-2">{FILTERS.map((s) => <button key={s} className={pill(status === s)} onClick={() => setStatus(s)}>{LABEL[s]}</button>)}</div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {focus && <button className="underline text-sm" onClick={() => setParams({})}>Show all events</button>}
          {focus && !rows.some((r) => r.id === focus) && <p className="text-sm text-gray-600">That event is no longer in the list.</p>}
          {rows.filter((r) => !focus || r.id === focus).map((e) => (
            <Card key={e.id}>
              {focus && <div className="mb-3 text-sm text-gray-700 space-y-1">
                {e.coverUrl && <img src={e.coverUrl} alt="" className="w-full max-w-xl rounded-lg" />}
                <p className="whitespace-pre-line">{e.description}</p>
                <p><b>Venue:</b> {[e.venueName, e.venueAddress, e.city].filter(Boolean).join(', ') || 'Not given'}</p>
                <p><b>Included:</b> {(e.includes || []).join(', ') || 'Not given'}</p>
                <p><b>Not included:</b> {(e.excludes || []).join(', ') || 'Not given'}</p>
                {e.isInternational && <p><b>Abroad:</b> {e.destinationCountry}. Documents: {(e.travelDocsRequired || []).join(', ') || 'none listed'}</p>}
              </div>}
              <div className="flex gap-4">
                {e.coverUrl && <img src={e.coverUrl} alt="" className="w-28 h-20 object-cover rounded-lg flex-shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><div className="font-semibold text-gray-900">{e.title} <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{LABEL[e.status]}</span></div>
                      <div className="text-sm text-gray-500">{when(e.startAt)}{e.city ? ` · ${e.city}` : ''} · {e.seatsTaken}/{e.capacity} seats · {e.currency} {Number(e.price).toLocaleString('en-US')}{e.isInternational ? ` · International (${e.destinationCountry})` : ''}</div>
                      {(e.partner || e.partnerApproval !== 'NOT_REQUIRED') && <div className="text-sm text-gray-500">Partner: {e.partner?.name || 'none'} · {e.partnerApproval === 'PENDING' ? 'approval pending' : e.partnerApproval === 'APPROVED' ? 'approved' : e.partnerApproval === 'REJECTED' ? 'rejected' : ''}</div>}
                      {e.partnerApproval === 'REJECTED' && e.partnerNote && <div className="text-sm text-red-700">Partner said: {e.partnerNote}</div>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!['COMPLETED', 'CANCELLED'].includes(e.status) && <button onClick={() => { setEditId(e.id); setForm(fromRow(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Edit</button>}
                      {e.status === 'DRAFT' && <button onClick={() => step(e, 'submit')} className="px-3 py-1 text-sm bg-primary-600 text-white rounded-lg">{e.partnerId || e.isInternational ? 'Send to partner' : 'Publish'}</button>}
                      {e.status === 'PENDING_APPROVAL' && e.partnerApproval === 'APPROVED' && <button onClick={() => step(e, 'publish')} className="px-3 py-1 text-sm bg-green-600 text-white rounded-lg">Approve and publish</button>}
                      {e.status === 'PENDING_APPROVAL' && <button onClick={async () => { const note = window.prompt('What needs to change?'); if (!note) return; try { await travelAdminAPI.sendBack(e.id, note); window.location.reload(); } catch (x: any) { window.alert(apiError(x)); } }} className="px-3 py-1 text-sm border border-gray-300 rounded-lg">Send back</button>}
                      {e.status === 'PUBLISHED' && <><button onClick={() => step(e, 'close')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Close sales</button><button onClick={() => step(e, 'unpublish')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Take down</button></>}
                      {e.seatsTaken > 0 && <button onClick={() => csv(e)} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Attendees (CSV)</button>}
                      {['PUBLISHED', 'CLOSED'].includes(e.status) && <button onClick={() => step(e, 'complete')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">Mark finished</button>}
                      {!['COMPLETED', 'CANCELLED'].includes(e.status) && <button onClick={() => step(e, 'cancel')} className="px-3 py-1 text-sm border border-red-300 text-red-700 rounded-lg">Cancel</button>}
                    </div>
                  </div>
                </div>
              </div>
            </Card>))}
          {rows.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">No events here.</p></Card>}
        </div>)}
    </div>
  );
};
export default TravelEvents;
