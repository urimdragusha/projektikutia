/**
 * Test end-to-end kundrejt Compellio Registry-t të VËRTETË (Docker lokal, BlockJump Getting Started).
 * Ekzekutohet vetëm kur Registry është ndezur:
 *   cd registry; docker compose up -d
 *   cd ..\backend; $env:COMPELLIO_LIVE_URL="http://localhost:8080"; node --test test/live-registry.test.js
 * Pa COMPELLIO_LIVE_URL anashkalohet (npm test nuk varet nga Docker).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { loadConfig } from '../src/config/index.js';
import { MockChainAuth } from '../src/services/blockchain.js';
import { AuditLog } from '../src/services/auditLog.js';
import { createRegistry } from '../src/services/compellioRegistry.js';
import { createApp, createDeps } from '../src/app.js';
import { DEMO_STUDENT } from '../src/demoWallets.js';

const LIVE = process.env.COMPELLIO_LIVE_URL;

describe('LIVE: SEMS + Compellio Registry real (DCAP.Web + Anvil)', { skip: !LIVE && 'COMPELLIO_LIVE_URL nuk është vendosur' }, () => {
  const professor = ethers.Wallet.createRandom();
  let config;
  let deps;
  let server;
  let baseUrl;

  before(async () => {
    config = loadConfig({
      NODE_ENV: 'test',
      MOCK_CHAIN: 'true',
      FRONTEND_URL: 'http://localhost:5173',
      JWT_SECRET: 'live-secret-'.padEnd(64, 'x'),
      AUTH_RATE_LIMIT: '1000',
      API_RATE_LIMIT: '1000',
      COMPELLIO_URL: LIVE,
      COMPELLIO_CHAIN_RPC: process.env.COMPELLIO_LIVE_RPC ?? 'http://localhost:8545',
    });
    const registry = createRegistry(config);
    await registry.client.verifyConnection();
    deps = createDeps(config, new MockChainAuth({ professors: [professor.address] }), { auditLog: new AuditLog({ silent: true }), registry });
    await new Promise((resolve) => {
      server = createApp(deps).listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });
  after(() => new Promise((resolve) => server?.close(resolve)));

  async function call(path, { method = 'GET', body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { res, json: await res.json().catch(() => null) };
  }
  async function signIn(wallet) {
    const { json: c } = await call(`/api/auth/nonce/${wallet.address}`);
    const r = await call('/api/auth/verify', { method: 'POST', body: { message: c.message, signature: await wallet.signMessage(c.message), address: wallet.address } });
    return r.res.headers.getSetCookie().map((x) => x.split(';')[0]).find((x) => x.startsWith(`${config.cookie.name}=`));
  }
  async function grade(cookie, value, reason) {
    const prep = await call('/api/sems/grade/prepare', { method: 'POST', cookie, body: { studentId: 1, grade: value, reason } });
    const { domain, types, message } = prep.json;
    const signature = await professor.signTypedData(domain, types, message);
    return call('/api/sems/grade', { method: 'POST', cookie, body: { studentId: 1, grade: value, reason, timestamp: message.timestamp, signature } });
  }
  const credential = () => deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'BC').credential;

  test('nota → TAR real, ndryshimi → version 2, verifikimi kontrollon checksum-in në smart contract', async () => {
    deps.sems.setRegistration(DEMO_STUDENT, 'BC', true);
    const cookie = await signIn(professor);

    const first = await grade(cookie, 8);
    assert.equal(first.res.status, 200, JSON.stringify(first.json));
    const ref1 = first.json.registry;
    assert.match(ref1.tarId, /^urn:tar:eip155\.31337:0x[0-9a-f]{40}$/i);
    assert.equal(ref1.version, 1);
    assert.equal(ref1.mock, false);
    const v1 = credential();

    const ok = await call('/api/verify', { method: 'POST', body: v1 });
    assert.equal(ok.json.status, 'VERIFIED');
    assert.equal(ok.json.registry.status, 'REGISTERED');
    assert.equal(ok.json.registry.integrity.registryMatches, true, 'SHA-256 e payload-it == checksum i Registry-t');
    assert.equal(ok.json.registry.integrity.onChain, 'MATCH', 'checksum-i në kontratën e TAR-it përputhet');

    const second = await grade(cookie, 9, 'Rivlerësim i provimit');
    assert.equal(second.res.status, 200, JSON.stringify(second.json));
    assert.equal(second.json.registry.tarId, ref1.tarId, 'ndryshimi mbetet në të njëjtin TAR');
    assert.equal(second.json.registry.version, 2);

    const v2 = await call('/api/verify', { method: 'POST', body: credential() });
    assert.equal(v2.json.registry.status, 'REGISTERED');
    assert.equal(v2.json.registry.integrity.onChain, 'MATCH');
    assert.equal(v2.json.registry.superseded, false);

    const old = await call('/api/verify', { method: 'POST', body: v1 });
    assert.equal(old.json.registry.integrity.onChain, 'MATCH', 'v1 krahasohet me checksum-in e v1, jo të v2');
    assert.equal(old.json.registry.superseded, true, 'nota e vjetër shfaqet si e zëvendësuar');

    const fake = await call('/api/verify', { method: 'POST', body: { ...credential(), grade: 10 } });
    assert.notEqual(fake.json.status, 'VERIFIED', 'nota e manipuluar nuk verifikohet');

    console.log(`TAR real: ${ref1.tarId} (v1 → v2), explorer: http://localhost:5100`);
  });
});
