export const MLI_SESSION_KEY = 'ncgtc_mli_session';

export interface MliSession {
  mliId: string;
  role: 'Creator' | 'Approver';
}

export function getMliSession(): MliSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(MLI_SESSION_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Partial<MliSession>;
    if (!parsed.mliId || (parsed.role !== 'Creator' && parsed.role !== 'Approver')) return null;
    return { mliId: parsed.mliId, role: parsed.role };
  } catch {
    return null;
  }
}

export function startMliSession(mliId: string, role: MliSession['role'] = 'Creator') {
  window.localStorage.setItem(MLI_SESSION_KEY, JSON.stringify({ mliId, role }));
}

export function endMliSession() {
  window.localStorage.removeItem(MLI_SESSION_KEY);
}