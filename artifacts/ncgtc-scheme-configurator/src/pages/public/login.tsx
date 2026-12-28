import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useRoute } from 'wouter';
import { ArrowLeft, LockKeyhole, ShieldCheck } from 'lucide-react';
import ncgtcLogo from '@/assets/ncgtc-logo.webp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { endStaffSession, startStaffSession } from '@/lib/demo-auth';
import { startMliSession } from '@/lib/mli-auth';
import { startHelpdeskSession } from '@/lib/helpdesk-auth';
import { useStore } from '@/store';
import { useAuth } from '@workspace/replit-auth-web';

type PortalKey = 'mli' | 'ncgtc-staff' | 'it-helpdesk';

const portalCopy: Record<PortalKey, { label: string; title: string; description: string }> = {
  mli: {
    label: 'MLI Login',
    title: 'MLI portal login',
    description: 'Sign in to access participating MLI services and submissions.',
  },
  'ncgtc-staff': {
    label: 'NCGTC Staff Login',
    title: 'NCGTC Staff Login',
    description: 'Sign in to open the NCGTC internal scheme management portal.',
  },
  'it-helpdesk': {
    label: 'IT Helpdesk Login',
    title: 'IT Helpdesk Login',
    description: 'Sign in to manage NCGTC support requests, assignments, and scheme issues.',
  },
};

export default function Login() {
  const [, params] = useRoute('/login/:portal');
  const [, setLocation] = useLocation();
  const { mlis } = useStore();
  const auth = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');
  const [mliRole, setMliRole] = useState<'Creator' | 'Approver'>('Creator');
  const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);
  const [error, setError] = useState(() =>
    new URLSearchParams(window.location.search).get('authError') === 'sign_in_failed'
      ? 'Sign-in could not be completed. Please try again.'
      : '',
  );
  const portalParam = params?.portal;
  const portal = portalParam && portalParam in portalCopy ? portalParam as PortalKey : 'ncgtc-staff';
  const copy = useMemo(() => portalCopy[portal], [portal]);

  useEffect(() => {
    if (portal !== 'ncgtc-staff' || auth.isLoading) return;
    if (auth.user?.isStaff) {
      startStaffSession();
      setLocation('/admin');
    } else {
      endStaffSession();
    }
  }, [auth.isLoading, auth.user, portal, setLocation]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setError('');

    if (portal === 'mli') {
      const mli = mlis.find((item) => item.status === 'active' && item.mliCode === username.trim());
      if (mli && password === '123') {
        startMliSession(mli.id, mliRole);
        setLocation('/mli-portal');
        return;
      }
    }

    if (portal === 'it-helpdesk' && ['helpdesk', 'ithelpdesk'].includes(username.trim().toLowerCase()) && password === '123') {
      startHelpdeskSession(username.trim().toLowerCase());
      setLocation('/it-helpdesk');
      return;
    }

    setError(
      portal === 'mli'
          ? 'MLI access could not be verified. Use an active MLI ID and the demo password shown below.'
          : portal === 'it-helpdesk'
            ? 'Incorrect username or password. Use the demo helpdesk credentials shown below.'
            : 'Incorrect username or password. Use an active MLI ID and the demo password shown below.',
    );
  }

  async function submitStaff(event: FormEvent) {
    event.preventDefault();
    setError('');
    setIsSubmittingStaff(true);
    try {
      await auth.loginWithPassword({ username, password });
      startStaffSession();
      setLocation('/admin');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Staff sign-in failed.');
    } finally {
      setIsSubmittingStaff(false);
    }
  }

  async function setupFirstStaffAccount(event: FormEvent) {
    event.preventDefault();
    setError('');
    setIsSubmittingStaff(true);
    try {
      await auth.bootstrapSuperAdmin({ username, password, displayName, bootstrapToken });
      startStaffSession();
      setLocation('/admin');
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : 'Initial Super Admin setup failed.');
    } finally {
      setIsSubmittingStaff(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#e8f7fd]">
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[380px]">
          <div className="mb-4">
            <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 transition-colors hover:text-primary">
              <ArrowLeft className="h-4 w-4" />Back to NCGTC directory
            </Link>
          </div>
          <div className="border border-slate-200 bg-white px-8 py-8 shadow-sm sm:px-10">
            <div className="flex justify-center">
              <img src={ncgtcLogo} alt="NCGTC Logo" className="h-16 w-auto object-contain" />
            </div>
            <div className="mt-4 text-center">
              <div className="mx-auto flex w-fit items-center gap-1.5 rounded-full bg-primary/5 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary"><ShieldCheck className="h-3.5 w-3.5" />Secure access</div>
              <h1 className="mt-4 text-xl font-semibold text-slate-900">{copy.title}</h1>
              <p className="mt-2 text-xs leading-5 text-slate-500">{copy.description}</p>
            </div>

            {portal === 'ncgtc-staff' ? (
              <div className="mt-7 space-y-4">
                {auth.isLoading ? (
                  <p className="text-center text-sm text-slate-500">Checking your sign-in…</p>
                ) : auth.user?.isStaff ? (
                  <p className="text-center text-sm text-slate-500">Staff access verified. Opening the workspace…</p>
                ) : auth.mode === 'local_roles' && auth.setupRequired && auth.bootstrapEnabled ? (
                  <form onSubmit={setupFirstStaffAccount} className="space-y-4">
                    <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-800">
                      {auth.bootstrapTokenRequired
                        ? 'Create the first Super Admin account. Enter the setup code configured for this preview.'
                        : 'Create the first Super Admin account for this local database.'}
                    </p>
                    {auth.bootstrapTokenRequired && (
                      <label className="block">
                        <span className="text-xs font-medium text-slate-600">Setup code</span>
                        <Input type="password" autoComplete="off" value={bootstrapToken} onChange={(event) => setBootstrapToken(event.target.value)} required className="mt-1.5 h-10" />
                      </label>
                    )}
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Full name</span>
                      <Input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required minLength={2} maxLength={120} className="mt-1.5 h-10" />
                    </label>
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Username</span>
                      <Input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required minLength={3} maxLength={80} className="mt-1.5 h-10" />
                    </label>
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Password</span>
                      <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required minLength={12} maxLength={256} className="mt-1.5 h-10" />
                    </label>
                    {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{error}</p>}
                    <Button type="submit" disabled={isSubmittingStaff} className="h-11 w-full bg-sky-600 text-white hover:bg-sky-700">{isSubmittingStaff ? 'Setting up…' : 'Create Super Admin account'}</Button>
                  </form>
                ) : auth.mode === 'local_roles' && auth.setupRequired ? (
                  <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">Initial account setup is disabled. Add NCGTC_STAFF_BOOTSTRAP_TOKEN to the API environment, restart the server, and reload this page.</p>
                ) : auth.mode === 'local_roles' ? (
                  <form onSubmit={submitStaff} className="space-y-4">
                    <p className="text-xs leading-5 text-slate-500">Use your NCGTC staff account. Super Admin accounts can use AI validation drafting.</p>
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Username</span>
                      <Input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required className="mt-1.5 h-10" />
                    </label>
                    <label className="block">
                      <span className="text-xs font-medium text-slate-600">Password</span>
                      <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required className="mt-1.5 h-10" />
                    </label>
                    {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{error}</p>}
                    <Button type="submit" disabled={isSubmittingStaff} className="h-11 w-full bg-sky-600 text-white hover:bg-sky-700">{isSubmittingStaff ? 'Signing in…' : 'Sign in'}</Button>
                  </form>
                ) : auth.user ? (
                  <div className="space-y-3">
                    <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                      This account is not approved for NCGTC staff access. Share this account ID with an administrator to request access.
                    </p>
                    <p className="break-all rounded-md bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">Account ID: {auth.user.id}</p>
                    <Button type="button" variant="outline" onClick={auth.logout} className="w-full">Sign out</Button>
                  </div>
                ) : (
                  <>
                    {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{error}</p>}
                    <Button type="button" onClick={auth.login} className="h-11 w-full gap-2 rounded-none bg-sky-500 text-white hover:bg-sky-600">
                      <LockKeyhole className="h-4 w-4" />Continue with secure sign-in
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <form onSubmit={submit} className="mt-7 space-y-4">
               {portal === 'mli' && (
                 <label className="block">
                   <span className="text-xs font-medium text-slate-600">Portal role</span>
                   <select value={mliRole} onChange={(event) => setMliRole(event.target.value as 'Creator' | 'Approver')} className="mt-1.5 h-10 w-full border-0 border-b border-slate-300 bg-transparent px-0 text-sm text-slate-800 outline-none focus:border-primary">
                     <option value="Creator">MLI Creator</option>
                     <option value="Approver">MLI Approver</option>
                   </select>
                 </label>
               )}
               <label className="block">
                <span className="text-xs font-medium text-slate-600">Username</span>
                <Input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" className="mt-1.5 h-10 rounded-none border-0 border-b border-slate-300 bg-transparent px-0 shadow-none focus-visible:border-primary focus-visible:ring-0" />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Password</span>
                <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1.5 h-10 rounded-none border-0 border-b border-slate-300 bg-transparent px-0 shadow-none focus-visible:border-primary focus-visible:ring-0" />
              </label>
               {portal === 'mli' && <p className="text-[11px] leading-5 text-slate-500">Demo access: MLI ID <strong className="text-slate-700">{mlis[0]?.mliCode || '1001'}</strong> and password <strong className="text-slate-700">123</strong>.</p>}
                {portal === 'it-helpdesk' && <p className="text-[11px] leading-5 text-slate-500">Demo access: username <strong className="text-slate-700">helpdesk</strong> and password <strong className="text-slate-700">123</strong>.</p>}
              {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">{error}</p>}
              <Button type="submit" className="mt-2 h-11 w-full gap-2 rounded-none bg-sky-500 text-white hover:bg-sky-600"><LockKeyhole className="h-4 w-4" />Sign in</Button>
              </form>
            )}
            {portal !== 'ncgtc-staff' && <button type="button" onClick={() => setError('Please contact the NCGTC helpdesk to reset access.')} className="mt-4 block w-full text-center text-xs text-sky-600 hover:underline">Forgot Password?</button>}
          </div>
          <div className="mt-5 text-center text-[11px] leading-5 text-slate-600">
            <p>Copyright © {new Date().getFullYear()} NCGTC Ltd.</p>
            <p>This demo portal is best viewed in a current browser.</p>
            <p className="mt-1 font-medium">IT Helpdesk · ithelpdesk@ncgtc.in · 0253 6636 594</p>
          </div>
        </div>
      </main>
    </div>
  );
}