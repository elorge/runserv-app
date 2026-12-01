// Runserv staff: the "ride now, pay later" switch, the Test Bank, and what each bank owes Runserv.
import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Card, Spinner } from '@/components/common';
import { payLaterAdminAPI, apiError, type PayLaterSettings, type PayLaterExposure } from '@/services/api/partnerships';

const naira = (n: number) => `₦${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

const PayLater: React.FC = () => {
  const [settings, setSettings] = useState<PayLaterSettings | null>(null);
  const [banks, setBanks] = useState<PayLaterExposure[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([payLaterAdminAPI.settings(), payLaterAdminAPI.exposure()])
      .then(([s, e]) => { setSettings(s); setBanks(e.banks); })
      .catch((e) => toast.error(apiError(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(apiError(e)); } finally { setBusy(false); }
  };
  const settle = (b: PayLaterExposure) => {
    const ref = window.prompt(`Enter ${b.bank}'s own payment reference (from the bank statement).`);
    if (!ref || ref.trim().length < 4) return toast.error('A bank payment reference (4+ characters) is required.');
    const amt = Number(window.prompt(`Enter the exact amount ${b.bank} paid. It must equal what the ${b.trips} confirmed trips add up to (${naira(b.owed)}).`));
    if (!Number.isFinite(amt) || amt <= 0) return toast.error('Enter the amount the bank paid.');
    run(() => payLaterAdminAPI.settle(b.bankPartnerId, ref.trim(), amt), 'Marked as settled');
  };
  const limits = (b: PayLaterExposure) => {
    const cap = Number(window.prompt(`Exposure cap for ${b.bank}: the most it may owe or hold at once (0 = no pay-later trips).`, String(b.cap)));
    const per = Number(window.prompt('Maximum fare per trip on pay later:', String(b.maxPerTrip)));
    const days = Number(window.prompt('Settlement days: new trips pause when the oldest unpaid trip is older than this:', String(b.settlementDays)));
    if ([cap, per, days].some((x) => !Number.isFinite(x))) return toast.error('Enter numbers only.');
    const ver = (window.prompt('How customers prove they own the account: OTP (bank texts a code to the phone on the account, recommended) or NONE (bank matches behind the scenes):', b.verification) || b.verification).toUpperCase();
    if (ver !== 'OTP' && ver !== 'NONE') return toast.error('Type OTP or NONE.');
    const code = (window.prompt("The bank's 3-digit CBN code. Leave empty to skip the account-number check digit test:", b.nubanBankCode || '') ?? '').trim();
    if (code && !/^\d{3}$/.test(code)) return toast.error('The bank code is 3 digits.');
    run(() => payLaterAdminAPI.setLimits(b.bankPartnerId, cap, per, days, ver as 'OTP' | 'NONE', code), 'Limits saved');
  };

  if (!settings) return <div className="p-8"><Spinner /></div>;
  return (
    <div className="space-y-6 p-6">
      <div><h1 className="text-2xl font-bold">Ride now, pay later</h1>
        <p className="text-sm text-gray-500">The bank is the lender. Runserv only asks the bank to hold the fare, then confirms or releases it.</p></div>

      <Card><div className="flex items-center justify-between gap-4 p-4">
        <div><div className="font-semibold">Pay later for customers</div>
          <div className="text-sm text-gray-500">{settings.enabled ? 'On: eligible customers see bank offers and can choose Pay later when booking.' : 'Off: customers see no pay-later offers and cannot book with it. Trips already booked finish normally.'}</div></div>
        <Button disabled={busy} onClick={() => run(() => payLaterAdminAPI.setEnabled(!settings.enabled), settings.enabled ? 'Pay later switched off' : 'Pay later switched on')}>
          {settings.enabled ? 'Switch off' : 'Switch on'}</Button>
      </div></Card>

      <Card><div className="space-y-2 p-4">
        <div className="font-semibold">Test Bank (simulation)</div>
        <p className="text-sm text-gray-500">A fake lender for testing the whole flow with no real money. Test with plus-addressed emails: <code>+decline</code> is refused, <code>+limited</code> gets a ₦10,000 limit, <code>+error</code> acts like the bank is down. Everyone else gets ₦50,000.</p>
        <div className="flex gap-2">
          {!settings.testBank.exists && <Button disabled={busy} onClick={() => run(() => payLaterAdminAPI.testBank(true), 'Test Bank created and active')}>Create and activate Test Bank</Button>}
          {settings.testBank.exists && <Button disabled={busy} onClick={() => run(() => payLaterAdminAPI.testBank(!settings.testBank.active), settings.testBank.active ? 'Test Bank paused' : 'Test Bank activated')}>{settings.testBank.active ? 'Pause Test Bank' : 'Activate Test Bank'}</Button>}
          <span className="self-center text-sm text-gray-500">{settings.testBank.exists ? (settings.testBank.active ? 'Active: customers can see it' : 'Paused: hidden from customers') : 'Not created yet'}</span>
        </div>
      </div></Card>

      <Card><div className="p-4">
        <div className="mb-2 font-semibold">What each bank owes Runserv</div>
        {banks.length === 0 ? <p className="text-sm text-gray-500">No pay-later trips yet.</p> : (
          <table className="w-full text-sm"><thead><tr className="text-left text-gray-500"><th>Bank</th><th>Held now</th><th>Owed (trips)</th><th>Cap used</th><th>Oldest unpaid</th><th>Needs review</th><th>Settled</th><th /></tr></thead><tbody>
            {banks.map((b) => (<tr key={b.bankPartnerId} className="border-t">
              <td className="py-2">{b.bank}{b.isTest ? ' (test)' : ''}{b.paused && <span className="ml-2 rounded bg-red-100 px-2 text-xs font-semibold text-red-700">PAUSED: {b.paused === 'NO_CAP' ? 'set a cap' : b.paused === 'OVERDUE' ? 'overdue' : 'cap reached'}</span>}</td>
              <td>{naira(b.reserved)}</td><td>{naira(b.owed)} ({b.trips})</td>
              <td>{b.utilisation === null ? 'no cap' : `${Math.round(b.utilisation * 100)}% of ${naira(b.cap)}`}</td><td className={b.overdue ? 'font-semibold text-red-600' : ''}>{b.oldestDays} d (limit {b.settlementDays})</td>
              <td>{b.review + b.shortfalls > 0 ? <span className="font-semibold text-red-600">{b.review + b.shortfalls}</span> : 0}</td><td>{naira(b.settled)}</td>
              <td className="space-x-2 text-right"><Button disabled={busy} onClick={() => limits(b)}>Limits</Button>{b.owed > 0 && <Button disabled={busy} onClick={() => settle(b)}>Mark paid</Button>}</td></tr>))}
          </tbody></table>)}
      </div></Card>
    </div>
  );
};
export default PayLater;
