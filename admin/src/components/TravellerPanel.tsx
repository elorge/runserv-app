// Passport details and documents for one international event. Shared by staff (Admin > Travel international) and the partner portal.
// Progress is shown freely; passport details only after giving a reason, and each look is logged by the server.
import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/common';
import { apiError } from '@/services/api/partnerships';
import { travelIntlAPI, TravellerProgress, TravellerRow } from '@/services/api/travel';

const TravellerPanel: React.FC<{ eventId: string; partner?: boolean }> = ({ eventId, partner = false }) => {
  const [p, setP] = useState<TravellerProgress | null>(null);
  const [rows, setRows] = useState<TravellerRow[] | null>(null);
  const [reason, setReason] = useState(partner ? 'Booking flights, hotels and visas for this trip' : '');
  const [err, setErr] = useState('');
  const load = useCallback(async () => { try { setP(await travelIntlAPI.progress(eventId, partner)); } catch (e: any) { setErr(apiError(e)); } }, [eventId, partner]);
  useEffect(() => { setRows(null); load(); }, [load]);
  const reveal = async () => { setErr(''); try { setRows(await travelIntlAPI.reveal(eventId, reason, partner)); } catch (e: any) { setErr(apiError(e)); } };
  const review = async (t: TravellerRow, key: string, status: 'APPROVED' | 'REJECTED') => {
    let note: string | undefined;
    if (status === 'REJECTED') { note = window.prompt('What is wrong? The customer will read this.') || undefined; if (!note) return; }
    try { await travelIntlAPI.review(t.id, key, status, note, partner); await reveal(); await load(); } catch (e: any) { window.alert(apiError(e)); }
  };
  const openDoc = async (t: TravellerRow, key: string) => { try { const r = await travelIntlAPI.docLink(t.id, key, reason, partner); window.open(r.url, '_blank', 'noopener,noreferrer'); } catch (e: any) { window.alert(apiError(e)); } };
  return (
    <Card>
      <h2 className="font-semibold mb-1">Travellers and documents</h2>
      {err && <div className="p-2 mb-2 bg-red-50 text-red-700 rounded text-sm">{err}</div>}
      {p && <p className="text-sm text-gray-600 mb-3">{p.seatsWithDetails} of {p.seatsTotal} travellers have added passport details. {p.complete} bookings fully ready.{p.checklist.length ? ` Documents needed: ${p.checklist.map((c) => c.label).join(', ')}.` : ''}</p>}
      {p && p.bookings.some((b) => b.detailsSaved < b.seats) && <p className="text-xs text-amber-700 mb-3">Still missing: {p.bookings.filter((b) => b.detailsSaved < b.seats).map((b) => `${b.ref} (${b.seats - b.detailsSaved})`).join(', ')}</p>}
      {!rows ? (
        <div className="flex gap-2"><input className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="Why do you need the passport details?" value={reason} onChange={(e) => setReason(e.target.value)} /><button className="px-3 py-1.5 border rounded-lg text-sm" onClick={reveal}>Show passport details</button></div>
      ) : (
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th className="pr-3">Booking</th><th className="pr-3">Name on passport</th><th className="pr-3">Passport</th><th className="pr-3">Nat.</th><th className="pr-3">Born</th><th className="pr-3">Expires</th><th>Documents</th></tr></thead>
          <tbody>{rows.map((t) => (<tr key={t.id} data-focus={`${t.ref}-${t.seatNo}`} className="border-t align-top"><td className="pr-3 py-2">{t.ref} #{t.seatNo}<div className="text-gray-500">{t.bookedBy}</div></td><td className="pr-3">{t.fullName}</td><td className="pr-3">{t.passportNumber}</td><td className="pr-3">{t.nationality}</td><td className="pr-3">{t.dateOfBirth}</td><td className="pr-3">{t.expiryDate}</td>
            <td>{t.docs.map((d) => (<div key={d.key} className="mb-1">{d.label}: <b>{d.status}</b>{d.hasFile && <> · <button className="text-primary-600 underline" onClick={() => openDoc(t, d.key)}>open</button></>}{d.note && <span className="text-gray-500"> ({d.note})</span>}
              {d.status === 'SUBMITTED' && <> <button className="underline text-green-700" onClick={() => review(t, d.key, 'APPROVED')}>approve</button> <button className="underline text-red-700" onClick={() => review(t, d.key, 'REJECTED')}>reject</button></>}</div>))}</td></tr>))}
            {rows.length === 0 && <tr><td colSpan={7} className="py-3 text-gray-500">Nobody has added details yet.</td></tr>}</tbody></table>
          <p className="text-xs text-gray-500 mt-2">Handle these details only for this trip. They are deleted automatically after the trip. Do not copy them into chats or personal files.</p></div>
      )}
    </Card>
  );
};
export default TravellerPanel;
