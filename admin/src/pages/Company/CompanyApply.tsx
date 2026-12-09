// Public screen: a company registers for a Runserv company account.
// Step 1 creates (or signs in to) the owner's customer login with a work email and password. Google is deliberately not offered:
// a company owner should be reachable at a work address. Step 2 sends the business details. Runserv then reviews the company.
// The token is held in this component only; nothing is stored as a portal session until the company is approved and the owner signs in.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Input } from '@/components/common';
import { authAPI } from '@/services/api/auth';
import { companyAPI } from '@/services/api/company';
import { apiError } from '@/services/api/partnerships';
import logo from '@/assets/images/runserv.png';

type Step = 'account' | 'details' | 'done';

const CompanyApply: React.FC = () => {
  const [step, setStep] = useState<Step>('account');
  const [mode, setMode] = useState<'create' | 'signin'>('create');
  const [session, setSession] = useState<{ user: any; token: string } | null>(null);
  const [acct, setAcct] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [f, setF] = useState({ name: '', rcNumber: '', email: '', phone: '', address: '', billingEmail: '' });
  const [error, setError] = useState(''); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const setA = (k: keyof typeof acct) => (e: React.ChangeEvent<HTMLInputElement>) => setAcct({ ...acct, [k]: e.target.value });
  const setD = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const accept = (user: any, token: string) => {
    if (user.role === 'DRIVER' || user.role === 'DELIVERY_PARTNER') { setError('This email is registered as a driver or courier, so it cannot also own a company account. Use a work email that is not used for driving.'); return; }
    if (user.role !== 'CUSTOMER') { setError('Runserv staff accounts cannot register a company. Use a customer account.'); return; }
    setSession({ user, token });
    setF((x) => ({ ...x, email: user.email ?? '', phone: user.phone ?? '' }));
    setStep('details');
  };

  const signInWith = async (email: string, password: string) => {
    const r: any = await authAPI.login(email.trim(), password);
    if (r.requiresOtp || r.mfaRequired || !r.data?.user) { setError('This account needs extra verification and cannot be used to apply. Use a regular customer account.'); return; }
    accept(r.data.user, r.data.token);
  };

  const submitAccount = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setNote(''); setBusy(true);
    try {
      if (mode === 'create') {
        await authAPI.register({ firstName: acct.firstName.trim(), lastName: acct.lastName.trim(), email: acct.email.trim(), phone: acct.phone.trim(), password: acct.password });
        try { await signInWith(acct.email, acct.password); }
        catch (err: any) {
          // Some setups ask for the email to be verified before the first sign-in.
          setMode('signin');
          setNote('Account created. If we sent you a verification email, confirm it, then sign in here to continue.');
          setError(apiError(err, ''));
        }
      } else {
        await signInWith(acct.email, acct.password);
      }
    } catch (err: any) { setError(apiError(err, mode === 'create' ? 'Could not create the account.' : 'Could not sign in. Check your email and password.')); } finally { setBusy(false); }
  };

  const submitDetails = async (e: React.FormEvent) => {
    e.preventDefault(); if (!session) return; setError(''); setBusy(true);
    try {
      const body: Record<string, string> = {};
      for (const [k, v] of Object.entries(f)) if (v.trim()) body[k] = v.trim();
      await companyAPI.apply(body as any, session.token);
      setStep('done');
    } catch (err: any) { setError(apiError(err, 'Could not send your application.')); } finally { setBusy(false); }
  };

  const okAcct = acct.email.includes('@') && acct.password.length >= 8 && (mode === 'signin' || (acct.firstName.trim() && acct.lastName.trim() && acct.phone.trim()));
  const okDetails = f.name.trim() && f.email.includes('@') && f.phone.trim();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="max-w-lg w-full">
        <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-primary-500 via-primary-400 to-blue-500" />
          <div className="p-8">
            <div className="text-center mb-6">
              <img src={logo} alt="Runserv" className="h-14 w-auto mx-auto mb-3" />
              <h1 className="text-2xl font-bold text-gray-900">Register your company</h1>
              <p className="text-sm text-gray-500 mt-1">Move staff and parcels on one monthly invoice. Runserv reviews every company before it goes live.</p>
            </div>

            {step === 'done' ? (
              <div className="space-y-4 text-center" data-testid="company-apply-done">
                <h2 className="text-lg font-semibold text-gray-900">Application received</h2>
                <p className="text-sm text-gray-600">Runserv is reviewing your company. We will contact you at {f.email}, and you will see a notification in the Runserv app as soon as it is approved. After that, sign in to the company portal with the email and password you just used.</p>
                <Link to="/login" className="inline-block text-primary-600 hover:text-primary-700 font-medium text-sm">Go to sign in</Link>
              </div>
            ) : step === 'details' ? (
              <form onSubmit={submitDetails} className="space-y-4">
                {error && <Alert variant="error">{error}</Alert>}
                <Input label="Registered company name" value={f.name} onChange={setD('name')} required />
                <Input label="RC number (optional, helps review)" value={f.rcNumber} onChange={setD('rcNumber')} />
                <Input label="Company email" type="email" value={f.email} onChange={setD('email')} required />
                <Input label="Company phone" value={f.phone} onChange={setD('phone')} required />
                <Input label="Address (optional)" value={f.address} onChange={setD('address')} />
                <Input label="Billing email (optional, if different)" type="email" value={f.billingEmail} onChange={setD('billingEmail')} />
                <Button type="submit" loading={busy} disabled={!okDetails} className="w-full">Send application</Button>
              </form>
            ) : (
              <form onSubmit={submitAccount} className="space-y-4">
                {error && <Alert variant="error">{error}</Alert>}
                {note && <Alert variant="info">{note}</Alert>}
                <p className="text-sm text-gray-600">{mode === 'create' ? 'First, create the login for the person who will manage the company account. Use a work email.' : 'Sign in with the Runserv account that will manage the company.'}</p>
                {mode === 'create' && (<>
                  <div className="grid grid-cols-2 gap-3">
                    <Input label="First name" value={acct.firstName} onChange={setA('firstName')} required />
                    <Input label="Last name" value={acct.lastName} onChange={setA('lastName')} required />
                  </div>
                  <Input label="Phone" value={acct.phone} onChange={setA('phone')} placeholder="08012345678" required />
                </>)}
                <Input label="Work email" type="email" value={acct.email} onChange={setA('email')} required />
                <Input label="Password" type="password" value={acct.password} onChange={setA('password')} required />
                {mode === 'create' && <p className="text-xs text-gray-500 -mt-2">At least 8 characters.</p>}
                <Button type="submit" loading={busy} disabled={!okAcct} className="w-full">Continue</Button>
                <p className="text-center text-sm text-gray-500">
                  {mode === 'create' ? 'Already have a Runserv account?' : 'New to Runserv?'}{' '}
                  <button type="button" className="text-primary-600 hover:text-primary-700 font-medium" onClick={() => { setMode(mode === 'create' ? 'signin' : 'create'); setError(''); setNote(''); }}>
                    {mode === 'create' ? 'Sign in' : 'Create an account'}
                  </button>
                </p>
              </form>
            )}
            {step !== 'done' && <div className="mt-6 text-center"><Link to="/login" className="text-sm text-primary-600 hover:text-primary-700 font-medium">Back to sign in</Link></div>}
          </div>
        </div>
      </div>
    </div>
  );
};
export default CompanyApply;
