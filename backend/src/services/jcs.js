import { createHash } from 'node:crypto';

/**
 * JSON Canonicalization Scheme (RFC 8785): çelësat renditen sipas njësive UTF-16, pa hapësira,
 * numrat dhe tekstet serializohen si në ECMAScript. I njëjti JSON jep gjithmonë të njëjtin varg,
 * kështu që kushdo llogarit të njëjtin checksum (BlockJump Getting Started, hapi 5 "Verify").
 */
export function canonicalize(value) {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('JCS: numër i pavlefshëm.');
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v === undefined ? null : v)).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort(); // String.prototype.sort krahason sipas njësive UTF-16, si kërkon RFC 8785
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
  }
  throw new TypeError(`JCS: tip i pambështetur (${typeof value}).`);
}

/** SHA-256(JCS(payload)) si 0x… hex (i vogël). */
export function tarChecksum(payload) {
  return `0x${createHash('sha256').update(canonicalize(payload), 'utf8').digest('hex')}`;
}

/** SHA-256 e një teksti (bajtet UTF-8) si 0x… hex. */
export const sha256Hex = (text) => `0x${createHash('sha256').update(text, 'utf8').digest('hex')}`;

/**
 * Checksum-et e mundshme të payload-it, të llogaritura vetëm nga të dhënat (jo nga ajo që deklaron Registry):
 * - teksti "canonicalized" i Registry-t (DCAP.Web e hash-on pikërisht këtë; ruan rendin e çelësave),
 *   pranohet vetëm nëse përmbajtja e tij është identike me payload-in që kontrollojmë;
 * - JCS (RFC 8785) dhe JSON-i me rendin origjinal, si rezervë.
 */
export function payloadChecksums(payload, canonicalText = null) {
  const out = new Set([tarChecksum(payload), sha256Hex(JSON.stringify(payload))]);
  if (typeof canonicalText === 'string') {
    try {
      if (canonicalize(JSON.parse(canonicalText)) === canonicalize(payload)) out.add(sha256Hex(canonicalText));
    } catch {
      /* tekst i pavlefshëm: injorohet */
    }
  }
  return [...out];
}

export const sameChecksum = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
