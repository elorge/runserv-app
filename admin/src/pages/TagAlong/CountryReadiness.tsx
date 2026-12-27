// Tag Along > Countries: what is still missing before Tag along can go live in a country.
import React, { useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { tagAdminAPI, TagReadiness } from '@/services/api/tagAlong';

const dot = (s: string) => (s === 'ok' ? 'bg-green-500' : s === 'warn' ? 'bg-amber-500' : 'bg-red-500');

const CountryReadiness: React.FC = () => {
  const [code, setCode] = useState('NG');
  const [data, setData] = useState<TagReadiness | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const check = async () => {
    setLoading(true); setErr('');
    try { setData(await tagAdminAPI.readiness(code.trim().toUpperCase())); } catch (e: any) { setErr(apiError(e)); setData(null); } finally { setLoading(false); }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tag Along: country readiness</h1>
        <p className="text-sm text-gray-500">Type a two-letter country code (NG, GH, KE) to see what is missing before Tag along can go live there. Fix the items in Settings (choose the country), then check again. Switch the country on last.</p>
      </div>
      <div className="flex gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={2} className="w-24 px-3 py-2 border rounded-lg uppercase" />
        <button onClick={check} className="px-4 py-2 bg-primary-600 text-white rounded-lg">Check</button>
      </div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading && <Spinner />}
      {data && (
        <Card>
          <div className="mb-3 font-semibold">{data.countryCode} ({data.currency}): {data.ready ? 'Ready' : `${data.blocking} blocking, ${data.warnings} to review`}</div>
          <ul className="space-y-3">
            {data.checks.map((c) => (
              <li key={c.key} className="flex gap-3"><span className={`mt-1.5 h-2.5 w-2.5 rounded-full flex-none ${dot(c.status)}`} /><div><div className="text-sm font-medium text-gray-900">{c.label}</div><div className="text-sm text-gray-500">{c.detail}</div></div></li>
            ))}
          </ul>
          <div className="mt-5 pt-4 border-t">
            <div className="text-sm font-medium text-gray-900 mb-1">Only you can confirm</div>
            <ul className="list-disc ml-5 text-sm text-gray-600 space-y-1">{data.manual.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        </Card>
      )}
    </div>
  );
};
export default CountryReadiness;
