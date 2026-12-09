// Public screen: a Runserv customer applies for a Fleet Partner account.
// The person signs in with their existing Runserv account; the token is held in this component only
// (nothing is stored as a signed-in portal session until the application is submitted).
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Alert, Button, Input } from '@/components/common';
import { authAPI } from '@/services/api/auth';
import { fleetPortalAPI, apiError } from '@/services/api/fleetPortal';
import { useAuthStore } from '@/store/authStore';
import GoogleSignIn from '@/pages/Auth/GoogleSignIn';
import logo from '@/assets/images/runserv.png';

const FleetApply: React.FC = () => {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const [session, setSession] = useState<{ user: any; token: string } | null>(null);
  const [cred, setCred] = useState({ email: '', password: '' });
  const [f, setF] = useState({ legalName: '', tradingName: '', rcNumber: '', taxId: '', email: '', phone: '', address: '' });
  const [earner, setEarner] = useState<{ user: any; token: string } | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const accept = async (user: any, token: string) => {
    if (user.role === 'DRIVER' || user.role === 'DELIVERY_PARTNER') { setEarner({ user, token }); setError(`This email has applied to ${user.role === 'DRIVER' ? 'drive' : 'deliver'} on Runserv (even if the application is still pending), so it cannot also open a fleet account. Apply with a different email, or contact support if you want to switch.`); return; }
    if (user.role !== 'CUSTOMER') { setError('Runserv staff accounts cannot open a fleet account. Use a customer account.'); return; }
    // Someone who already has a fleet should not fill the form again.
    try { const p = await fleetPortalAPI.profile(token); if (p?.fleetPartner?.id) { login({ ...user, fleet: { id: p.fleetPartner.id, name: p.fleetPartner.tradingName || p.fleetPartner.legalName, status: p.fleetPartner.status, verificationStatus: p.fleetPartner.verificationStatus, role: p.role, permissions: p.permissions } }, token); navigate('/'); return; } } catch { /* no fleet yet: carry on */ }
    setSession({ user, token });
    setF((x) => ({ ...x, email: user.email ?? '', phone: user.phone ?? '' }));
  };

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setEarner(null); setBusy(true);
    try {
      const r: any = await authAPI.login(cred.email.trim(), cred.password);
      if (r.requiresOtp) { setError('This account uses a verification code. Use Continue with Google, or turn that off in the Runserv app first.'); return; }
      if (r.mfaRequired || !r.data?.user) { setError('This account needs extra verification and cannot be used to apply. Use a regular customer account.'); return; }
      await accept(r.data.user, r.data.token);
    } catch (err: any) { setError(apiError(err, 'Could not sign in. Check your email and password.')); } finally { setBusy(false); }
  };

  const googleIn = async (idToken: string) => {
    setError(''); setEarner(null); setBusy(true);
    try {
      const r: any = await authAPI.google(idToken);
      if (r.mfaRequired || !r.data?.user) { setError('This account needs extra verification and cannot be used to apply. Use a regular customer account.'); return; }
      await accept(r.data.user, r.data.token);
    } catch (err: any) { setError(apiError(err, 'Google sign-in failed. Please try again.')); } finally { setBusy(false); }
  };

  const withdraw = async () => {
    if (!earner) return;
    if (!window.confirm('Withdraw your driver or courier application and use this email for a fleet account instead? You can apply to drive again later from the Runserv app.')) return;
    setBusy(true); setError('');
    try {
      await authAPI.withdrawEarnerApplication(earner.token);
      const { user, token } = earner; setEarner(null);
      await accept({ ...user, role: 'CUSTOMER' }, token);
      toast.success('Application withdrawn. You can now apply for a fleet account.');
    } catch (err: any) { setError(apiError(err, 'Could not withdraw the application. Please contact support.')); } finally { setBusy(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!session) return; setError(''); setBusy(true);
    try {
      const body: Record<string, string> = {};
      for (const [k, v] of Object.entries(f)) if (v.trim()) body[k] = v.trim();
      await fleetPortalAPI.apply(body as any, session.token);
      const p = await fleetPortalAPI.profile(session.token);
      login({ ...session.user, fleet: { id: p.fleetPartner.id, name: p.fleetPartner.tradingName || p.fleetPartner.legalName, status: p.fleetPartner.status, verificationStatus: p.fleetPartner.verificationStatus, role: p.role, permissions: p.permissions } }, session.token);
      toast.success('Application sent. Runserv will review it.'); navigate('/');
    } catch (err: any) { setError(apiError(err, 'Could not send your application')); } finally { setBusy(false); }
  };

  const ok = f.legalName.trim() && f.email.includes('@') && f.phone.trim();
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="max-w-lg w-full">
        <div className="bg-white rounded-2xl shadow-2xl overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-primary-500 via-primary-400 to-blue-500" />
          <div className="p-8">
            <div className="text-center mb-6"><img src={logo} alt="Runserv" className="h-14 w-auto mx-auto mb-3" /><h1 className="text-2xl font-bold text-gray-900">Apply for a fleet partner account</h1>
              <p className="text-sm text-gray-500 mt-1">Run cars, motorcycles or vans on Runserv with your own drivers.</p></div>
            {error && <Alert variant="error" className="mb-4">{error}</Alert>}
            {!session ? (
              <form onSubmit={signIn} className="space-y-4" data-testid="apply-signin">
                <p className="text-sm text-gray-600">Sign in with your Runserv account, or continue with Google (a new Google account is created as a customer account).</p>
                <Input label="Email" type="email" value={cred.email} onChange={(e) => setCred({ ...cred, email: e.target.value })} required />
                <Input label="Password" type="password" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} required />
                <Button type="submit" loading={busy} className="w-full">Continue</Button>
                {earner && <Button type="button" variant="secondary" loading={busy} onClick={withdraw} className="w-full" data-testid="withdraw-earner">Withdraw my driver or courier application</Button>}
                <GoogleSignIn onCredential={googleIn} />
              </form>
            ) : (
              <form onSubmit={submit} className="space-y-4" data-testid="apply-form">
                <Input label="Registered business name" value={f.legalName} onChange={set('legalName')} required />
                <Input label="Trading name (optional)" value={f.tradingName} onChange={set('tradingName')} />
                <div className="grid grid-cols-2 gap-3">
                  <Input label="RC number (CAC)" value={f.rcNumber} onChange={set('rcNumber')} />
                  <Input label="Tax ID (TIN)" value={f.taxId} onChange={set('taxId')} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Input label="Business email" type="email" value={f.email} onChange={set('email')} required />
                  <Input label="Phone" value={f.phone} onChange={set('phone')} required />
                </div>
                <Input label="Business address" value={f.address} onChange={set('address')} />
                <p className="text-xs text-gray-500">You become the owner of the account. Runserv reviews your business, then you add vehicles and documents, and drivers who are already approved on Runserv. No vehicle takes jobs until Runserv approves it.</p>
                <Button type="submit" loading={busy} disabled={!ok} className="w-full">Send application</Button>
              </form>)}
            <p className="text-center mt-6 text-sm"><Link to="/login" className="text-primary-600 hover:text-primary-700 font-medium">Back to sign in</Link></p>
          </div>
        </div>
      </div>
    </div>
  );
};
export default FleetApply;
