import { useCallback, useEffect, useState } from 'react';
import api from '@/services/api';

type Pot = { id: string; name: string; saved: string; currency: string; unlockAt: string; owner: { firstName: string; lastName: string; phone: string } | null };
type Data = { enabled: boolean; totals: { currency: string; held: number; pots: number }[]; pots: Pot[] };

// Money held in locked savings. Only super admins get data, so others see nothing.
export default function SavingsPots() {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(async () => {
    try { setData((await api.get('/wallet/admin/savings')).data.data); } catch { setData(null); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!data) return null;

  const release = async (p: Pot) => {
    const reason = window.prompt(`Return ${p.currency} ${Number(p.saved).toLocaleString()} to ${p.owner?.firstName || 'the owner'}'s wallet before the lock ends. Why?`);
    if (!reason) return;
    try { await api.post(`/wallet/admin/savings/${p.id}/release`, { reason }); await load(); }
    catch (e: any) { window.alert(e?.response?.data?.message || 'Could not release the money.'); }
  };

  return (
    <details className="bg-white border border-gray-200 rounded-xl p-4">
      <summary className="cursor-pointer font-semibold">
        Locked savings held: {data.totals.map((t) => `${t.currency} ${t.held.toLocaleString()} (${t.pots} pots)`).join(', ') || 'none'}
        {!data.enabled && <span className="ml-2 text-xs text-gray-500">Switched off</span>}
      </summary>
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-gray-500"><th>Owner</th><th>Pot</th><th>Saved</th><th>Unlocks</th><th /></tr></thead>
          <tbody>
            {data.pots.map((p) => (
              <tr key={p.id} className="border-t border-gray-100">
                <td className="py-2">{p.owner ? `${p.owner.firstName} ${p.owner.lastName}, ${p.owner.phone}` : 'Unknown'}</td>
                <td>{p.name}</td>
                <td>{p.currency} {Number(p.saved).toLocaleString()}</td>
                <td>{new Date(p.unlockAt).toLocaleDateString()}</td>
                <td className="text-right"><button onClick={() => release(p)} className="underline">Release early</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
