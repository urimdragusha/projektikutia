import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { createAuthRouter } from './routes/auth.js';
import { createSemsRouter } from './routes/sems.js';
import { createVerifyRouter } from './routes/verify.js';
import { limiter, noStore, requireJsonForMutations } from './middleware/security.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { NonceStore } from './services/nonceStore.js';
import { AuditLog } from './services/auditLog.js';
import { SemsStore } from './services/semsStore.js';
import { EncryptedFile } from './services/encryptedStorage.js';
import { SessionRevocations } from './services/sessionRevocations.js';
import { gradeDomain } from './services/gradeProof.js';
import { createRegistry, gradeRecordPayload } from './services/compellioRegistry.js';

/** Ndërton varësitë e aplikacionit (të injektueshme për testet). */
export function createDeps(config, blockchain, overrides = {}) {
  const deps = {
    config,
    blockchain,
    nonceStore: new NonceStore({ ttlMs: config.nonceTtlMs }),
    auditLog: new AuditLog(),
    sems: new SemsStore({
      storage: config.dataEncryptionKey ? new EncryptedFile({ path: config.dataFile, key: config.dataEncryptionKey }) : null,
      domain: gradeDomain(config),
      shareSeeds: config.mockChain,
      examWindow: config.examWindow,
    }),
    revocations: new SessionRevocations(),
    ...overrides,
  };
  deps.registry ??= createRegistry(config);

  // Registry i simuluar jeton në memorie: versionet e TAR-eve rindërtohen nga të dhënat e ruajtura.
  if (deps.registry.mode === 'mock') {
    for (const r of deps.sems.registryRecords()) {
      deps.registry.client.restore(r.ref, gradeRecordPayload({ ...r, domain: gradeDomain(config) }));
    }
  }

  // Mock: blockchain-i jeton në memorie, prandaj ankorimet rindërtohen nga të dhënat e ruajtura.
  // Profesorët e notave fillestare (demo) regjistrohen vetëm këtu, kurrë në Sepolia.
  if (blockchain.mode === 'mock') {
    for (const p of deps.sems.proofs()) {
      if (p.seed) blockchain.setRole(p.professor, 'PROFESSOR');
      if (p.mock || p.seed) blockchain.restoreAnchor(p.digest, p.professor, p.anchoredAt, p.previous);
    }
  }
  return deps;
}

/**
 * Notat fillestare të profesorëve të lëndëve të tjera regjistrohen si TAR në Compellio, njësoj si notat nga portali.
 * Një nga një (DCAP.Web nuk mbështet regjistrime paralele). Kthen numrin e TAR-eve të reja; dështimi nuk e ndal serverin.
 */
export async function registerSeedGrades(deps) {
  if (!deps.registry.enabled) return 0;
  const domain = gradeDomain(deps.config);
  let n = 0;
  for (const g of deps.sems.unregisteredSeedGrades({ live: deps.registry.mode === 'live' })) {
    const ref = await deps.registry.recordGrade({ ...g, domain });
    deps.sems.attachRegistry(g.digest, ref);
    n++;
  }
  return n;
}

export function createApp(deps) {
  const { config } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // API e pastër JSON: CSP më e rreptë e mundshme.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: config.isProduction,
    }),
  );
  app.use(
    cors({
      // Lejohet VETËM origjina e saktë e frontend-it (process.env.FRONTEND_URL);
      // çdo origjinë tjetër nuk merr asnjë header CORS.
      origin: (origin, cb) => cb(null, origin === config.frontendUrl ? config.frontendUrl : false),
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '10kb', strict: true }));
  app.use(cookieParser());
  app.use('/api', noStore, requireJsonForMutations);

  app.get('/api/health', (req, res) => res.json({ status: 'ok', chainMode: deps.blockchain.mode, registryMode: deps.registry.mode }));
  app.get('/api/config', (req, res) =>
    res.json({
      chainId: config.chainId,
      contractAddress: config.contractAddress,
      mockChain: config.mockChain,
      anchoring: deps.blockchain.canAnchor,
      registry: { mode: deps.registry.mode, url: deps.registry.mode === 'live' ? config.compellio.url : null },
      domain: config.siweDomain,
    }),
  );

  app.use('/api/auth', limiter(config.authRateLimit), createAuthRouter(deps));
  app.use('/api/verify', limiter(config.apiRateLimit), createVerifyRouter(deps));
  app.use('/api/sems', limiter(config.apiRateLimit), createSemsRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
