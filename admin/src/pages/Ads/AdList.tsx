// Runserv staff: Home-screen ads. Create an ad (image + the advertiser's website), schedule it, switch it on or off, and read
// how many customers saw it and tapped it. Customers' phones swipe through the live ads automatically.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { BarChart3, Eye, ExternalLink, ImagePlus, Megaphone, MousePointerClick, Pause, Pencil, Percent, Play, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Modal, Spinner } from '@/components/common';
import LineChart from '@/components/charts/LineChart';
import { adsAdminAPI } from '@/services/api/ads';
import { apiError } from '@/services/api/partnerships';
import { PageHeader, EmptyRow, Th, Field, fieldCls, selectCls, fmtDate } from '@/components/features/partnerships';
import type { AdDaily, AdInput, AdLiveState, AdsList, Advert } from '@/types/ad';

type Tone = 'default' | 'success' | 'warning' | 'error' | 'info';
const STATE: Record<AdLiveState, { text: string; tone: Tone }> = {
  LIVE: { text: 'Live', tone: 'success' }, SCHEDULED: { text: 'Scheduled', tone: 'info' }, PAUSED: { text: 'Paused', tone: 'warning' },
  DRAFT: { text: 'Draft', tone: 'default' }, ENDED: { text: 'Ended', tone: 'error' },
};
const nf = (n: number) => n.toLocaleString();

/** ISO → value for <input type="datetime-local"> in the browser's own time zone. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

// ── How long an ad runs ──────────────────────────────────────────────────────
// A preset sets the end date for you, counted from the start time (or from now when no start is set). Months and years are
// calendar months and years, so "1 month" from 4 Dec ends on 4 Jan. Pick "Custom dates" to set both dates yourself.
type Duration = { label: string; days?: number; months?: number; years?: number };
const DURATIONS: Record<string, Duration> = {
  custom: { label: 'Custom dates' },
  '1d': { label: '1 day', days: 1 }, '2d': { label: '2 days', days: 2 }, '3d': { label: '3 days', days: 3 },
  '7d': { label: '7 days', days: 7 }, '14d': { label: '14 days', days: 14 },
  '1m': { label: '1 month', months: 1 }, '3m': { label: '3 months', months: 3 }, '6m': { label: '6 months', months: 6 },
  '1y': { label: '1 year', years: 1 }, none: { label: 'No end date' },
};
/** The local end value for a start value and a preset; '' for "no end" and for custom dates. */
const endFor = (startLocal: string, key: string): string => {
  const dur = DURATIONS[key];
  if (!dur || key === 'custom' || key === 'none' || !startLocal) return '';
  const d = new Date(startLocal); if (Number.isNaN(d.getTime())) return '';
  if (dur.days) d.setDate(d.getDate() + dur.days);
  if (dur.months) d.setMonth(d.getMonth() + dur.months);
  if (dur.years) d.setFullYear(d.getFullYear() + dur.years);
  return toLocalInput(d.toISOString());
};
const nowLocal = () => toLocalInput(new Date().toISOString());
const fmtWhen = (v: string) => (v ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

const EMPTY = { title: '', advertiserName: '', subtitle: '', ctaLabel: '', imageUrl: '', destinationUrl: '', countryCode: '', startsAt: '', endsAt: '', displayOrder: '0', duration: 'custom' };
type Form = typeof EMPTY;
const toForm = (a: Advert): Form => ({
  title: a.title, advertiserName: a.advertiserName, subtitle: a.subtitle ?? '', ctaLabel: a.ctaLabel ?? '', imageUrl: a.imageUrl, destinationUrl: a.destinationUrl,
  countryCode: a.countryCode ?? '', startsAt: toLocalInput(a.startsAt), endsAt: toLocalInput(a.endsAt), displayOrder: String(a.displayOrder), duration: 'custom',
});
const toInput = (f: Form): AdInput => ({
  title: f.title.trim(), advertiserName: f.advertiserName.trim(), subtitle: f.subtitle.trim() || null, ctaLabel: f.ctaLabel.trim() || null,
  imageUrl: f.imageUrl.trim(), destinationUrl: f.destinationUrl.trim(), countryCode: f.countryCode.trim().toUpperCase() || null,
  startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt), displayOrder: Number.parseInt(f.displayOrder, 10) || 0,
});

/** Close to what a customer sees on the Home screen. */
const Preview: React.FC<{ f: Form }> = ({ f }) => (
  <div className="relative w-full overflow-hidden rounded-2xl bg-gray-200" style={{ aspectRatio: '2 / 1' }}>
    {f.imageUrl ? <img src={f.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">Artwork appears here</div>}
    <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/75 to-transparent" />
    <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Sponsored · {f.advertiserName || 'Advertiser'}</span>
    <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
      <div className="min-w-0"><p className="truncate text-base font-extrabold text-white">{f.title || 'Your headline'}</p>{f.subtitle && <p className="truncate text-xs text-white/85">{f.subtitle}</p>}</div>
      <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-gray-900">{f.ctaLabel || 'Learn more'}</span>
    </div>
  </div>
);

const Stat: React.FC<{ icon: React.ElementType; label: string; value: string; tone: string }> = ({ icon: Icon, label, value, tone }) => (
  <Card><div className="flex items-center gap-3"><div className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></div><div><p className="text-xs text-gray-500">{label}</p><p className="text-xl font-bold text-gray-900">{value}</p></div></div></Card>
);

const AdList: React.FC = () => {
  const [data, setData] = useState<AdsList | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Advert | 'new' | null>(null);
  const [f, setF] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [insight, setInsight] = useState<{ ad: Advert; daily: AdDaily[] } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Advert | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => { setLoading(true); adsAdminAPI.list(status || undefined).then(setData).catch((e) => toast.error(apiError(e))).finally(() => setLoading(false)); }, [status]);
  useEffect(() => { load(); }, [load]);

  const openNew = () => { setF(EMPTY); setEditing('new'); };
  const openEdit = (a: Advert) => { setF(toForm(a)); setEditing(a); };
  const setK = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  // Duration presets: choosing one fills the end date from the start (or from now). Moving the start moves the end with it.
  // Typing an end date yourself switches back to "Custom dates".
  const pickDuration = (key: string) => {
    if (key === 'custom') { setF({ ...f, duration: key }); return; }
    if (key === 'none') { setF({ ...f, duration: key, endsAt: '' }); return; }
    const start = f.startsAt || nowLocal();
    setF({ ...f, duration: key, startsAt: start, endsAt: endFor(start, key) });
  };
  const changeStart = (e: React.ChangeEvent<HTMLInputElement>) => {
    const startsAt = e.target.value;
    setF({ ...f, startsAt, ...(f.duration !== 'custom' && f.duration !== 'none' ? { endsAt: endFor(startsAt, f.duration) } : {}) });
  };
  const changeEnd = (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, endsAt: e.target.value, duration: e.target.value ? 'custom' : f.duration });

  const upload = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.error('Choose a JPEG, PNG or WebP image.'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('The image is over 5 MB.'); return; }
    setUploading(true);
    try { const { url } = await adsAdminAPI.uploadImage(file); setF((cur) => ({ ...cur, imageUrl: url })); toast.success('Image uploaded'); }
    catch (e) { toast.error(apiError(e)); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const save = async () => {
    setBusy(true);
    try {
      const input = toInput(f);
      if (editing === 'new') { await adsAdminAPI.create(input); toast.success('Saved as a draft. Activate it when you are ready.'); }
      else if (editing) { await adsAdminAPI.update(editing.id, input); toast.success('Ad updated'); }
      setEditing(null); load();
    } catch (e) { toast.error(apiError(e)); } finally { setBusy(false); }
  };

  const toggle = async (a: Advert) => {
    const next = a.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try { await adsAdminAPI.setStatus(a.id, next); toast.success(next === 'ACTIVE' ? 'Ad activated' : 'Ad paused'); load(); }
    catch (e) { toast.error(apiError(e)); }
  };
  const remove = async () => {
    if (!confirmDelete) return;
    try { await adsAdminAPI.remove(confirmDelete.id); toast.success('Ad deleted'); setConfirmDelete(null); load(); }
    catch (e) { toast.error(apiError(e)); }
  };
  const openInsight = async (a: Advert) => {
    try { setInsight(await adsAdminAPI.get(a.id, 30)); } catch (e) { toast.error(apiError(e)); }
  };

  const s = data?.summary;
  const valid = f.title.trim() && f.advertiserName.trim() && f.imageUrl && /^https:\/\//i.test(f.destinationUrl.trim());
  const endsBeforeStart = !!(f.startsAt && f.endsAt && new Date(f.endsAt) <= new Date(f.startsAt));

  return (
    <div className="space-y-5">
      <PageHeader icon={Megaphone} color="bg-orange-100 text-orange-600" title="Ads"
        subtitle={`Shown in a swipeable box on customers' Home screen${data ? `, changing every ${data.rotationSeconds} seconds` : ''}. Only live ads inside their dates are shown.`}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4" />New ad</Button>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={Play} label="Live now" value={s ? nf(s.live) : '—'} tone="bg-green-100 text-green-600" />
        <Stat icon={Eye} label="Impressions" value={s ? nf(s.impressions) : '—'} tone="bg-blue-100 text-blue-600" />
        <Stat icon={MousePointerClick} label="Clicks" value={s ? nf(s.clicks) : '—'} tone="bg-purple-100 text-purple-600" />
        <Stat icon={Percent} label="Click-through rate" value={s ? `${s.ctr}%` : '—'} tone="bg-amber-100 text-amber-600" />
      </div>

      <div className="flex flex-wrap gap-3">
        <select className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All ads</option><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="DRAFT">Drafts</option></select>
      </div>

      <Card>
        {loading ? <div className="flex justify-center py-16"><Spinner /></div> : !data || data.ads.length === 0 ? <EmptyRow text="No ads yet. Create one, then activate it to show it to customers." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-gray-100"><Th>Ad</Th><Th>Runs</Th><Th>Market</Th><Th right>Impressions</Th><Th right>Clicks</Th><Th right>People</Th><Th right>CTR</Th><Th>Status</Th><Th right>Actions</Th></tr></thead>
            <tbody className="divide-y divide-gray-50">{data.ads.map((a) => (
              <tr key={a.id} className="hover:bg-gray-50">
                <td className="py-3 pr-4"><div className="flex items-center gap-3"><img src={a.imageUrl} alt="" className="h-12 w-24 rounded-lg bg-gray-100 object-cover" />
                  <div className="min-w-0"><p className="truncate font-medium text-gray-900">{a.title}</p><p className="truncate text-xs text-gray-500">{a.advertiserName}</p>
                    <a href={a.destinationUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline"><ExternalLink className="h-3 w-3" />Advertiser’s site</a></div></div></td>
                <td className="whitespace-nowrap py-3 pr-4 text-gray-600">{a.startsAt ? fmtDate(a.startsAt) : 'Now'} → {a.endsAt ? fmtDate(a.endsAt) : 'No end'}</td>
                <td className="py-3 pr-4">{a.countryCode ?? 'All'}</td>
                <td className="py-3 pr-4 text-right">{nf(a.stats.impressions)}</td>
                <td className="py-3 pr-4 text-right">{nf(a.stats.clicks)}</td>
                <td className="py-3 pr-4 text-right">{nf(a.stats.uniqueClicks)}</td>
                <td className="py-3 pr-4 text-right">{a.stats.ctr}%</td>
                <td className="py-3 pr-4"><Badge variant={STATE[a.liveState].tone}>{STATE[a.liveState].text}</Badge></td>
                <td className="py-3"><div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" title="Insights" onClick={() => openInsight(a)}><BarChart3 className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" title="Edit" onClick={() => openEdit(a)}><Pencil className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" title={a.status === 'ACTIVE' ? 'Pause' : 'Activate'} onClick={() => toggle(a)}>{a.status === 'ACTIVE' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}</Button>
                  <Button size="sm" variant="ghost" title="Delete" disabled={a.status === 'ACTIVE'} onClick={() => setConfirmDelete(a)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                </div></td></tr>))}</tbody></table></div>)}
      </Card>

      {/* Create / edit */}
      <Modal isOpen={!!editing} onClose={() => setEditing(null)} size="xl" title={editing === 'new' ? 'New ad' : 'Edit ad'}
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} disabled={!valid || uploading || endsBeforeStart} onClick={save}>{editing === 'new' ? 'Save draft' : 'Save changes'}</Button></>}>
        <div className="space-y-4">
          <Preview f={f} />
          <div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            <Button variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}><ImagePlus className="h-4 w-4" />{f.imageUrl ? 'Replace image' : 'Upload image'}</Button>
            <p className="mt-1 text-xs text-gray-400">Best at 1200 × 600 px (2:1), JPEG, PNG or WebP, up to 5 MB. The headline sits on the bottom third, so keep that area free of small text.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Headline" hint="Up to 80 characters"><input className={fieldCls} maxLength={80} value={f.title} onChange={setK('title')} /></Field>
            <Field label="Advertiser"><input className={fieldCls} maxLength={80} value={f.advertiserName} onChange={setK('advertiserName')} /></Field>
          </div>
          <Field label="Second line (optional)" hint="Up to 140 characters"><input className={fieldCls} maxLength={140} value={f.subtitle} onChange={setK('subtitle')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Button text (optional)" hint="Up to 24 characters. Default: Learn more"><input className={fieldCls} maxLength={24} value={f.ctaLabel} onChange={setK('ctaLabel')} /></Field>
            <Field label="Market" hint="Two-letter country code, or empty for every market"><input className={fieldCls} maxLength={2} placeholder="NG" value={f.countryCode} onChange={setK('countryCode')} /></Field>
          </div>
          <Field label="Advertiser’s website (where a tap goes)" hint="Must start with https://. Customers’ personal details are never sent to it."><input className={fieldCls} placeholder="https://…" value={f.destinationUrl} onChange={setK('destinationUrl')} /></Field>

          {/* How long it runs */}
          <div className="rounded-xl border border-gray-200 p-3 space-y-3">
            <Field label="How long should it run?" hint="Counted from the start time below (or from now). Pick the length when you are ready to go live.">
              <select className={`${selectCls} w-full`} value={f.duration} onChange={(e) => pickDuration(e.target.value)}>
                {Object.entries(DURATIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Starts (optional)"><input type="datetime-local" className={fieldCls} value={f.startsAt} onChange={changeStart} /></Field>
              <Field label="Ends (optional)"><input type="datetime-local" className={fieldCls} value={f.endsAt} onChange={changeEnd} /></Field>
              <Field label="Order" hint="Higher shows first"><input type="number" className={fieldCls} min={-1000} max={1000} value={f.displayOrder} onChange={setK('displayOrder')} /></Field>
            </div>
            {endsBeforeStart
              ? <p className="text-xs text-red-600">The end must be after the start.</p>
              : <p className="text-xs text-gray-500">{f.endsAt ? `Runs ${f.startsAt ? `from ${fmtWhen(f.startsAt)}` : 'from the moment you activate it'} until ${fmtWhen(f.endsAt)}.` : 'No end date: it keeps showing until you pause it.'}</p>}
          </div>
          <p className="text-xs text-gray-400">Dates use your computer’s time zone. New ads are saved as drafts; nothing reaches customers until you activate it.</p>
        </div>
      </Modal>

      {/* Insights */}
      <Modal isOpen={!!insight} onClose={() => setInsight(null)} size="xl" title={insight ? `Insights · ${insight.ad.title}` : ''}>
        {insight && (<div className="space-y-4">
          <div className="grid grid-cols-4 gap-3 text-center">
            {[['Impressions', insight.ad.stats.impressions], ['Clicks', insight.ad.stats.clicks], ['People who tapped', insight.ad.stats.uniqueClicks]].map(([k, v]) => <div key={String(k)} className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">{k}</p><p className="text-lg font-bold">{nf(Number(v))}</p></div>)}
            <div className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">CTR</p><p className="text-lg font-bold">{insight.ad.stats.ctr}%</p></div>
          </div>
          {insight.daily.length === 0 ? <EmptyRow text="No activity in the last 30 days." /> : (
            <LineChart valueType="number" height={260} xKey="label"
              data={insight.daily.map((d) => ({ label: new Date(d.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }), impressions: d.impressions, clicks: d.clicks }))}
              lines={[{ key: 'impressions', name: 'Impressions', color: '#2563eb' }, { key: 'clicks', name: 'Clicks', color: '#9333ea' }]} />)}
          <p className="text-xs text-gray-400">Impressions count once per customer per hour. A click is counted on Runserv’s server before the customer is sent to the advertiser. Totals cover all time; the chart shows the last 30 days.</p>
        </div>)}
      </Modal>

      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} size="sm" title="Delete this ad?"
        footer={<><Button variant="outline" onClick={() => setConfirmDelete(null)}>Keep</Button><Button variant="danger" onClick={remove}>Delete</Button></>}>
        <p className="text-sm text-gray-600">“{confirmDelete?.title}” and its click and impression history will be removed. To stop showing it but keep the numbers, pause it instead.</p>
      </Modal>
    </div>
  );
};
export default AdList;
