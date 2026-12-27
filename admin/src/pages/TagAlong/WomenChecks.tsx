// Tag Along > Women: selfies from women who want to use or offer women-only routes. Look at the selfie, then approve or decline.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { documentsAPI } from '@/services/api/documents';
import { tagAdminAPI, TagWomenRow } from '@/services/api/tagAlong';

type St = 'PENDING' | 'VERIFIED' | 'REJECTED';

const WomenChecks: React.FC = () => {
  const [status, setStatus] = useState<St>('PENDING');
  const [rows, setRows] = useState<TagWomenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { setRows((await tagAdminAPI.womenQueue({ status })).requests); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const view = async (r: TagWomenRow, field: 'womenSelfieUrl' | 'womenIdUrl') => {
    const win = window.open('', '_blank');
    try {
      const x = await documentsAPI.access({ source: 'TAG_WOMEN', id: r.userId, field, reason: 'Women-only verification' });
      if (win) win.location.href = x.url; else window.alert('Allow pop-ups to view the document.');
    } catch (e: any) { win?.close(); window.alert(apiError(e)); }
  };
  const act = async (r: TagWomenRow, action: 'approve' | 'reject' | 'revoke') => {
    let note: string | undefined;
    if (action !== 'approve') { note = window.prompt(action === 'reject' ? 'Why? The person will read this.' : 'Why is the badge being removed? Her women-only routes and booked seats will be cancelled and refunded.') || undefined; if (!note) return; }
    try { await tagAdminAPI.womenReview(r.userId, action, note); load(); } catch (e: any) { window.alert(apiError(e)); }
  };

  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Women-only verification</h1>
        <p className="text-sm text-gray-500">Open the selfie and the ID. Approve only if the ID shows a woman, the face on the ID matches the selfie, and the ID is not expired or edited. Decline with a reason if the photo is unclear, a photo of a photo, or not a woman. Removing a badge cancels her women-only routes and seats with refunds.</p>
      </div>
      <div className="flex gap-2">{(['PENDING', 'VERIFIED', 'REJECTED'] as St[]).map((s) => <button key={s} className={pill(status === s)} onClick={() => setStatus(s)}>{s === 'PENDING' ? 'Waiting' : s === 'VERIFIED' ? 'Verified' : 'Declined'}</button>)}</div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.userId}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="font-semibold text-gray-900">{r.name || 'No name'}</div><div className="text-sm text-gray-500">{r.phone || ''} {r.countryCode}</div>{r.note && <div className="text-sm text-gray-600 mt-1">Note: {r.note}</div>}</div>
                <div className="flex gap-2">
                  <button onClick={() => view(r, 'womenSelfieUrl')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">View selfie</button>
                  <button onClick={() => view(r, 'womenIdUrl')} className="px-3 py-1 text-sm border rounded-lg hover:bg-gray-50">View ID</button>
                  {r.status === 'PENDING' && <><button onClick={() => act(r, 'approve')} className="px-3 py-1 text-sm bg-green-600 text-white rounded-lg">Approve</button><button onClick={() => act(r, 'reject')} className="px-3 py-1 text-sm border border-red-300 text-red-700 rounded-lg">Decline</button></>}
                  {r.status === 'VERIFIED' && <button onClick={() => act(r, 'revoke')} className="px-3 py-1 text-sm border border-red-300 text-red-700 rounded-lg">Remove badge</button>}
                </div>
              </div>
            </Card>
          ))}
          {rows.length === 0 && <Card><p className="text-sm text-gray-500 py-6 text-center">Nothing here.</p></Card>}
        </div>
      )}
    </div>
  );
};
export default WomenChecks;
