import dotenv from 'dotenv';
import { loadConfig } from './config/index.js';
import { createBlockchain } from './services/blockchain.js';
import { createApp, createDeps, registerSeedGrades } from './app.js';

dotenv.config({ quiet: true });

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(`\n✖ Konfigurim i pavlefshëm: ${err.message}\n  Shiko backend/.env.example\n`);
  process.exit(1);
}

const blockchain = createBlockchain(config);

if (config.mockChain) {
  const bar = '═'.repeat(72);
  console.warn(`\n${bar}\n  ⚠  MODALITETI MOCK_CHAIN ËSHTË AKTIV — blockchain-i simulohet në memorie!`);
  console.warn('     Rolet NUK lexohen nga Sepolia. Përdore VETËM për demo/teste lokale.');
  console.warn(`     Studentë:   ${config.mockStudents.join(', ')}`);
  console.warn(`     Profesorë:  ${config.mockProfessors.join(', ')}\n${bar}\n`);
} else {
  try {
    await blockchain.verifyDeployment();
    console.log(`✔ ChainAuth u verifikua në ${config.contractAddress} (Chain ID ${config.chainId})`);
  } catch (err) {
    console.error(`✖ Verifikimi i kontratës dështoi: ${err.message}`);
    process.exit(1);
  }
}

let deps;
try {
  deps = createDeps(config, blockchain);
} catch (err) {
  console.error(`✖ Të dhënat e ruajtura (DAR) nuk u ngarkuan: ${err.message}\n  Skedari: ${config.dataFile} — nuk u fshi asgjë.`);
  process.exit(1);
}
if (config.dataEncryptionKey) {
  console.log(`✔ DAR aktiv: të dhënat ruhen të enkriptuara (AES-256-GCM) te ${config.dataFile}`);
} else {
  console.warn('⚠ DATA_ENCRYPTION_KEY mungon — të dhënat mbeten vetëm në memorie (humbasin në rinisje).');
}
if (deps.registry.mode === 'live') {
  try {
    await deps.registry.client.verifyConnection();
    console.log(`✔ Compellio Registry (LIVE): lidhja funksionon te ${config.compellio.url}`);
  } catch (err) {
    console.warn(
      `⚠ Compellio Registry (LIVE) te ${config.compellio.url}: ${err.cause?.code ?? err.message}\n` +
        '  A është nisur Registry? (cd registry; docker compose up -d) — notat nuk ruhen derisa Registry të përgjigjet.',
    );
  }
} else {
  console.log(`ℹ Compellio Registry: modaliteti ${deps.registry.mode.toUpperCase()}${deps.registry.mode === 'mock' ? ' (i simuluar; për Registry-n e vërtetë: cd registry; docker compose up -d dhe COMPELLIO_URL=http://localhost:8080 te .env)' : ''}`);
}
// Notat e profesorëve të lëndëve të tjera → TAR në Compellio (riprovon nëse Registry ende nuk është gati).
async function registerSeeds(attempt = 1) {
  try {
    const n = await registerSeedGrades(deps);
    if (n) console.log(`✔ Compellio Registry: ${n} nota fillestare (profesorët e lëndëve) u regjistruan si TAR`);
  } catch (err) {
    console.warn(`⚠ Notat fillestare nuk u regjistruan ende në Compellio: ${err.message}`);
    if (attempt < 20) setTimeout(() => registerSeeds(attempt + 1), 15_000).unref();
  }
}
await registerSeeds();
deps.nonceStore.start();
const app = createApp(deps);

const server = app.listen(config.port, () => {
  console.log(`✔ SEMS backend po dëgjon në http://localhost:${config.port}  (frontend: ${config.frontendUrl}, mode: ${blockchain.mode})`);
});

async function shutdown(signal) {
  console.log(`\n${signal} — po mbyllet serveri...`);
  deps.nonceStore.stop();
  server.close();
  await blockchain.close();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
