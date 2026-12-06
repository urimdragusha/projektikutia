// Kredenciali i notës = { student, course, grade, timestamp, signature } — kodohet në një link/QR
// që studenti ia jep kujtdo (punëdhënës, fakultet tjetër). Nuk përmban emër, as indeks.

const toB64Url = (text) => btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromB64Url = (text) => atob(text.replaceAll('-', '+').replaceAll('_', '/'));

export function encodeCredential(credential) {
  return toB64Url(JSON.stringify(credential));
}

/** Pranon kodin e pastër ose një link të plotë (?verify=...). Kthen objektin ose null. */
export function decodeCredential(input) {
  try {
    let code = String(input ?? '').trim();
    if (code.includes('verify=')) code = new URL(code, window.location.origin).searchParams.get('verify') ?? '';
    const data = JSON.parse(fromB64Url(code));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export function verifyLink(credential) {
  return `${window.location.origin}/?verify=${encodeCredential(credential)}`;
}
