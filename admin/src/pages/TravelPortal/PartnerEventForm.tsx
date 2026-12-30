import { useState } from 'react';
import { travelPartnerAPI, PartnerEventRow } from '../../services/api/travel';

const CATEGORIES = ['TOUR', 'WEEKEND_TRIP', 'EXPERIENCE', 'EVENT', 'FESTIVAL', 'RETREAT', 'SPORTS', 'INTERNATIONAL'];
const inp = 'mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const local = (v?: string | null) => (v ? new Date(+new Date(v) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const lines = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);
const message = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

export default function PartnerEventForm({ event, onClose, onSaved }: { event: PartnerEventRow | null; onClose: () => void; onSaved: () => void }) {
  const e: any = event || {};
  const [f, setF] = useState({ title: e.title || '', category: e.category || CATEGORIES[0], summary: e.summary || '', description: e.description || '', coverUrl: e.coverUrl || '', city: e.city || '', venueName: e.venueName || '', venueAddress: e.venueAddress || '', startAt: local(e.startAt), endAt: local(e.endAt), capacity: String(e.capacity || 20), price: String(e.price || ''), includes: (e.includes || []).join('\n'), excludes: (e.excludes || []).join('\n'), destinationCountry: e.destinationCountry || '', travelDocs: (e.travelDocsRequired || []).join(', ') });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (job: () => Promise<void>) => { setBusy(true); setErr(''); try { await job(); } catch (x) { setErr(message(x)); } finally { setBusy(false); } };
  const field = (k: keyof typeof f, label: string, type = 'text') => (
    <label className="block text-sm text-gray-600">{label}<input type={type} className={inp} value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} /></label>
  );
  const area = (k: keyof typeof f, label: string) => (
    <label className="block text-sm text-gray-600 md:col-span-2">{label}<textarea rows={3} className={inp} value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} /></label>
  );
  const submit = () => run(async () => {
    if (!f.startAt) { setErr('Choose a start date and time.'); return; }
    const { travelDocs, ...rest } = f;
    await travelPartnerAPI.save({ ...rest, startAt: new Date(f.startAt).toISOString(), endAt: f.endAt ? new Date(f.endAt).toISOString() : null, includes: lines(f.includes), excludes: lines(f.excludes), isInternational: !!f.destinationCountry.trim(), travelDocsRequired: travelDocs.split(',').map((x: string) => x.trim()).filter(Boolean) }, event?.id);
    onSaved();
  });
  return (
    <div className="my-3 p-4 bg-white border border-gray-200 rounded-xl grid md:grid-cols-2 gap-3">
      {field('title', 'Event title')}
      <label className="block text-sm text-gray-600">Category<select className={inp} value={f.category} onChange={(ev) => setF({ ...f, category: ev.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ').toLowerCase()}</option>)}</select></label>
      {field('summary', 'Short summary')}{field('city', 'City')}
      {area('description', 'Description (at least 20 letters)')}
      {field('venueName', 'Venue')}{field('venueAddress', 'Venue address')}
      {field('startAt', 'Starts', 'datetime-local')}{field('endAt', 'Ends', 'datetime-local')}
      {field('price', 'Price per person', 'number')}{field('capacity', 'Seats', 'number')}
      {area('includes', 'Included (one per line)')}{area('excludes', 'Not included (one per line)')}
      {field('destinationCountry', 'Destination country code, only if abroad (e.g. GH)')}{field('travelDocs', 'Travel documents needed (comma separated)')}
      <label className="block text-sm text-gray-600 md:col-span-2">Cover photo
        <input type="file" accept="image/jpeg,image/png,image/webp" className="block mt-1" onChange={(ev) => { const file = ev.target.files?.[0]; if (file) run(async () => { const r = await travelPartnerAPI.uploadImage(file); setF((cur) => ({ ...cur, coverUrl: r.url })); }); }} />
        <span className="block mt-1 text-xs text-gray-500">1600 × 900 px (16:9), at least 1200 × 675, JPG, PNG or WebP, up to 5 MB. Keep faces, logos and words in the middle.</span>
      </label>
      {f.coverUrl && <img src={f.coverUrl} alt="" className="w-48 h-20 object-cover rounded-lg" />}
      {err && <div className="md:col-span-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      <div className="md:col-span-2 flex gap-2">
        <button disabled={busy} onClick={submit} className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm disabled:opacity-50">{busy ? 'Please wait…' : 'Send for approval'}</button>
        <button onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 text-sm">Cancel</button>
      </div>
    </div>
  );
}
