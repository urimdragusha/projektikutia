// Kompilon ChainAuth.sol me solc-js dhe shkruan ABI-në në backend/abi/ChainAuth.json.
// Përdorim: npm install && npm run compile   (brenda /contracts)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const source = readFileSync(join(root, 'ChainAuth.sol'), 'utf8');

const input = {
  language: 'Solidity',
  sources: { 'ChainAuth.sol': { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === 'error');
for (const e of output.errors || []) console[e.severity === 'error' ? 'error' : 'warn'](e.formattedMessage);
if (errors.length) {
  console.error(`\n✖ Kompilimi dështoi me ${errors.length} gabim(e).`);
  process.exit(1);
}

const contract = output.contracts['ChainAuth.sol'].ChainAuth;
const abiPath = join(root, '..', 'backend', 'abi', 'ChainAuth.json');
mkdirSync(dirname(abiPath), { recursive: true });
writeFileSync(abiPath, JSON.stringify(contract.abi, null, 2) + '\n');

console.log(`✔ ChainAuth u kompilua me solc ${solc.version()}`);
console.log(`  ABI → ${abiPath}`);
console.log(`  Bytecode: ${contract.evm.bytecode.object.length / 2} bytes`);
