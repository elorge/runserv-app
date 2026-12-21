// Users page: ask everyone whose phone number is not verified to verify it. Works only while SMS is on.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Phone } from 'lucide-react';
import { Button, Card } from '@/components/common';
import { phoneReminderAPI, PhoneReminderSummary } from '@/services/api/users';

const PhoneReminderCard: React.FC = () => {
  const [s, setS] = useState<PhoneReminderSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { phoneReminderAPI.summary().then(setS).catch(() => setS(null)); }, []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;

  const cooling = !!s.nextAllowedAt && new Date(s.nextAllowedAt) > new Date();
  const send = async () => {
    if (!window.confirm(`Send "Verify your phone number" to ${s.unverified.toLocaleString()} people now? They get a notification and a push message.`)) return;
    setBusy(true);
    try { const r = await phoneReminderAPI.remind(); toast.success(`Reminder sent to ${r.sent.toLocaleString()} people`); load(); }
    catch (e: any) { toast.error(e?.response?.data?.message || 'Could not send the reminder'); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <div className="flex items-center justify-between flex-wrap gap-3 p-4">
        <div className="flex items-start gap-3">
          <Phone className="h-5 w-5 mt-0.5 text-blue-600" />
          <div>
            <p className="font-medium text-gray-900">{s.unverified.toLocaleString()} people have not verified their phone number</p>
            <p className="text-sm text-gray-500">{s.withPhone.toLocaleString()} gave a number that is not verified · {s.withoutPhone.toLocaleString()} have none.
              {!s.smsOn && ' SMS is off, so verification is switched off for now.'}
              {s.lastSentAt && ` Last reminder: ${new Date(s.lastSentAt).toLocaleString()} (${s.lastCount.toLocaleString()} people).`}</p>
          </div>
        </div>
        <Button onClick={send} disabled={busy || !s.smsOn || s.unverified === 0 || cooling}>
          {cooling ? 'Sent in the last 24 h' : busy ? 'Sending…' : 'Ask them to verify'}
        </Button>
      </div>
    </Card>
  );
};
export default PhoneReminderCard;
