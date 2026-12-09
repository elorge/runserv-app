// Staff action on a driver/courier application: close it and turn the account back into a customer account.
// Shown only to Admins and Super Admins. The server decides whether it is allowed; this card shows why not.
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/services/api';
import { apiError } from '@/services/api/partnerships';
import { useAuthStore } from '@/store/authStore';
import { Alert, Button, Card } from '@/components/common';

const ReturnToCustomer: React.FC<{ userId: string; isApproved: boolean; onDone: () => void }> = ({ userId, isApproved, onDone }) => {
  const role = useAuthStore((s) => s.user?.role);
  const canUse = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const [check, setCheck] = useState<{ allowed: boolean; reasons: { code: string; message: string }[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canUse || isApproved) return;
    let alive = true;
    api.get(`/admin/users/${userId}/return-to-customer`)
      .then((r) => { if (alive) setCheck(r.data.data); })
      .catch(() => { if (alive) setCheck(null); });
    return () => { alive = false; };
  }, [userId, canUse, isApproved]);

  // Approved people are handled by hand, so the card is not offered for them at all.
  if (!canUse || isApproved || !check) return null;

  const submit = async () => {
    setError(''); setBusy(true);
    try {
      await api.post(`/admin/users/${userId}/return-to-customer`, { reason: reason.trim() });
      toast.success('Application closed. The account is a customer account again.');
      onDone();
    } catch (e: any) { setError(apiError(e, 'Could not return this account to customer.')); } finally { setBusy(false); }
  };

  return (
    <Card>
      <h3 className="text-sm font-semibold text-gray-700 mb-1">Return to customer</h3>
      <p className="text-xs text-gray-500 mb-3">Closes this application and turns the account back into a customer account. The details on file are kept in the audit log and the person is told. Use it for applications that were started by mistake or are no longer wanted.</p>
      {!check.allowed ? (
        <Alert variant="warning">
          <p className="text-sm font-medium">Not available for this account:</p>
          <ul className="list-disc ml-5 text-sm">{check.reasons.map((r) => <li key={r.code}>{r.message}</li>)}</ul>
        </Alert>
      ) : !open ? (
        <Button variant="secondary" onClick={() => setOpen(true)} data-testid="return-to-customer">Return to customer…</Button>
      ) : (
        <div className="space-y-3">
          {error && <Alert variant="error">{error}</Alert>}
          <label className="block text-sm text-gray-700">Reason (required, saved in the audit log)
            <textarea className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-sm" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={submit}>Confirm: return to customer</Button>
            <Button variant="ghost" disabled={busy} onClick={() => { setOpen(false); setError(''); }}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
};
export default ReturnToCustomer;
