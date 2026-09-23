export const HELPDESK_SESSION_KEY = 'ncgtc_it_helpdesk_session';

export interface HelpdeskSession {
  username: string;
  displayName: string;
}

export function getHelpdeskSession(): HelpdeskSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(HELPDESK_SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as HelpdeskSession;
  } catch {
    return null;
  }
}

export function startHelpdeskSession(username: string) {
  window.localStorage.setItem(HELPDESK_SESSION_KEY, JSON.stringify({
    username,
    displayName: username === 'helpdesk' ? 'IT Helpdesk Operator' : 'IT Helpdesk Admin',
  }));
}

export function endHelpdeskSession() {
  window.localStorage.removeItem(HELPDESK_SESSION_KEY);
}