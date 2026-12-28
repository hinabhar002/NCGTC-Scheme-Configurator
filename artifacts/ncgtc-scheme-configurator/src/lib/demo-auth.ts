export const STAFF_SESSION_KEY = 'ncgtc_staff_session';

export function hasStaffSession() {
  return typeof window !== 'undefined' && window.localStorage.getItem(STAFF_SESSION_KEY) === 'true';
}

export function startStaffSession() {
  window.localStorage.setItem(STAFF_SESSION_KEY, 'true');
  window.dispatchEvent(new Event('ncgtc-staff-session-change'));
}

export function endStaffSession() {
  window.localStorage.removeItem(STAFF_SESSION_KEY);
  window.dispatchEvent(new Event('ncgtc-staff-session-change'));
}