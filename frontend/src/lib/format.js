export const shortAddress = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

// Format i fiksuar (dd.mm.yyyy HH:MM) — jo çdo shfletues e njeh lokalin sq-AL.
const pad = (n) => String(n).padStart(2, '0');

export function formatTime(d) {
  const t = new Date(d);
  return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
}

export function formatDate(d) {
  const t = new Date(d);
  return `${pad(t.getDate())}.${pad(t.getMonth() + 1)}.${t.getFullYear()}`;
}

export function formatDateTime(d) {
  const t = new Date(d);
  return `${pad(t.getDate())}.${pad(t.getMonth() + 1)}.${t.getFullYear()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

export function formatCountdown(ms) {
  if (ms <= 0) return '00:00';
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const ROLE_LABEL = { STUDENT: 'Student', PROFESSOR: 'Profesor' };
