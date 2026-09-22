import { Link, useLocation } from 'wouter';
import { ReactNode, useEffect, useState } from 'react';
import { Shield, FileText, Settings, BookOpen, BadgeIndianRupee, ShieldAlert, SlidersHorizontal, FileCheck2, RefreshCcw, TrendingUp, Plus, GraduationCap, Library, ClipboardCheck, Code2, Building2, ChevronDown, LogIn, LogOut } from 'lucide-react';
import ncgtcLogo from '@/assets/ncgtc-logo.webp';
import { endStaffSession, hasStaffSession } from '@/lib/demo-auth';

function LoginMenu() {
  const [open, setOpen] = useState(false);
  const options = [
    { href: '/login/eclgs', label: 'ECLGS Login' },
    { href: '/login/mli', label: 'MLI Login' },
    { href: '/login/ncgtc-staff', label: 'NCGTC Staff Login' },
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
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  useEffect(() => {
    if (hasStaffSession()) {
      setIsAuthenticated(true);
    } else {
      setLocation('/login/ncgtc-staff');
    }
  }, [setLocation]);

  const navItems = [
    { href: '/admin', label: 'Scheme catalogue', icon: BookOpen },
    { href: '/admin/new', label: 'New CG scheme', icon: Plus },
    { href: '/admin/el-generator', label: 'NCGTC Scheme Generator', icon: GraduationCap },
    { href: '/admin/template-library', label: 'Scheme templates & changes', icon: Library },
    { href: '/admin/mli-management', label: 'MLI management', icon: Building2 },
    { href: '/admin/disbursement', label: 'Disbursement', icon: BadgeIndianRupee },
    { href: '/admin/npa-marking', label: 'NPA marking', icon: ShieldAlert },
    { href: '/admin/npa-standardization', label: 'NPA standardization', icon: SlidersHorizontal },
    { href: '/admin/claims', label: 'Claims', icon: FileCheck2 },
    { href: '/admin/recovery', label: 'Recovery / refund', icon: RefreshCcw },
    { href: '/admin/reports', label: 'Reports', icon: TrendingUp },
    { href: '/admin/submissions', label: 'Configured submissions', icon: ClipboardCheck },
    { href: '/admin/api-collection', label: 'API collection', icon: Code2 },
  ];

  if (!isAuthenticated) return null;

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
              AD
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-medium">Admin User</span>
              <span className="text-xs text-muted-foreground">System Administrator</span>
            </div>
          </div>
           <button type="button" onClick={() => { endStaffSession(); setLocation('/login/ncgtc-staff'); }} className="mt-2 flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive"><LogOut className="h-3.5 w-3.5" />Sign out</button>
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
