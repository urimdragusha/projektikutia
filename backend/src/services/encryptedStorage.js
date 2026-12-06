import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// DAR (Data At Rest): të dhënat e SEMS ruhen në skedar të enkriptuar me AES-256-GCM.
// Format: "SEMSDAR1" ‖ iv (12) ‖ tag (16) ‖ ciphertext. GCM zbulon edhe çdo ndryshim të skedarit.
const MAGIC = Buffer.from('SEMSDAR1');
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER = MAGIC.length + IV_LEN + TAG_LEN;

export function encryptJson(value, keyHex) {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  cipher.setAAD(MAGIC);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), data]);
}

export function decryptJson(buffer, keyHex) {
  if (buffer.length < HEADER || !buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Skedari i të dhënave nuk është në formatin SEMS DAR.');
  }
  const iv = buffer.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = buffer.subarray(MAGIC.length + IV_LEN, HEADER);
  try {
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(buffer.subarray(HEADER)), decipher.final()]).toString('utf8'));
  } catch {
    throw new Error('Dekriptimi dështoi: DATA_ENCRYPTION_KEY i gabuar ose skedari është ndryshuar.');
  }
}

/** Skedar i vetëm i enkriptuar, pa databazë shtesë. Shkrim atomik (tmp + rename). */
export class EncryptedFile {
  constructor({ path, key }) {
    this.path = path;
    this.key = key;
  }

  /** Kthen objektin e ruajtur ose null nëse skedari nuk ekziston. Hedh gabim nëse çelësi/skedari është i keq (kurrë "fshirje e heshtur"). */
  load() {
    if (!existsSync(this.path)) return null;
    return decryptJson(readFileSync(this.path), this.key);
  }

  save(value) {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, encryptJson(value, this.key), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}
