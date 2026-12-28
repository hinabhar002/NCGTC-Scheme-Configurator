import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { MLIUser, MLIUserRole } from '@/store/schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { fetchMliApiCredentials, IssuedMliApiCredentials, MliApiCredentialSummary, revokeMliApiCredentials, rotateMliApiCredentials } from '@/data/api-collection';
import { Building2, CheckCircle2, CircleUserRound, Copy, FileCheck2, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2, UserRoundPlus, UserRoundX } from 'lucide-react';
import { useAuth } from '@workspace/replit-auth-web';

const roles: Array<{ value: MLIUserRole; label: string }> = [
  { value: 'Admin', label: 'Admin' },
  { value: 'Maker', label: 'Maker' },
  { value: 'Checker', label: 'Checker (Approver)' },
  { value: 'Auditor', label: 'Auditor' },
  { value: 'Main Auditor', label: 'Main Auditor' },
];

export default function MliManagement() {
  const { mlis, schemes, createMli, updateMliStatus, setMliSchemeAccess, upsertMliUser, removeMliUser, updateMliUserStatus } = useStore();
  const { toast } = useToast();
  const auth = useAuth();
  const [selectedMliId, setSelectedMliId] = useState(mlis[0]?.id ?? '');
  const [isMliDialogOpen, setIsMliDialogOpen] = useState(false);
  const [isUserDialogOpen, setIsUserDialogOpen] = useState(false);
  const [mliForm, setMliForm] = useState({ bankName: '', bankSector: 'Public Sector Bank' });
  const [userForm, setUserForm] = useState({ name: '', email: '', role: 'Maker' as MLIUserRole });
  const [credentialSummaries, setCredentialSummaries] = useState<MliApiCredentialSummary[]>([]);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedMliApiCredentials | null>(null);
  const [isCredentialLoading, setIsCredentialLoading] = useState(false);
  const [credentialAccessDenied, setCredentialAccessDenied] = useState<boolean | null>(null);
  const [credentialLoadError, setCredentialLoadError] = useState('');

  const selectedMli = mlis.find((mli) => mli.id === selectedMliId) ?? mlis[0];
  const activeUsers = useMemo(() => mlis.reduce((total, mli) => total + mli.users.filter((user) => user.status === 'active').length, 0), [mlis]);
  const selectedCredential = credentialSummaries.find((credential) => credential.mliId === selectedMli?.id);

  useEffect(() => {
    if (auth.isLoading) return;
    if (!auth.user?.isStaff) {
      setCredentialAccessDenied(true);
      return;
    }
    fetchMliApiCredentials()
      .then((credentials) => {
        setCredentialSummaries(credentials);
        setCredentialAccessDenied(false);
        setCredentialLoadError('');
      })
      .catch((error: unknown) => {
        setCredentialSummaries([]);
        const message = error instanceof Error ? error.message : 'Could not load MLI credentials.';
        const denied = /:\s*(401|403)$/.test(message);
        setCredentialAccessDenied(denied);
        if (!denied) setCredentialLoadError(message);
      });
  }, [auth.isLoading, auth.user?.isStaff]);

  useEffect(() => {
    setIssuedCredentials(null);
  }, [selectedMliId]);

  const copyCredential = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    toast({ title: `${label} copied`, description: 'Store this credential securely. It will not be shown again after leaving this page.' });
  };

  const rotateCredentials = async () => {
    if (!selectedMli) return;
    if (selectedCredential?.active && !window.confirm(`Rotate ${selectedMli.bankName}'s API credentials? The current secret and token will stop working immediately.`)) return;
    setIsCredentialLoading(true);
    try {
      const issued = await rotateMliApiCredentials(selectedMli.id);
      setIssuedCredentials(issued);
      setCredentialSummaries((previous) => [...previous.filter((item) => item.mliId !== issued.mliId), issued]);
      toast({ title: selectedCredential ? 'MLI credentials rotated' : 'MLI credentials generated', description: 'Copy the secret and bearer token now. They are shown only once.' });
    } catch (error) {
      if (error instanceof Error && /:\s*(401|403)$/.test(error.message)) setCredentialAccessDenied(true);
      toast({ title: 'Could not generate MLI credentials', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setIsCredentialLoading(false);
    }
  };

  const revokeCredentials = async () => {
    if (!selectedMli || !selectedCredential?.active || !window.confirm(`Revoke ${selectedMli.bankName}'s API credentials? Live API requests will stop working.`)) return;
    setIsCredentialLoading(true);
    try {
      const revoked = await revokeMliApiCredentials(selectedMli.id);
      setCredentialSummaries((previous) => [...previous.filter((item) => item.mliId !== revoked.mliId), revoked]);
      setIssuedCredentials(null);
      toast({ title: 'MLI credentials revoked', description: 'Generate a new credential set when this institution is ready.' });
    } catch (error) {
      if (error instanceof Error && /:\s*(401|403)$/.test(error.message)) setCredentialAccessDenied(true);
      toast({ title: 'Could not revoke MLI credentials', description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setIsCredentialLoading(false);
    }
  };

  const saveMli = () => {
    if (!mliForm.bankName.trim() || !mliForm.bankSector.trim()) {
      toast({ title: 'Bank details required', description: 'Enter the MLI name and sector.', variant: 'destructive' });
      return;
    }
    const created = createMli(mliForm);
    setSelectedMliId(created.id);
    setMliForm({ bankName: '', bankSector: 'Public Sector Bank' });
    setIsMliDialogOpen(false);
    toast({ title: 'MLI created', description: `${created.bankName} received unique MLI ID ${created.mliCode}.` });
  };

  const saveUser = () => {
    if (!selectedMli || !userForm.name.trim() || !userForm.email.trim()) {
      toast({ title: 'User details required', description: "Enter the user's name and email.", variant: 'destructive' });
      return;
    }
    const existingAdmin = selectedMli.users.find((user) => user.role === 'Admin' && user.status === 'active');
    if (userForm.role === 'Admin' && existingAdmin) {
      const confirmed = window.confirm(`This MLI already has an active Admin (${existingAdmin.name}). Creating this Admin will deactivate the old Admin and show an audit trail entry. Continue?`);
      if (!confirmed) return;
    }
    const user: MLIUser = {
      id: `mli-user-${Date.now()}`,
      name: userForm.name.trim(),
      email: userForm.email.trim(),
      role: userForm.role,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    const result = upsertMliUser(selectedMli.id, user);
    setUserForm({ name: '', email: '', role: 'Maker' });
    setIsUserDialogOpen(false);
    toast({
      title: 'User created',
      description: result.deactivatedAdmin
        ? `${result.deactivatedAdmin.name} was deactivated because each MLI can have only one active Admin.`
        : `${user.name} was added as ${user.role}.`,
    });
  };

  const removeUser = (user: MLIUser) => {
    if (!selectedMli || !window.confirm(`Remove ${user.name} from ${selectedMli.bankName}?`)) return;
    removeMliUser(selectedMli.id, user.id);
    toast({ title: 'User removed', description: `${user.name} no longer has access to this MLI.` });
  };

  return (
    <AdminLayout>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-primary p-3 text-white"><Building2 className="h-6 w-6" /></div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-foreground">MLI management</h1>
              <p className="mt-1 text-muted-foreground">Manage participating lenders, IDs, registered users, and access roles.</p>
            </div>
          </div>
        </div>
        <Button onClick={() => setIsMliDialogOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Add new MLI</Button>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Metric label="Total MLIs" value={String(mlis.length)} icon={<Building2 className="h-5 w-5" />} />
        <Metric label="Active MLIs" value={String(mlis.filter((mli) => mli.status === 'active').length)} icon={<CheckCircle2 className="h-5 w-5" />} />
        <Metric label="Active users" value={String(activeUsers)} icon={<CircleUserRound className="h-5 w-5" />} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
        <Card className="h-fit">
          <CardHeader className="border-b"><CardTitle className="text-base">All MLIs</CardTitle></CardHeader>
          <CardContent className="space-y-2 p-3">
            {mlis.map((mli) => (
              <button key={mli.id} type="button" onClick={() => setSelectedMliId(mli.id)} className={`w-full rounded-lg border p-3 text-left transition-colors ${selectedMli?.id === mli.id ? 'border-primary bg-primary/5' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div><p className="font-semibold text-slate-900">{mli.bankName}</p><p className="mt-1 text-xs text-slate-500">MLI ID {mli.mliCode} · {mli.bankSector}</p></div>
                  <Badge variant={mli.status === 'active' ? 'success' : 'secondary'}>{mli.status}</Badge>
                </div>
                <p className="mt-2 text-xs text-slate-500">{mli.users.filter((user) => user.status === 'active').length} active users</p>
              </button>
            ))}
          </CardContent>
        </Card>

        {selectedMli ? (
          <Card>
            <CardHeader className="border-b">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><CardTitle>{selectedMli.bankName}</CardTitle><p className="mt-1 text-sm text-slate-500">MLI ID <span className="font-semibold text-slate-800">{selectedMli.mliCode}</span> · {selectedMli.bankSector}</p></div>
                <Button variant="outline" onClick={() => updateMliStatus(selectedMli.id, selectedMli.status === 'active' ? 'inactive' : 'active')}>{selectedMli.status === 'active' ? 'Deactivate MLI' : 'Activate MLI'}</Button>
              </div>
            </CardHeader>
            <CardContent className="p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="font-semibold text-slate-900">Registered users</h2><p className="mt-1 text-sm text-slate-500">Only one active Admin can exist for this MLI.</p></div>
                <Button onClick={() => setIsUserDialogOpen(true)} className="gap-2"><UserRoundPlus className="h-4 w-4" /> Add user</Button>
              </div>
              {selectedMli.users.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed p-10 text-center"><CircleUserRound className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-700">No users registered</p><p className="mt-1 text-sm text-slate-500">Add the MLI Admin first, then create Maker, Checker, and Auditor users.</p></div>
              ) : (
                <div className="overflow-x-auto rounded-xl border">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
                    <tbody className="divide-y">
                      {selectedMli.users.map((user) => (
                        <tr key={user.id}>
                          <td className="px-4 py-4"><p className="font-semibold text-slate-800">{user.name}</p><p className="mt-1 text-xs text-slate-500">{user.email}</p></td>
                          <td className="px-4 py-4"><Badge variant={user.role === 'Admin' ? 'default' : 'outline'}>{roles.find((role) => role.value === user.role)?.label}</Badge></td>
                          <td className="px-4 py-4"><Badge variant={user.status === 'active' ? 'success' : 'secondary'}>{user.status}</Badge></td>
                          <td className="px-4 py-4"><div className="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={() => updateMliUserStatus(selectedMli.id, user.id, user.status === 'active' ? 'inactive' : 'active')}>{user.status === 'active' ? 'Deactivate' : 'Activate'}</Button><Button variant="ghost" size="icon" className="text-destructive" aria-label={`Remove ${user.name}`} onClick={() => removeUser(user)}><Trash2 className="h-4 w-4" /></Button></div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-6 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 p-4 text-sm text-blue-900"><ShieldCheck className="mt-0.5 h-5 w-5 flex-none" /><p>Admin changes are enforced per MLI. If a new Admin is created, the previous active Admin is automatically deactivated after confirmation.</p></div>
               <div className="mt-6 border-t pt-6">
                {credentialAccessDenied === null ? (
                  <p className="text-sm text-slate-500">Checking access to protected MLI credentials…</p>
                ) : credentialAccessDenied ? (
                   <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                     <p className="font-semibold">API credential management requires NCGTC staff sign-in.</p>
                     <p className="mt-1">The rest of the workspace remains open. Sign in only to view, rotate, or revoke MLI API credentials.</p>
                     <Link href="/login/ncgtc-staff" className="mt-3 inline-block font-semibold underline">Sign in to manage credentials</Link>
                   </div>
                ) : credentialLoadError ? (
                  <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{credentialLoadError}</p>
                 ) : (
                   <>
                     <div className="flex flex-wrap items-start justify-between gap-3">
                       <div>
                         <h2 className="flex items-center gap-2 font-semibold text-slate-900"><KeyRound className="h-4 w-4 text-primary" />API credentials</h2>
                         <p className="mt-1 text-sm leading-6 text-slate-500">Generate one API key, secret, and bearer token set for this MLI. Rotating credentials invalidates the previous set immediately.</p>
                       </div>
                       <div className="flex flex-wrap gap-2">
                         <Button variant="outline" onClick={rotateCredentials} disabled={isCredentialLoading} className="gap-2"><RefreshCw className={`h-4 w-4 ${isCredentialLoading ? 'animate-spin' : ''}`} />{selectedCredential?.active ? 'Rotate credentials' : 'Generate credentials'}</Button>
                         {selectedCredential?.active && <Button variant="ghost" onClick={revokeCredentials} disabled={isCredentialLoading} className="text-destructive">Revoke</Button>}
                       </div>
                     </div>
                     {selectedCredential ? (
                       <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                         <div className="flex flex-wrap items-center justify-between gap-2"><Badge variant={selectedCredential.active ? 'success' : 'secondary'}>{selectedCredential.active ? 'Active' : 'Revoked'}</Badge><span className="text-xs text-slate-500">Rotated {new Date(selectedCredential.rotatedAt).toLocaleString()}</span></div>
                         <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs font-semibold uppercase tracking-wider text-slate-500">API key</span><code className="rounded bg-white px-2 py-1 font-mono text-xs text-slate-700">{selectedCredential.apiKey}</code><Button variant="ghost" size="icon" onClick={() => copyCredential('API key', selectedCredential.apiKey)} aria-label="Copy API key"><Copy className="h-3.5 w-3.5" /></Button></div>
                         {issuedCredentials?.mliId === selectedMli?.id && (
                           <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3">
                             <p className="text-xs font-semibold text-amber-900">Copy these values now. The secret and bearer token will not be displayed again.</p>
                             {[['API secret', issuedCredentials.secret], ['Bearer token', issuedCredentials.token]].map(([label, value]) => <div key={label} className="mt-3"><div className="mb-1 flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">{label}</span><Button variant="ghost" size="sm" onClick={() => copyCredential(label, value)} className="h-6 px-2 text-xs text-amber-900"><Copy className="mr-1.5 h-3 w-3" />Copy</Button></div><code className="block break-all rounded bg-white px-2 py-2 font-mono text-[11px] text-slate-800">{value}</code></div>)}
                           </div>
                         )}
                       </div>
                     ) : (
                       <div className="mt-4 rounded-lg border-2 border-dashed p-5 text-sm text-slate-500">No API credentials have been generated for this MLI.</div>
                     )}
                   </>
                 )}
               </div>
               <div className="mt-6 border-t pt-6">
                 <div className="flex flex-wrap items-start justify-between gap-3">
                   <div>
                     <h2 className="flex items-center gap-2 font-semibold text-slate-900"><FileCheck2 className="h-4 w-4 text-primary" />Scheme access</h2>
                     <p className="mt-1 text-sm text-slate-500">Choose which published or draft schemes this MLI can access after login.</p>
                   </div>
                   <Badge variant="outline">{schemes.filter((scheme) => scheme.mlis?.some((mli) => mli.id === selectedMli.id)).length} assigned</Badge>
                 </div>
                 <div className="mt-4 grid gap-3 md:grid-cols-2">
                   {schemes.map((scheme) => {
                     const assigned = scheme.mlis?.some((mli) => mli.id === selectedMli.id) || false;
                     return (
                       <label key={scheme.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${assigned ? 'border-primary bg-primary/5' : 'border-slate-200 hover:border-slate-300'}`}>
                         <input
                           type="checkbox"
                           checked={assigned}
                           onChange={(event) => setMliSchemeAccess(scheme.id, selectedMli.id, event.target.checked)}
                           className="mt-1 h-4 w-4 accent-primary"
                         />
                         <span className="min-w-0">
                           <span className="flex flex-wrap items-center gap-2 font-medium text-slate-800">
                             {scheme.name}
                             <Badge variant={scheme.status === 'published' ? 'success' : 'warning'} className="text-[10px] uppercase">{scheme.status}</Badge>
                           </span>
                           <span className="mt-1 block text-xs text-slate-500">{scheme.code} · {scheme.inputChannels?.filter((channel) => channel.enabled).length || 0} enabled input options</span>
                         </span>
                       </label>
                     );
                   })}
                 </div>
                 {schemes.length === 0 && <p className="mt-4 rounded-lg border-2 border-dashed p-5 text-sm text-slate-500">Create a scheme first, then assign it here.</p>}
               </div>
            </CardContent>
          </Card>
        ) : (
          <Card><CardContent className="p-12 text-center"><UserRoundX className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 font-semibold">Create the first MLI</p></CardContent></Card>
        )}
      </div>

      <Dialog open={isMliDialogOpen} onOpenChange={setIsMliDialogOpen}>
        <DialogContent><DialogHeader><DialogTitle>Add new MLI</DialogTitle></DialogHeader><div className="space-y-4 py-2"><div><Label htmlFor="mli-bank-name">Bank / institution name</Label><Input id="mli-bank-name" value={mliForm.bankName} onChange={(event) => setMliForm((previous) => ({ ...previous, bankName: event.target.value }))} placeholder="e.g. Punjab National Bank" className="mt-1.5" /></div><div><Label htmlFor="mli-sector">Sector</Label><Select value={mliForm.bankSector} onValueChange={(value) => setMliForm((previous) => ({ ...previous, bankSector: value }))}><SelectTrigger id="mli-sector" className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Public Sector Bank">Public Sector Bank</SelectItem><SelectItem value="Private Sector Bank">Private Sector Bank</SelectItem><SelectItem value="Regional Rural Bank">Regional Rural Bank</SelectItem><SelectItem value="NBFC / Financial Institution">NBFC / Financial Institution</SelectItem></SelectContent></Select></div><p className="text-xs text-slate-500">A unique four-digit MLI ID will be generated automatically.</p></div><DialogFooter><Button variant="outline" onClick={() => setIsMliDialogOpen(false)}>Cancel</Button><Button onClick={saveMli}>Create MLI</Button></DialogFooter></DialogContent>
      </Dialog>
      <Dialog open={isUserDialogOpen} onOpenChange={setIsUserDialogOpen}>
        <DialogContent><DialogHeader><DialogTitle>Add user to {selectedMli?.bankName}</DialogTitle></DialogHeader><div className="space-y-4 py-2"><div><Label htmlFor="mli-user-name">Full name</Label><Input id="mli-user-name" value={userForm.name} onChange={(event) => setUserForm((previous) => ({ ...previous, name: event.target.value }))} placeholder="Enter full name" className="mt-1.5" /></div><div><Label htmlFor="mli-user-email">Email</Label><Input id="mli-user-email" type="email" value={userForm.email} onChange={(event) => setUserForm((previous) => ({ ...previous, email: event.target.value }))} placeholder="name@institution.gov.in" className="mt-1.5" /></div><div><Label htmlFor="mli-user-role">Role</Label><Select value={userForm.role} onValueChange={(value: MLIUserRole) => setUserForm((previous) => ({ ...previous, role: value }))}><SelectTrigger id="mli-user-role" className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent>{roles.map((role) => <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>)}</SelectContent></Select></div></div><DialogFooter><Button variant="outline" onClick={() => setIsUserDialogOpen(false)}>Cancel</Button><Button onClick={saveUser}>Create user</Button></DialogFooter></DialogContent>
      </Dialog>
    </AdminLayout>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <Card><CardContent className="flex items-center justify-between p-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-950">{value}</p></div><span className="rounded-lg bg-primary/10 p-2.5 text-primary">{icon}</span></CardContent></Card>;
}