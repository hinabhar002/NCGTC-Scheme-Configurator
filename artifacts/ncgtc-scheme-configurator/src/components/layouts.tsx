import { Link, useLocation } from 'wouter';
import { ReactNode, useEffect, useState } from 'react';
import { Shield, FileText, Settings, BookOpen, BadgeIndianRupee, ShieldAlert, SlidersHorizontal, FileCheck2, RefreshCcw, TrendingUp, Plus, GraduationCap, Library, ClipboardCheck, Code2, Building2, Database, ChevronDown, LogIn, LogOut } from 'lucide-react';
import ncgtcLogo from '@/assets/ncgtc-logo.webp';
import { endStaffSession, startStaffSession } from '@/lib/demo-auth';
import { endHelpdeskSession, getHelpdeskSession } from '@/lib/helpdesk-auth';
import { useAuth } from '@workspace/replit-auth-web';

function LoginMenu() {
  const [open, setOpen] = useState(false);
  const options = [
    { href: '/login/mli', label: 'MLI Login' },
    { href: '/login/ncgtc-staff', label: 'NCGTC Staff Login' },
    { href: '/login/it-helpdesk', label: 'IT Helpdesk Login' },
  ];

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((current) => !current)} className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-amber-600" aria-expanded={open}>
        <LogIn className="h-4 w-4" />Login<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {options.map((option) => <Link key={option.href} href={option.href} onClick={() => setOpen(false)} className="block px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-primary">{option.label}</Link>)}
        </div>
      )}
    </div>
  );
}

export function PublicLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background">
      <header className="sticky top-0 z-50 w-full border-b bg-white shadow-sm">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <img src={ncgtcLogo} alt="NCGTC Logo" className="h-10" />
            <div className="hidden sm:flex flex-col">
              <span className="text-sm font-bold text-primary leading-tight">NCGTC</span>
              <span className="text-[10px] text-muted-foreground leading-tight tracking-wider uppercase">Scheme Directory</span>
            </div>
          </Link>
          <nav className="flex items-center gap-6">
            <Link href="/" className={`text-sm font-medium transition-colors hover:text-primary ${location === '/' ? 'text-primary' : 'text-muted-foreground'}`}>
              Directory
            </Link>
            <LoginMenu />
          </nav>
        </div>
      </header>
      <main className="flex-1 w-full">
        {children}
      </main>
      <footer className="border-t bg-white py-8 mt-12">
        <div className="container mx-auto px-4 text-center text-sm text-muted-foreground">
          <p>© {new Date().getFullYear()} National Credit Guarantee Trustee Company Ltd. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

export function AdminLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [, setLocation] = useLocation();
  const auth = useAuth();
  useEffect(() => {
    if (auth.isLoading) return;
    if (!auth.user?.isStaff) {
      endStaffSession();
      setLocation('/login/ncgtc-staff');
    } else {
      startStaffSession();
    }
  }, [auth.isLoading, auth.user, setLocation]);

  const navItems = [
    { href: '/admin', label: 'Scheme catalogue', icon: BookOpen },
    { href: '/admin/new', label: 'New CG scheme', icon: Plus },
    { href: '/admin/el-generator', label: 'NCGTC Scheme Generator', icon: GraduationCap },
    { href: '/admin/template-library', label: 'Scheme templates & changes', icon: Library },
    { href: '/admin/mli-management', label: 'MLI management', icon: Building2 },
    { href: '/admin/master-data', label: 'Master data', icon: Database },
    { href: '/admin/disbursement', label: 'Disbursement', icon: BadgeIndianRupee },
    { href: '/admin/npa-marking', label: 'NPA marking', icon: ShieldAlert },
    { href: '/admin/npa-standardization', label: 'NPA standardization', icon: SlidersHorizontal },
    { href: '/admin/claims', label: 'Claims', icon: FileCheck2 },
    { href: '/admin/recovery', label: 'Recovery / refund', icon: RefreshCcw },
    { href: '/admin/reports', label: 'Reports', icon: TrendingUp },
    { href: '/admin/submissions', label: 'Configured submissions', icon: ClipboardCheck },
    { href: '/admin/api-collection', label: 'API collection', icon: Code2 },
    ...(auth.user?.isSuperAdmin ? [{ href: '/admin/staff-accounts', label: 'Staff accounts', icon: Settings }] : []),
  ];

  if (auth.isLoading || !auth.user?.isStaff) return null;

  return (
    <div className="min-h-[100dvh] flex bg-muted/30">
      {/* Sidebar */}
      <aside className="w-64 border-r bg-white flex-shrink-0 hidden md:flex flex-col">
        <div className="h-16 border-b flex items-center px-6">
          <Link href="/" className="flex items-center gap-3">
            <img src={ncgtcLogo} alt="NCGTC Logo" className="h-8" />
            <span className="text-xs font-bold text-primary leading-tight">Workspace</span>
          </Link>
        </div>
        <nav className="flex-1 px-4 py-6 space-y-1">
          {navItems.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                location === item.href
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <item.icon className="w-4 h-4" />
              {item.label}
            </Link>
          ))}
        </nav>
         <div className="p-4 border-t">
          <div className="flex items-center gap-3 px-3 py-2">
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-xs">
              {(auth.user?.firstName || auth.user?.email || 'NC').slice(0, 2).toUpperCase()}
            </div>
            <div className="flex flex-col">
              <span className="max-w-36 truncate text-sm font-medium">{auth.user?.firstName || auth.user?.email || 'NCGTC Staff'}</span>
              <span className="text-xs text-muted-foreground">{auth.user?.isSuperAdmin ? 'Super Admin' : 'Staff'}</span>
            </div>
          </div>
            <button type="button" onClick={() => { endStaffSession(); void auth.logout(); }} className="mt-2 flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive"><LogOut className="h-3.5 w-3.5" />Sign out</button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b bg-white flex items-center justify-between px-6 md:hidden">
          <Link href="/admin" className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary" />
            <span className="font-bold text-primary">Admin</span>
          </Link>
        </header>
        <main className="flex-1 p-6 lg:p-8 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export function HelpdeskLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [, setLocation] = useLocation();
  const [session, setSession] = useState(getHelpdeskSession);

  useEffect(() => {
    const current = getHelpdeskSession();
    if (current) setSession(current);
    else setLocation('/login/it-helpdesk');
  }, [setLocation]);

  const navItems = [
    { href: '/it-helpdesk', label: 'Ticket workspace', icon: FileText },
    { href: '/it-helpdesk?view=mine', label: 'My assigned tickets', icon: ClipboardCheck },
  ];

  if (!session) return null;

  return (
    <div className="min-h-[100dvh] bg-[#f4f7fa]">
      <header className="border-b border-slate-200 bg-[#13283d] text-white">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between px-5 lg:px-8">
          <Link href="/it-helpdesk" className="flex items-center gap-3">
            <img src={ncgtcLogo} alt="NCGTC" className="h-9 w-auto rounded bg-white p-1" />
            <div><p className="text-sm font-bold tracking-wide">NCGTC IT Helpdesk</p><p className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Support operations</p></div>
          </Link>
          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block"><p className="text-xs font-semibold">{session.displayName}</p><p className="text-[10px] text-slate-400">Helpdesk operator</p></div>
            <button type="button" onClick={() => { endHelpdeskSession(); setSession(null); setLocation('/login/it-helpdesk'); }} className="inline-flex items-center gap-2 rounded-md border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"><LogOut className="h-3.5 w-3.5" />Sign out</button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-[1500px]">
        <aside className="hidden min-h-[calc(100dvh-4rem)] w-64 border-r border-slate-200 bg-white p-4 md:block">
          <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Helpdesk</p>
          <nav className="mt-2 space-y-1">
            {navItems.map((item) => <Link key={item.href} href={item.href} className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${location === item.href ? 'bg-sky-50 text-sky-700' : 'text-slate-600 hover:bg-slate-50'}`}><item.icon className="h-4 w-4" />{item.label}</Link>)}
          </nav>
          <div className="mt-8 rounded-lg border border-sky-100 bg-sky-50 p-3 text-xs leading-5 text-sky-800"><strong>Support queue</strong><br />Track every issue from intake to resolution and keep scheme owners informed.</div>
        </aside>
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
