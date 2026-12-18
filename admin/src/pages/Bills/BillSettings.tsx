// Finance > Bill payments: choose which services are offered, set YOUR service fee per service, and see what bills earned.
// The fee is what the customer pays on top of the bill (the provider is paid the bill only). Changes apply to the next payment.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Receipt, Save, AlertTriangle, CheckCircle2, Power } from 'lucide-react';
import { Button, Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { billsAdminAPI, BillSettings as Settings, BillEarnings, FeeRule } from '@/services/api/bills';

const LABEL: Record<string, string> = { AIRTIME: 'Airtime', DATA: 'Data bundles', ELECTRICITY: 'Electricity', CABLE_TV: 'Cable TV', INTERNET: 'Internet', EDUCATION: 'Education' };
const SAMPLE: Record<string, number> = { AIRTIME: 1000, DATA: 2000, ELECTRICITY: 5000, CABLE_TV: 10000, INTERNET: 10000, EDUCATION: 20000 };
const RANGES = [{ label: '7 days', days: 7 }, { label: '30 days', days: 30 }, { label: '90 days', days: 90 }];

/** Same rule as the server (backend/src/services/bills/billFees.js) - used only for the live example. */
const feeFor = (r: FeeRule, amount: number): number => {
  let fee = (r.flat || 0) + (amount * (r.pct || 0)) / 100;
  if (r.pct > 0) { if (r.min > 0) fee = Math.max(fee, r.min); if (r.max > 0) fee = Math.min(fee, r.max); }
  return Math.round(fee * 100) / 100;
};
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const num = (v: string) => (v === '' ? 0 : Number(v));

type Draft = Record<string, { enabled: boolean; flat: string; pct: string; min: string; max: string }>;

const toDraft = (s: Settings): Draft => Object.fromEntries(s.categories.map((c) => [c.id, {
  enabled: c.enabled, flat: String(c.fee.flat || ''), pct: String(c.fee.pct || ''), min: String(c.fee.min || ''), max: String(c.fee.max || ''),
}]));

const BillSettings: React.FC = () => {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [earn, setEarn] = useState<BillEarnings | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const s = await billsAdminAPI.settings(); setSettings(s); setDraft(toDraft(s)); }
    catch (e: any) { setErr(e?.response?.status === 403 ? 'You do not have permission to manage bill payments.' : apiError(e)); }
    finally { setLoading(false); }
  }, []);
  const loadEarnings = useCallback(async () => {
    try { setEarn(await billsAdminAPI.earnings(new Date(Date.now() - days * 864e5).toISOString())); }
    catch { setEarn(null); }
  }, [days]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadEarnings(); }, [loadEarnings]);

  const dirty = useMemo(() => !!settings && JSON.stringify(draft) !== JSON.stringify(toDraft(settings)), [draft, settings]);
  const set = (id: string, patch: Partial<Draft[string]>) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const fees: Record<string, FeeRule> = {};
      Object.entries(draft).forEach(([id, r]) => { fees[id] = { flat: num(r.flat), pct: num(r.pct), min: num(r.min), max: num(r.max) }; });
      const categories = Object.entries(draft).filter(([, r]) => r.enabled).map(([id]) => id);
      const s = await billsAdminAPI.save({ fees, categories });
      setSettings(s); setDraft(toDraft(s));
      toast.success('Saved. New payments use these settings straight away.');
    } catch (e) { toast.error(apiError(e)); } finally { setSaving(false); }
  };

  /** The Live / Off switch is its own action: it saves immediately and never carries half-edited fees along with it. */
  const flip = async (on: boolean) => {
    const ok = window.confirm(on
      ? 'Switch bill payments LIVE?\n\nCustomers will be able to spend real wallet money on airtime and bills right away.'
      : 'Switch bill payments OFF?\n\nCustomers will see "Soon" on every bill tile. Payments already made still finish or refund on their own.');
    if (!ok) return;
    setSwitching(true);
    try {
      const s = await billsAdminAPI.save({ enabled: on });
      setSettings(s);
      toast.success(on ? 'Bill payments are live.' : 'Bill payments are off. Customers see "Soon".');
    } catch (e) { toast.error(apiError(e)); } finally { setSwitching(false); }
  };

  if (loading) return <div className="py-16 flex justify-center"><Spinner /></div>;
  if (err || !settings) return <Card><div className="p-6 text-red-600">{err || 'Could not load bill settings.'}</div></Card>;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Receipt className="w-6 h-6 text-primary-600" />
        <h1 className="text-2xl font-bold">Bill payments</h1>
        <div className="ml-auto"><Button onClick={save} disabled={!dirty || saving}><Save className="w-4 h-4 mr-1.5 inline" />{saving ? 'Saving…' : 'Save changes'}</Button></div>
      </div>

      <Card><div className="p-5 flex flex-wrap items-center gap-4">
        <div className={`w-11 h-11 rounded-full flex items-center justify-center ${settings.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}><Power className="w-5 h-5" /></div>
        <div className="flex-1 min-w-[220px]">
          <div className="font-semibold flex items-center gap-2">
            {settings.enabled ? <><CheckCircle2 className="w-4 h-4 text-green-600" /> Live for customers</> : <><AlertTriangle className="w-4 h-4 text-amber-600" /> Off: customers see &ldquo;Soon&rdquo;</>}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            {settings.envLocked
              ? 'Locked off on the server (BILLS_ENABLED=false). Remove that setting in Render, then you can switch bills on here.'
              : !settings.providerConfigured
                ? 'The payment provider has no credentials on the server yet (FLUTTERWAVE_SECRET_KEY), so bills cannot go live.'
                : settings.enabled
                  ? `Customers can pay bills now. Limits for any-amount items: ${money(settings.limits.min)} to ${money(settings.limits.max)}. Switch off any time; no app update needed.`
                  : 'Switch on when your sandbox checks pass. You can prepare services and fees below first. Services you leave unticked below show "Soon" even when bills are live.'}
          </p>
        </div>
        <Button
          onClick={() => flip(!settings.enabled)}
          disabled={switching || (!settings.enabled && (settings.envLocked || !settings.providerConfigured))}
        >{switching ? 'Please wait…' : settings.enabled ? 'Switch off' : 'Switch on'}</Button>
      </div></Card>

      <Card><div className="p-5">
        <div className="flex items-center gap-3 mb-3">
          <h3 className="font-semibold">Earnings</h3>
          <div className="ml-auto flex gap-1">{RANGES.map((r) => (
            <button key={r.days} onClick={() => setDays(r.days)} className={`px-2.5 py-1 rounded text-xs font-medium ${days === r.days ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>{r.label}</button>))}</div>
        </div>
        {!earn ? <p className="text-sm text-gray-500">No data yet.</p> : (<>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[['Service fees earned', money(earn.fees)], ['Bills paid (volume)', money(earn.volume)], ['Completed orders', String(earn.completed)], ['Failed (refunded) / open', `${earn.failed} / ${earn.open}`]].map(([k, v]) => (
              <div key={k} className="rounded-lg border p-3"><div className="text-xs text-gray-500">{k}</div><div className="text-xl font-bold mt-1">{v}</div></div>))}
          </div>
          {earn.byCategory.length > 0 && (
            <table className="w-full text-sm mt-4"><thead><tr className="text-left text-gray-500"><th className="py-1">Service</th><th>Orders</th><th>Volume</th><th>Service fees</th></tr></thead><tbody>
              {earn.byCategory.map((c) => <tr key={c.category} className="border-t"><td className="py-1.5">{LABEL[c.category] || c.category}</td><td>{c.orders}</td><td>{money(c.volume)}</td><td className="font-medium">{money(c.fees)}</td></tr>)}
            </tbody></table>)}
          <p className="text-xs text-gray-500 mt-3">Only completed orders count; a failed payment is refunded in full, fee included. The commission your payment provider pays you is settled on their dashboard and is not shown here.</p>
        </>)}
      </div></Card>

      <Card><div className="p-5">
        <h3 className="font-semibold">Services and service fee</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">The fee is added on top of the bill and shown to the customer before they pay. Use a flat amount, a percentage, or both. For a percentage you can set a minimum and a maximum fee. Leave everything empty for no fee. Amounts are in the customer&rsquo;s currency.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500"><th className="py-2 pr-3">Offered</th><th className="pr-3">Service</th><th className="pr-2">Flat fee</th><th className="pr-2">Percent %</th><th className="pr-2">Min fee</th><th className="pr-3">Max fee</th><th>Example</th></tr></thead>
            <tbody>
              {settings.categories.map((c) => {
                const r = draft[c.id]; if (!r) return null;
                const rule: FeeRule = { flat: num(r.flat), pct: num(r.pct), min: num(r.min), max: num(r.max) };
                const sample = SAMPLE[c.id] || 1000; const fee = feeFor(rule, sample);
                const field = (k: 'flat' | 'pct' | 'min' | 'max', w: string) => (
                  <input type="number" min={0} step="any" inputMode="decimal" value={r[k]} onChange={(e) => set(c.id, { [k]: e.target.value } as any)}
                    disabled={!c.supported} className={`${w} border rounded px-2 py-1.5 disabled:bg-gray-100`} aria-label={`${LABEL[c.id]} ${k}`} />);
                return (
                  <tr key={c.id} className="border-t align-middle">
                    <td className="py-2 pr-3"><input type="checkbox" checked={r.enabled} disabled={!c.supported} onChange={(e) => set(c.id, { enabled: e.target.checked })} aria-label={`Offer ${LABEL[c.id]}`} /></td>
                    <td className="pr-3 font-medium">{LABEL[c.id] || c.id}{!c.supported && <span className="ml-2 text-xs text-gray-400">not available</span>}</td>
                    <td className="pr-2">{field('flat', 'w-24')}</td><td className="pr-2">{field('pct', 'w-20')}</td><td className="pr-2">{field('min', 'w-24')}</td><td className="pr-3">{field('max', 'w-24')}</td>
                    <td className="text-gray-600 whitespace-nowrap">{money(sample)} bill &rarr; fee <b>{money(fee)}</b> &rarr; pays <b>{money(sample + fee)}</b></td>
                  </tr>);
              })}
            </tbody>
          </table>
        </div>
      </div></Card>
    </div>
  );
};

export default BillSettings;
