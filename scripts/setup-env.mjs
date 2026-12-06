// Krijon backend/.env për demo lokale (MOCK_CHAIN=true) me një JWT_SECRET të rastësishëm.
// Dy portofolat demo (student + profesor) regjistrohen automatikisht nga backend-i.
// Përdorim: node scripts/setup-env.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, 'backend', '.env');

if (existsSync(envPath)) {
  console.log('backend/.env ekziston tashmë — nuk u ndryshua.');
  process.exit(0);
}

const set = (text, key, value) => text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);
let env = readFileSync(join(root, 'backend', '.env.example'), 'utf8');
env = set(env, 'JWT_SECRET', randomBytes(48).toString('hex'));
env = set(env, 'MOCK_CHAIN', 'true');
env = set(env, 'DATA_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
writeFileSync(envPath, env);

console.log('[OK] backend/.env u krijua (modaliteti DEMO: MOCK_CHAIN=true).');
console.log('     Për Sepolia reale: vendos CONTRACT_ADDRESS dhe MOCK_CHAIN=false në backend/.env');
