import { fileURLToPath } from 'node:url';
import { ethers } from 'ethers';
import { DEMO_PROFESSOR, DEMO_STUDENT, URIM_STUDENT } from '../demoWallets.js';

const unique = (list) => [...new Set(list)];

const SEPOLIA_CHAIN_ID = 11155111;

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function int(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) throw new Error(`Vlerë numerike e pavlefshme: "${value}"`);
  return n;
}

function addressList(value, name) {
  if (!value) return [];
  return value
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => {
      if (!ethers.isAddress(a)) throw new Error(`${name}: adresë Ethereum e pavlefshme "${a}"`);
      return ethers.getAddress(a);
    });
}

/**
 * Lexon dhe validon konfigurimin. Dështon me shpejtësi (fail-fast) në vlera të pasigurta:
 * aplikacioni nuk niset kurrë me konfigurim të dobët.
 */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const mockChain = bool(env.MOCK_CHAIN, false);

  const frontendUrl = (env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  let frontend;
  try {
    frontend = new URL(frontendUrl);
  } catch {
    throw new Error(`FRONTEND_URL i pavlefshëm: "${frontendUrl}"`);
  }
  if (isProduction && frontend.protocol !== 'https:') {
    throw new Error('Në produksion FRONTEND_URL duhet të përdorë HTTPS.');
  }

  const jwtSecret = env.JWT_SECRET || '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET mungon ose është shumë i shkurtër (minimumi 32 karaktere). Gjenero: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  }

  if (mockChain && isProduction && !bool(env.ALLOW_MOCK_IN_PRODUCTION)) {
    throw new Error('MOCK_CHAIN=true nuk lejohet në produksion.');
  }

  const chainId = int(env.CHAIN_ID, SEPOLIA_CHAIN_ID);
  const rpcUrl = env.RPC_URL || '';
  const contractAddress = env.CONTRACT_ADDRESS || '';

  if (!mockChain) {
    if (!rpcUrl) throw new Error('RPC_URL mungon (p.sh. https://ethereum-sepolia-rpc.publicnode.com). Ose vendos MOCK_CHAIN=true për demo lokale.');
    if (!ethers.isAddress(contractAddress)) {
      throw new Error('CONTRACT_ADDRESS mungon ose është i pavlefshëm. Publiko ChainAuth.sol në Remix dhe kopjo adresën.');
    }
  }

  let relayerPrivateKey = (env.RELAYER_PRIVATE_KEY || '').trim();
  if (relayerPrivateKey && !/^(0x)?[0-9a-fA-F]{64}$/.test(relayerPrivateKey)) {
    throw new Error('RELAYER_PRIVATE_KEY duhet të jetë çelës privat 64-hex (opsional; vetëm për ankorimin e notave).');
  }
  if (relayerPrivateKey && !relayerPrivateKey.startsWith('0x')) relayerPrivateKey = `0x${relayerPrivateKey}`;

  const dataKey = (env.DATA_ENCRYPTION_KEY || '').trim();
  if (dataKey && !/^[0-9a-fA-F]{64}$/.test(dataKey)) {
    throw new Error('DATA_ENCRYPTION_KEY duhet të jetë 64 karaktere hex (32 byte). Gjenero: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  }

  // Compellio Registry API: 'live' kur jepet COMPELLIO_URL (p.sh. DCAP.Web lokal në Docker, pa autentifikim)
  // ose kredencialet e Compellio Gateway; përndryshe 'mock' (Registry i simuluar). 'off' e çaktivizon.
  const compellioEmail = (env.COMPELLIO_EMAIL || '').trim();
  const compellioPassword = env.COMPELLIO_PASSWORD || '';
  const hasGatewayCreds = Boolean(compellioEmail && compellioPassword);
  const compellioMode = (env.COMPELLIO_MODE || (env.COMPELLIO_URL || hasGatewayCreds ? 'live' : 'mock')).trim().toLowerCase();
  if (!['live', 'mock', 'off'].includes(compellioMode)) throw new Error('COMPELLIO_MODE duhet të jetë live, mock ose off.');
  if (Boolean(compellioEmail) !== Boolean(compellioPassword)) {
    throw new Error('COMPELLIO_EMAIL dhe COMPELLIO_PASSWORD jepen bashkë (vetëm për Compellio Gateway; Registry lokal nuk i kërkon).');
  }
  const compellioUrl = (env.COMPELLIO_URL || (hasGatewayCreds ? 'https://registry.api.gateway.compellio.com' : 'http://localhost:8080')).trim();
  try {
    if (new URL(compellioUrl).protocol !== 'https:' && compellioMode === 'live' && isProduction) throw new Error();
  } catch {
    throw new Error(`COMPELLIO_URL i pavlefshëm: "${compellioUrl}"`);
  }

  // Afati i provimeve (opsional): bosh = datat e parazgjedhura në semsStore.js.
  const examDate = (name) => {
    const v = (env[name] || '').trim();
    if (v && !Number.isFinite(Date.parse(v))) throw new Error(`${name} duhet të jetë datë, p.sh. 2027-01-15T23:59`);
    return v || null;
  };
  const examWindow = Object.freeze({
    registrationCloses: examDate('EXAM_REGISTRATION_CLOSES'),
    gradingCloses: examDate('EXAM_GRADING_CLOSES'),
    appealDays: int(env.APPEAL_DAYS, 3),
  });

  return Object.freeze({
    examWindow,
    compellio: Object.freeze({
      mode: compellioMode,
      url: compellioUrl,
      email: compellioEmail,
      password: compellioPassword,
      assetProfile: (env.COMPELLIO_ASSET_PROFILE || '').trim(),
      // RPC i zinxhirit ku Registry vendos kontratat e TAR-eve (për verifikimin e checksum-it on-chain).
      chainRpc: ((env.COMPELLIO_CHAIN_RPC || '').trim() || (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(compellioUrl) ? 'http://localhost:8545' : '')).trim(),
      timeoutMs: int(env.COMPELLIO_TIMEOUT_MS, 15_000),
    }),
    nodeEnv,
    isProduction,
    port: int(env.PORT, 4000),
    trustProxy: int(env.TRUST_PROXY, 0),
    frontendUrl: frontend.origin,
    siweDomain: frontend.host,
    chainId,
    rpcUrl,
    rpcTimeoutMs: int(env.RPC_TIMEOUT_MS, 8000),
    relayerPrivateKey: mockChain ? '' : relayerPrivateKey,
    // DAR: pa çelës të dhënat mbeten vetëm në memorie.
    dataEncryptionKey: dataKey,
    dataFile: env.DATA_FILE || fileURLToPath(new URL('../../data/sems.dar', import.meta.url)),
    contractAddress: ethers.isAddress(contractAddress) ? ethers.getAddress(contractAddress) : null,
    mockChain,
    // Portofolat demo janë gjithmonë të regjistruar në mock; shto të tjerët me MOCK_STUDENTS / MOCK_PROFESSORS.
    mockStudents: unique([DEMO_STUDENT, URIM_STUDENT, ...addressList(env.MOCK_STUDENTS, 'MOCK_STUDENTS')]),
    mockProfessors: unique([DEMO_PROFESSOR, ...addressList(env.MOCK_PROFESSORS, 'MOCK_PROFESSORS')]),
    jwt: Object.freeze({
      secret: jwtSecret,
      ttlSeconds: 15 * 60,
      issuer: 'sems-backend',
      audience: 'sems-portal',
    }),
    cookie: Object.freeze({
      name: isProduction ? '__Host-sems_session' : 'sems_session',
      secure: isProduction || bool(env.COOKIE_SECURE, false),
    }),
    nonceTtlMs: 5 * 60 * 1000,
    authRateLimit: Object.freeze({ windowMs: 60 * 1000, limit: int(env.AUTH_RATE_LIMIT, 30) }),
    apiRateLimit: Object.freeze({ windowMs: 60 * 1000, limit: int(env.API_RATE_LIMIT, 300) }),
  });
}
