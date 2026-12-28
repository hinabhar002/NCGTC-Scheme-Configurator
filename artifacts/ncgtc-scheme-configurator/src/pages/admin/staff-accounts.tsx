import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useAuth } from '@workspace/replit-auth-web';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AdminLayout } from '@/components/layouts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type StaffRole = 'super_admin' | 'staff';

interface StaffAccount {
  id: string;
  username: string;
  displayName: string;
  role: StaffRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

async function readError(response: Response, fallback: string): Promise<string> {
  const result = await response.json().catch(() => ({})) as { error?: string };
  return result.error || fallback;
}

export default function StaffAccountsPage() {
  const auth = useAuth();
  const [, setLocation] = useLocation();
  const [accounts, setAccounts] = useState<StaffAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ username: '', displayName: '', password: '', role: 'staff' as StaffRole });
  const [passwordTarget, setPasswordTarget] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const loadAccounts = useCallback(async () => {
    const response = await fetch('/api/staff-auth/accounts', { credentials: 'include' });
    if (!response.ok) throw new Error(await readError(response, 'Could not load staff accounts.'));
    const result = await response.json() as { accounts: StaffAccount[] };
    setAccounts(result.accounts);
  }, []);

  useEffect(() => {
    let mounted = true;
    void loadAccounts()
      .catch((loadError: unknown) => {
        if (mounted) setError(loadError instanceof Error ? loadError.message : 'Could not load staff accounts.');
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => { mounted = false; };
  }, [loadAccounts]);

  useEffect(() => {
    if (!auth.isLoading && !auth.user?.isSuperAdmin) {
      setLocation('/admin');
    }
  }, [auth.isLoading, auth.user, setLocation]);

  async function createAccount(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    setIsSaving(true);
    try {
      const response = await fetch('/api/staff-auth/accounts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!response.ok) throw new Error(await readError(response, 'Could not create the staff account.'));
      setForm({ username: '', displayName: '', password: '', role: 'staff' });
      await loadAccounts();
      setNotice('Staff account created.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not create the staff account.');
    } finally {
      setIsSaving(false);
    }
  }

  async function updateAccount(id: string, change: { role?: StaffRole; isActive?: boolean; password?: string }) {
    setError('');
    setNotice('');
    setIsSaving(true);
    try {
      const response = await fetch(`/api/staff-auth/accounts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(change),
      });
      if (!response.ok) throw new Error(await readError(response, 'Could not update the staff account.'));
      setPasswordTarget(null);
      setNewPassword('');
      await loadAccounts();
      setNotice('Staff account updated.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update the staff account.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <AdminLayout>
    <div className="mx-auto max-w-5xl space-y-6">
      {!auth.isLoading && !auth.user?.isSuperAdmin ? (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">A signed-in Super Admin is required to manage accounts. <Link href="/login/ncgtc-staff" className="font-semibold underline">Sign in</Link></p>
      ) : (
      <>
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Access control</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Staff accounts</h1>
        <p className="mt-2 text-sm text-slate-600">Manage local and preview staff accounts used only for protected MLI API credential management. The NCGTC workspace itself is open without sign-in.</p>
      </header>

      {error && <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900">Add a staff account</h2>
        <form onSubmit={createAccount} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="staff-account-name">Full name</Label>
            <Input id="staff-account-name" className="mt-1.5" required minLength={2} maxLength={120} value={form.displayName} onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))} />
          </div>
          <div>
            <Label htmlFor="staff-account-username">Username</Label>
            <Input id="staff-account-username" className="mt-1.5" required minLength={3} maxLength={80} autoComplete="off" value={form.username} onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))} />
          </div>
          <div>
            <Label htmlFor="staff-account-password">Temporary password</Label>
            <Input id="staff-account-password" type="password" className="mt-1.5" required minLength={12} maxLength={256} autoComplete="new-password" value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} />
            <p className="mt-1 text-xs text-slate-500">Use at least 12 characters. Give the password to the account holder securely.</p>
          </div>
          <div>
            <Label>Role</Label>
            <Select value={form.role} onValueChange={(role: StaffRole) => setForm((current) => ({ ...current, role }))}>
              <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="staff">Staff</SelectItem>
                <SelectItem value="super_admin">Super Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Create account'}</Button>
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b px-5 py-4">
          <h2 className="font-semibold text-slate-900">Existing accounts</h2>
        </div>
        {isLoading ? (
          <p className="px-5 py-8 text-sm text-slate-500">Loading accounts…</p>
        ) : accounts.length === 0 ? (
          <p className="px-5 py-8 text-sm text-slate-500">No staff accounts exist yet.</p>
        ) : (
          <div className="divide-y">
            {accounts.map((account) => (
              <div key={account.id} className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_150px_120px_auto] md:items-center">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{account.displayName}</p>
                  <p className="truncate text-sm text-slate-500">{account.username}</p>
                  <p className="mt-1 text-xs text-slate-500">Last sign-in: {account.lastLoginAt ? new Date(account.lastLoginAt).toLocaleString('en-IN') : 'Never'}</p>
                </div>
                <Select value={account.role} onValueChange={(role: StaffRole) => void updateAccount(account.id, { role })} disabled={isSaving}>
                  <SelectTrigger aria-label={`Role for ${account.username}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="staff">Staff</SelectItem>
                    <SelectItem value="super_admin">Super Admin</SelectItem>
                  </SelectContent>
                </Select>
                <span className={`text-sm font-medium ${account.isActive ? 'text-emerald-700' : 'text-slate-500'}`}>{account.isActive ? 'Active' : 'Disabled'}</span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={() => void updateAccount(account.id, { isActive: !account.isActive })}>
                    {account.isActive ? 'Disable' : 'Enable'}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" disabled={isSaving} onClick={() => { setPasswordTarget(passwordTarget === account.id ? null : account.id); setNewPassword(''); }}>
                    Reset password
                  </Button>
                </div>
                {passwordTarget === account.id && (
                  <form className="flex gap-2 md:col-span-4" onSubmit={(event) => { event.preventDefault(); void updateAccount(account.id, { password: newPassword }); }}>
                    <Input type="password" required minLength={12} maxLength={256} autoComplete="new-password" aria-label={`New password for ${account.username}`} placeholder="New password, at least 12 characters" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                    <Button type="submit" size="sm" disabled={isSaving}>Save</Button>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      </>
      )}
    </div>
    </AdminLayout>
  );
}
