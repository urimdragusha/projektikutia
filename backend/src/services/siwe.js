/**
 * Mesazh i strukturuar sipas EIP-4361 (Sign-In with Ethereum).
 * Lidh nënshkrimin me: domain-in, URI-në, adresën, Chain ID, nonce-in dhe dritaren kohore.
 * Kështu një nënshkrim i marrë nga një faqe phishing nuk vlen për SEMS (domain tjetër),
 * dhe nuk mund të ripërdoret (nonce me përdorim të vetëm + skadim).
 */
export const SIWE_STATEMENT =
  'Kyçja në SEMS — Sistemi Elektronik për Menaxhimin e Studentëve. Ky nënshkrim NUK autorizon asnjë transaksion dhe nuk kushton gas.';

export function buildSiweMessage({ domain, uri, address, chainId, nonce, issuedAt, expiresAt }) {
  return [
    `${domain} wants you to sign in with your Ethereum account:`,
    address,
    '',
    SIWE_STATEMENT,
    '',
    `URI: ${uri}`,
    'Version: 1',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt.toISOString()}`,
    `Expiration Time: ${expiresAt.toISOString()}`,
  ].join('\n');
}

const NONCE_RE = /^Nonce: ([0-9a-f]{32})$/m;

export function extractNonce(message) {
  const m = NONCE_RE.exec(message);
  return m ? m[1] : null;
}
