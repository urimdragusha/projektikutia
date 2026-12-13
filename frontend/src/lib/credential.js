// Kredenciali i notës = { student, course, grade, timestamp, signature } — kodohet në një link/QR
// që studenti ia jep kujtdo (punëdhënës, fakultet tjetër). Nuk përmban emër, as indeks.

// UTF-8 i sigurt: btoa() pranon vetëm Latin-1, kështu që një arsye me p.sh. "–" ose emoji e rrëzonte "Ndaj / QR".
const toB64Url = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};
const fromB64Url = (text) => {
  const bin = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return bin; // linqet e vjetra (Latin-1) mbeten të vlefshme
  }
};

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
