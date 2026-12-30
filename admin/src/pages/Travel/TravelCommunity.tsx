// Travel > Community: "where next" ideas people vote on, and recap photos waiting for review.
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Spinner } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelAdminAPI, TravelIdeaRow, TravelPhotoRow } from '@/services/api/travel';

const inp = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
const safeImg = (u?: string | null) => (u && /^https:\/\//.test(u) ? u : undefined);

const TravelCommunity: React.FC = () => {
  const [ideas, setIdeas] = useState<TravelIdeaRow[]>([]);
  const [photos, setPhotos] = useState<TravelPhotoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ title: '', description: '', coverUrl: '' });

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { const [i, p] = await Promise.all([travelAdminAPI.ideas(), travelAdminAPI.photos()]); setIdeas(i); setPhotos(p); } catch (e: any) { setErr(apiError(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    try { await travelAdminAPI.saveIdea({ title: form.title, description: form.description, coverUrl: form.coverUrl || null }); setForm({ title: '', description: '', coverUrl: '' }); await load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const toggle = async (i: TravelIdeaRow) => { try { await travelAdminAPI.saveIdea({ active: !i.active }, i.id); await load(); } catch (e: any) { window.alert(apiError(e)); } };
  const decide = async (id: string, what: 'approve' | 'reject') => { try { await travelAdminAPI.photoDecide(id, what); setPhotos((l) => l.filter((p) => p.id !== id)); } catch (e: any) { window.alert(apiError(e)); await load(); } };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold text-gray-900">Travel community</h1><p className="text-sm text-gray-500">Ideas people vote on for the next trip, and photos from past trips waiting for your approval.</p></div>
      {err && <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">{err}</div>}
      {loading ? <div className="py-12 flex justify-center"><Spinner /></div> : (<>
        <Card>
          <h2 className="font-semibold mb-3">Where next ideas</h2>
          <div className="grid md:grid-cols-4 gap-3 mb-4">
            <input className={inp} placeholder="Idea, for example Obudu weekend" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <input className={inp} placeholder="One line about it" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <input className={inp} placeholder="Cover image link (https), 1600 × 900 px" value={form.coverUrl} onChange={(e) => setForm({ ...form, coverUrl: e.target.value })} />
            <button onClick={add} className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm">Add idea</button>
          </div>
          {ideas.length === 0 ? <p className="text-sm text-gray-500">No ideas yet.</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="py-2">Idea</th><th>Votes</th><th>Status</th><th /></tr></thead><tbody>
              {ideas.map((i) => (<tr key={i.id} className="border-t"><td className="py-2"><b>{i.title}</b>{i.description && <div className="text-gray-500">{i.description}</div>}</td><td>{i.votes}</td><td>{i.active ? 'Open for votes' : 'Closed'}</td><td className="text-right"><button onClick={() => toggle(i)} className="px-3 py-1 border rounded-lg">{i.active ? 'Close' : 'Reopen'}</button></td></tr>))}
            </tbody></table>)}
        </Card>
        <Card>
          <h2 className="font-semibold mb-3">Photos waiting for review ({photos.length})</h2>
          {photos.length === 0 ? <p className="text-sm text-gray-500">Nothing to review.</p> : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {photos.map((p) => (<div key={p.id} className="border rounded-xl overflow-hidden">
                <img src={safeImg(p.url)} alt="" className="w-full h-44 object-cover bg-gray-100" referrerPolicy="no-referrer" />
                <div className="p-3 text-sm"><div className="font-medium">{p.event?.title}</div><div className="text-gray-500">{p.user?.firstName} {p.user?.lastName || ''}</div>{p.caption && <div className="mt-1">{p.caption}</div>}
                  <div className="mt-3 flex gap-2"><button onClick={() => decide(p.id, 'approve')} className="flex-1 px-3 py-1.5 bg-green-600 text-white rounded-lg">Approve</button><button onClick={() => decide(p.id, 'reject')} className="flex-1 px-3 py-1.5 border rounded-lg">Reject</button></div></div>
              </div>))}
            </div>)}
        </Card>
      </>)}
    </div>
  );
};
export default TravelCommunity;
