import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { ethers } from 'ethers';
import { loadConfig } from '../src/config/index.js';
import { MockChainAuth } from '../src/services/blockchain.js';
import { AuditLog } from '../src/services/auditLog.js';
import { CompellioHttpClient, GradeRegistry, MockCompellioClient, RECORD_TYPE, TarChainReader } from '../src/services/compellioRegistry.js';
import { canonicalize, payloadChecksums, tarChecksum } from '../src/services/jcs.js';
import { createApp, createDeps, registerSeedGrades } from '../src/app.js';
import { DEMO_STUDENT, URIM_STUDENT } from '../src/demoWallets.js';
import { SemsStore } from '../src/services/semsStore.js';
import { EncryptedFile } from '../src/services/encryptedStorage.js';

/**
 * Server i rremë që sillet si Compellio Gateway Registry API (sipas specifikimit OpenAPI):
 * POST /api/v1/Token (multipart Email/PassWord), header x-session-key, TAR me receipt/version/checksum.
 */
function fakeCompellio({ email, password }) {
  const app = express();
  const state = { tars: new Map(), receipts: new Map(), onChain: new Map(), logins: 0, tokens: new Set(), requests: [], failWrites: false };

  app.post('/api/v1/Token', express.raw({ type: '*/*' }), (req, res) => {
    const body = req.body.toString('utf8');
    const field = (name) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`))?.[1];
    if (field('Email') !== email || field('PassWord') !== password) return res.status(400).json({ error: 'Invalid credentials' });
    state.logins += 1;
    const token = randomUUID();
    state.tokens.add(token);
    res.json({ access_token: token, token_type: 'Bearer', expires_in: 3600, email });
  });

  app.use('/api/v1/TAR', express.json(), (req, res, next) => {
    state.requests.push(`${req.method} ${req.path}`);
    if (!state.tokens.has(req.get('x-session-key'))) return res.status(401).json({ error: 'Unauthorized' });
    next();
  });

  const save = (tarId, data) => {
    const versions = state.tars.get(tarId) ?? [];
    // Si DCAP.Web: checksum = SHA-256(JCS(payload)), me shkronja të mëdha si në README-n e tyre.
    const tar = { id: tarId, receipt: randomUUID(), version: versions.length + 1, checksum: tarChecksum(data).toUpperCase().replace('0X', '0x'), data };
    state.onChain.set(`${tarId}:${tar.version}`, tar.checksum);
    versions.push(tar);
    state.tars.set(tarId, versions);
    state.receipts.set(tar.receipt, tar);
    return tar;
  };

  app.post('/api/v1/TAR', (req, res) => {
    if (state.failWrites) return res.status(500).json({ error: 'boom' });
    res.status(201).json(save(`urn:tar:eip155.128123:${ethers.hexlify(ethers.randomBytes(20)).slice(2)}`, req.body));
  });
  app.put('/api/v1/TAR/:tarId', (req, res) => {
    if (!state.tars.has(req.params.tarId)) return res.status(404).end();
    res.status(201).json(save(req.params.tarId, req.body));
  });
  app.get('/api/v1/TAR/receipt/:receipt', (req, res) => {
    const tar = state.receipts.get(req.params.receipt);
    return tar ? res.json(tar) : res.status(404).end();
  });
  app.get('/api/v1/TAR/version/:ref', (req, res) => {
    const i = req.params.ref.lastIndexOf(':');
    const tar = state.tars.get(req.params.ref.slice(0, i))?.find((t) => t.version === Number(req.params.ref.slice(i + 1)));
    return tar ? res.json(tar) : res.status(404).end();
  });
  app.get('/api/v1/TAR/:tarId', (req, res) => {
    const v = state.tars.get(req.params.tarId);
    return v ? res.json(v[v.length - 1]) : res.status(404).end();
  });
  return { app, state };
}

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
const close = (server) => new Promise((resolve) => server.close(resolve));

const CREDS = { email: 'ekipi@example.test', password: 'test-password' };

describe('Compellio Registry API — klienti HTTP', () => {
  let fake;
  let srv;
  before(async () => {
    fake = fakeCompellio(CREDS);
    srv = await listen(fake.app);
  });
  after(() => close(srv.server));

  test('hyn me Email/PassWord, përdor x-session-key, krijon TAR dhe version të ri me PUT', async () => {
    const client = new CompellioHttpClient({ url: srv.url, ...CREDS });
    const v1 = await client.create({ hello: 1 });
    assert.match(v1.tarId, /^urn:tar:eip155\.128123:[0-9a-f]{40}$/);
    assert.equal(v1.version, 1);
    assert.match(v1.checksum, /^0x[0-9a-f]{64}$/i);

    const v2 = await client.update(v1.tarId, { hello: 2 });
    assert.equal(v2.tarId, v1.tarId, 'ndryshimi mban të njëjtin TAR');
    assert.equal(v2.version, 2);

    assert.deepEqual((await client.getVersion(v1.tarId, 1)).data, { hello: 1 });
    assert.equal((await client.getLatest(v1.tarId)).version, 2);
    assert.equal((await client.getByReceipt(v1.receipt)).version, 1);
    assert.equal(await client.getByReceipt(randomUUID()), null, '404 → null');
    assert.equal(fake.state.logins, 1, 'token-i ripërdoret');

    fake.state.tokens.clear(); // token-i skadon në server
    assert.equal((await client.getLatest(v1.tarId)).version, 2, 'rihyn automatikisht pas 401');
    assert.equal(fake.state.logins, 2);
  });

  test('Registry lokal (DCAP.Web): pa autentifikim, regjistrimet shkojnë një nga një', async () => {
    const local = express();
    let active = 0;
    let maxActive = 0;
    const seen = [];
    local.post('/api/v1/TAR', express.json(), async (req, res) => {
      seen.push(req.get('x-session-key') ?? null);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 30));
      active -= 1;
      res.status(201).json({ id: `urn:tar:eip155.31337:${ethers.hexlify(ethers.randomBytes(20)).slice(2)}`, receipt: randomUUID(), version: 1, checksum: '0xAB', data: req.body, _sdHashes: null });
    });
    local.get('/api/v1/TAR/receipt/:r', (req, res) => res.status(404).end());
    const s = await listen(local);
    try {
      const client = new CompellioHttpClient({ url: s.url });
      await client.verifyConnection();
      const results = await Promise.all([client.create({ a: 1 }), client.create({ a: 2 }), client.create({ a: 3 })]);
      assert.ok(results.every((r) => r.version === 1 && r.tarId));
      assert.equal(maxActive, 1, 'asnjë regjistrim paralel');
      assert.deepEqual(seen, [null, null, null], 'pa x-session-key në Registry lokal');
    } finally {
      await close(s.server);
    }
  });

  test('notë e regjistruar më parë në Registry-n e simuluar (mock) → në Registry-n e vërtetë krijohet TAR i ri, jo PUT mbi TAR që s\'ekziston', async () => {
    const registry = new GradeRegistry(new CompellioHttpClient({ url: srv.url, ...CREDS }));
    const record = { digest: ethers.id('pas-mock'), previous: ethers.id('para'), signer: ethers.Wallet.createRandom().address, timestamp: 1790000000, domain: { name: 'SEMS ChainAuth', version: '1', chainId: 11155111, verifyingContract: ethers.ZeroAddress } };
    const ref = await registry.recordGrade(record, { tarId: 'urn:tar:mock:0001', receipt: randomUUID(), version: 1, mock: true });
    assert.equal(ref.mock, false);
    assert.equal(ref.version, 1, 'TAR i ri në Registry-n e vërtetë');
    assert.notEqual(ref.tarId, 'urn:tar:mock:0001');
  });

  test('kredenciale të gabuara → gabim i qartë, jo sukses', async () => {
    const client = new CompellioHttpClient({ url: srv.url, email: CREDS.email, password: 'gabim' });
    await assert.rejects(client.create({ a: 1 }), /Hyrja në Compellio dështoi/);
  });
});

describe('SEMS + Compellio Registry — nota regjistrohet si TAR dhe verifikohet', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    MOCK_CHAIN: 'true',
    FRONTEND_URL: 'http://localhost:5173',
    JWT_SECRET: 'test-secret-'.padEnd(64, 'x'),
    // Afat i hapur gjatë testeve, pavarësisht datës së sotme (afati testohet te exam-window.test.js).
    EXAM_REGISTRATION_CLOSES: '2099-01-01T00:00:00Z',
    EXAM_GRADING_CLOSES: '2099-02-01T00:00:00Z',
    AUTH_RATE_LIMIT: '1000',
    API_RATE_LIMIT: '1000',
  });
  const professor = ethers.Wallet.createRandom();
  let fake;
  let compellio;
  let server;
  let baseUrl;
  let deps;

  async function start() {
    fake = fakeCompellio(CREDS);
    compellio = await listen(fake.app);
    const tarChain = { checksum: async (tarId, version) => fake.state.onChain.get(`${tarId}:${version}`) ?? null };
    const registry = new GradeRegistry(new CompellioHttpClient({ url: compellio.url, ...CREDS }), tarChain);
    const chain = new MockChainAuth({ professors: [professor.address] });
    deps = createDeps(config, chain, { auditLog: new AuditLog({ silent: true }), registry });
    const s = await listen(createApp(deps));
    server = s.server;
    baseUrl = s.url;
  }
  async function stop() {
    await close(server);
    await close(compellio.server);
  }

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
  async function grade(cookie, studentId, value, reason) {
    const prep = await call('/api/sems/grade/prepare', { method: 'POST', cookie, body: { studentId, grade: value, reason } });
    const { domain, types, message } = prep.json;
    const signature = await professor.signTypedData(domain, types, message);
    return call('/api/sems/grade', { method: 'POST', cookie, body: { studentId, grade: value, reason, timestamp: message.timestamp, signature } });
  }
  const credentialBC = () => deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR').credential;

  before(start);
  after(stop);
  beforeEach(async () => {
    await stop();
    await start();
  });

  test('nota → TAR në Compellio (vetëm hash + nënshkrues); ndryshimi → version 2 i të njëjtit TAR', async () => {
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const cookie = await signIn(professor);

    const first = await grade(cookie, 1, 8);
    assert.equal(first.res.status, 200);
    assert.equal(first.json.registry.version, 1);
    const tarId = first.json.registry.tarId;
    assert.ok(tarId);

    const [stored] = fake.state.tars.get(tarId);
    assert.equal(stored.data.type, RECORD_TYPE);
    assert.equal(stored.data.gradeDigest, first.json.digest);
    assert.equal(stored.data.signer, professor.address);
    const raw = JSON.stringify(stored.data);
    assert.ok(!raw.includes('Krasniqi') && !raw.includes('"grade"'), 'asnjë emër apo notë në Registry (GDPR)');

    const v1 = credentialBC();
    assert.deepEqual(v1.registry, { tarId, receipt: first.json.registry.receipt, version: 1 });

    const changed = await grade(cookie, 1, 9, 'Rishikim pas ankesës');
    assert.equal(changed.res.status, 200);
    assert.equal(changed.json.registry.tarId, tarId, 'version i ri, jo TAR i ri');
    assert.equal(changed.json.registry.version, 2);
    assert.equal(fake.state.tars.get(tarId)[1].data.previousDigest, first.json.digest);
    assert.ok(fake.state.requests.includes(`PUT /${tarId}`));

    const ok = await call('/api/verify', { method: 'POST', body: credentialBC() });
    assert.equal(ok.json.status, 'VERIFIED');
    assert.equal(ok.json.registry.status, 'REGISTERED');
    assert.equal(ok.json.registry.integrity.registryMatches, true, 'SHA-256(JCS(payload)) == checksum i Registry-t');
    assert.equal(ok.json.registry.integrity.onChain, 'MATCH', 'checksum-i on-chain përputhet');
    assert.equal(ok.json.registry.version, 2);
    assert.equal(ok.json.superseded, false);

    const old = await call('/api/verify', { method: 'POST', body: v1 });
    assert.equal(old.json.registry.status, 'REGISTERED');
    assert.equal(old.json.registry.superseded, true, 'Registry tregon që ekziston version më i ri');
    assert.equal(old.json.superseded, true);
  });

  test('Urim Dragusha (MetaMask personal): notat e profesorëve të IOT dhe PSS janë TAR dhe verifikohen publikisht', async () => {
    assert.ok(config.mockStudents.includes(URIM_STUDENT), 'portofoli i Urimit është student në mock');

    const n = await registerSeedGrades(deps);
    assert.ok(n >= 10, 'të gjitha notat fillestare regjistrohen si TAR');
    assert.equal(deps.sems.unregisteredSeedGrades().length, 0);
    assert.equal(await registerSeedGrades(deps), 0, 'nuk regjistrohen dy herë');

    // Çelësi privat i Urimit është vetëm në MetaMask-un e tij: pamja merret drejtpërdrejt nga dosja e portofolit.
    const me = { json: deps.sems.studentView(URIM_STUDENT) };
    assert.equal(me.json.student.name, 'Urim Dragusha');
    for (const code of ['IOT', 'PSS']) {
      const c = me.json.courses.find((x) => x.code === code);
      assert.equal(c.credential.student, URIM_STUDENT, 'nota i përket adresës së MetaMask-ut');
      assert.ok(c.grade.proof.registry.tarId, `${code}: TAR në Compellio`);
      assert.equal(c.grade.proof.registry.version, 1);
      const v = await call('/api/verify', { method: 'POST', body: c.credential });
      assert.equal(v.json.status, 'VERIFIED');
      assert.equal(v.json.registry.status, 'REGISTERED');
      assert.equal(v.json.registry.integrity.onChain, 'MATCH');
    }
    // PR nuk ka notë: Urimi e paraqet provimin vetë në demo.
    assert.equal(me.json.courses.find((x) => x.code === 'PR').grade.value, null);
  });

  test('nota e manipuluar nuk përputhet me TAR-in; TAR i panjohur → NOT_FOUND', async () => {
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const cookie = await signIn(professor);
    await grade(cookie, 1, 7);
    const cred = credentialBC();

    const tampered = await call('/api/verify', { method: 'POST', body: { ...cred, grade: 10 } });
    assert.equal(tampered.json.status, 'INVALID');
    assert.equal(tampered.json.registry.status, 'MISMATCH');

    const unknown = await call('/api/verify', { method: 'POST', body: { ...cred, registry: { receipt: randomUUID() } } });
    assert.equal(unknown.json.registry.status, 'NOT_FOUND');

    const junk = await call('/api/verify', { method: 'POST', body: { ...cred, registry: { tarId: '../../admin', receipt: '<x>' } } });
    assert.equal(junk.json.registry.status, 'REGISTERED', 'referenca e pavlefshme injorohet; përdoret ajo e serverit');
  });

  test('dikush ndryshon TAR-in në bazën e Registry-t: checksum-i on-chain e zbulon (MISMATCH)', async () => {
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const cookie = await signIn(professor);
    const r = await grade(cookie, 1, 8);
    const tar = fake.state.tars.get(r.json.registry.tarId)[0];
    tar.data.signedAt = '2020-01-01T00:00:00.000Z'; // manipulim off-chain, pa prekur blockchain-in

    const res = await call('/api/verify', { method: 'POST', body: credentialBC() });
    assert.equal(res.json.registry.integrity.onChain, 'MISMATCH');
    assert.equal(res.json.registry.status, 'MISMATCH');
  });

  test('Registry jashtë funksionit: nota nuk ruhet (502); verifikimi tregon UNAVAILABLE pa rënë', async () => {
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const cookie = await signIn(professor);
    fake.state.failWrites = true;
    const failed = await grade(cookie, 1, 8);
    assert.equal(failed.res.status, 502);
    assert.equal(failed.json.error.code, 'REGISTRY_FAILED');
    assert.equal(deps.sems.students[0].grades.PR.value, null, 'asnjë notë pa regjistrim në Compellio');

    fake.state.failWrites = false;
    assert.equal((await grade(cookie, 1, 8)).res.status, 200, 'profesori mund të riprovojë');
    const cred = credentialBC();
    await close(compellio.server);
    const down = await call('/api/verify', { method: 'POST', body: cred });
    assert.equal(down.res.status, 200);
    assert.equal(down.json.registry.status, 'UNAVAILABLE');
    assert.equal(down.json.status, 'VERIFIED', 'ankorimi on-chain mbetet provë e pavarur');
    compellio = await listen(fake.app); // që stop() të mbyllë diçka
  });
});

describe('Verifikimi sipas udhëzuesit: SHA-256(JCS) dhe checksum-i në smart contract', () => {
  test('JCS (RFC 8785): renditja e çelësave, pa hapësira, numra dhe unicode', () => {
    assert.equal(canonicalize({ b: 2, a: [3, { d: true, c: null }], 'é': 'x' }), '{"a":[3,{"c":null,"d":true}],"b":2,"é":"x"}');
    assert.equal(canonicalize({ n: 1e21, f: 0.5, z: -0 }), '{"f":0.5,"n":1e+21,"z":0}');
    assert.equal(tarChecksum({ b: 1, a: 2 }), tarChecksum({ a: 2, b: 1 }), 'rendi i çelësave nuk ndikon');
    assert.notEqual(tarChecksum({ a: 2 }), tarChecksum({ a: 3 }));
    assert.match(tarChecksum({}), /^0x[0-9a-f]{64}$/);
  });

  test('checksum-i i DCAP.Web: SHA-256 e tekstit "canonicalized" (vlera reale nga Registry lokal)', () => {
    // Kapur nga Registry-i i vërtetë (ghcr.io/compellio/dcap-web) më 9.12.2026.
    const data = { type: 'SEMS.GradeRecord', schemaVersion: 1, gradeDigest: `0x${'ab'.repeat(32)}`, signer: `0x${'11'.repeat(20)}`, signedAt: '2026-12-09T12:00:00.000Z' };
    const canonical = JSON.stringify(data);
    const real = '0x5D516E0F8D75F93923546C937B12486221320CDD6A0D965C163811B1A139A9B3';
    assert.ok(payloadChecksums(data, canonical).some((c) => c.toLowerCase() === real.toLowerCase()));
    assert.ok(!payloadChecksums({ ...data, signer: `0x${'22'.repeat(20)}` }, canonical).some((c) => c.toLowerCase() === real.toLowerCase()),
      'teksti canonicalized që nuk përputhet me payload-in nuk pranohet');
  });

  test('TarChainReader lexon checksum-in nga kontrata e TAR-it (string ose bytes32) me eth_call', async () => {
    const address = ethers.getAddress(ethers.hexlify(ethers.randomBytes(20)));
    const tarId = `urn:tar:eip155.31337:${address.slice(2).toLowerCase()}`;
    const coder = ethers.AbiCoder.defaultAbiCoder();
    const value = tarChecksum({ x: 1 });
    const calls = [];
    const rpc = express();
    rpc.post('/', express.json(), (req, res) => {
      const { to, data } = req.body.params[0];
      calls.push({ to, selector: data.slice(0, 10), version: Number(BigInt(`0x${data.slice(10)}`)) });
      if (to.toLowerCase() !== address.toLowerCase()) return res.json({ jsonrpc: '2.0', id: 1, result: '0x' });
      if (data.startsWith(ethers.id('getChecksum(uint256)').slice(0, 10))) {
        return res.json({ jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted' } });
      }
      const v = Number(BigInt(`0x${data.slice(10)}`));
      // Si kontrata reale: indeksi fillon nga 0 → versioni 2 i API-së = indeksi 1
      res.json({ jsonrpc: '2.0', id: 1, result: v === 1 ? coder.encode(['string'], [value]) : '0x' });
    });
    const s = await listen(rpc);
    try {
      const reader = new TarChainReader({ rpcUrl: s.url });
      assert.equal(await reader.checksum(tarId, 2), value, 'kalon te checksum(uint256) kur getChecksum nuk ekziston');
      assert.ok(calls.every((c) => c.to.toLowerCase() === address.toLowerCase()), 'adresa e kontratës merret nga tarId');
      assert.equal(await reader.checksum(tarId, 5), null, 'version i panjohur → null');
      assert.equal(await reader.checksum('urn:tar:jo-adrese', 1), null);
    } finally {
      await close(s.server);
    }
    await assert.rejects(new TarChainReader({ rpcUrl: 'http://127.0.0.1:9', timeoutMs: 2000 }).checksum(tarId, 1), /network/);
  });
});

describe('Compellio Registry — modaliteti mock', () => {
  test('versionet rindërtohen pas rinisjes nga të dhënat e ruajtura', async () => {
    const a = new MockCompellioClient();
    const v1 = await a.create({ n: 1 });
    const v2 = await a.update(v1.tarId, { n: 2 });
    const b = new MockCompellioClient();
    b.restore(v1, { n: 1 });
    b.restore(v2, { n: 2 });
    assert.equal((await b.getLatest(v1.tarId)).version, 2);
    assert.deepEqual((await b.getByReceipt(v1.receipt)).data, { n: 1 });
  });

  test('pas rinisjes së serverit (DAR), kredenciali vazhdon të dalë REGISTERED në Registry-n mock', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'sems-reg-'));
    try {
      const cfg = loadConfig({
        MOCK_CHAIN: 'true',
        JWT_SECRET: 'x'.repeat(40),
        DATA_ENCRYPTION_KEY: 'ab'.repeat(32),
        DATA_FILE: join(dir, 'sems.dar'),
      });
      const prof = ethers.Wallet.createRandom();
      const quiet = { auditLog: new AuditLog({ silent: true }) };
      const first = createDeps(cfg, new MockChainAuth({ professors: [prof.address] }), quiet);
      first.sems.setRegistration(DEMO_STUDENT, 'PR', true);
      const digest = ethers.id('nota-1');
      const ref = await first.registry.recordGrade({ digest, previous: ethers.ZeroHash, signer: prof.address, timestamp: 1790000000, domain: { name: 'SEMS ChainAuth', version: '1', chainId: cfg.chainId, verifyingContract: ethers.ZeroAddress } });
      first.sems.setGrade(1, 9, prof.address, { student: DEMO_STUDENT, digest, signature: '0x', timestamp: 1790000000, previous: ethers.ZeroHash, registry: ref });

      const second = createDeps(cfg, new MockChainAuth({ professors: [prof.address] }), quiet);
      assert.notEqual(second.registry, first.registry);
      const check = await second.registry.check(second.sems.registryRefFor(digest), { digest, signer: prof.address });
      assert.equal(check.status, 'REGISTERED');
      assert.equal(check.tarId, ref.tarId);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('skedar DAR i vjetër pa Urim Dragushën: studenti shtohet me notat e nënshkruara, pa prekur të tjerët', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'sems-mig-'));
    try {
      const storage = new EncryptedFile({ path: join(dir, 'sems.dar'), key: 'cd'.repeat(32) });
      const domain = { name: 'SEMS ChainAuth', version: '1', chainId: 11155111, verifyingContract: ethers.ZeroAddress };
      const old = new SemsStore({ storage, domain }).snapshot();
      old.students = old.students.filter((s) => s.wallet !== URIM_STUDENT);
      old.students[0].name = 'Ndryshuar më parë';
      storage.save(old);

      const store = new SemsStore({ storage, domain });
      assert.equal(store.students[0].name, 'Ndryshuar më parë');
      const view = store.studentView(URIM_STUDENT);
      assert.equal(view.student.name, 'Urim Dragusha');
      assert.equal(view.courses.find((c) => c.code === 'IOT').grade.value, 10);
      assert.ok(view.courses.find((c) => c.code === 'IOT').grade.proof.signature);
      assert.ok(view.summary.attendancePct > 0);
      assert.equal(new SemsStore({ storage, domain }).students.length, store.students.length, 'shtohet vetëm një herë');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('konfigurimi: bosh → mock; COMPELLIO_URL (Registry lokal) → live pa fjalëkalim; Gateway → live me kredenciale', () => {
    const base = { MOCK_CHAIN: 'true', JWT_SECRET: 'x'.repeat(40) };
    assert.equal(loadConfig(base).compellio.mode, 'mock');
    const local = loadConfig({ ...base, COMPELLIO_URL: 'http://localhost:8080' }).compellio;
    assert.equal(local.mode, 'live');
    assert.equal(local.email, '');
    // .env nga .env.example ka "COMPELLIO_CHAIN_RPC=" bosh: duhet të bjerë te zinxhiri lokal, që checksum-i on-chain të kontrollohet.
    assert.equal(loadConfig({ ...base, COMPELLIO_URL: 'http://localhost:8080', COMPELLIO_CHAIN_RPC: '' }).compellio.chainRpc, 'http://localhost:8545');
    const gw = loadConfig({ ...base, COMPELLIO_EMAIL: 'a@b.c', COMPELLIO_PASSWORD: 'p' }).compellio;
    assert.equal(gw.mode, 'live');
    assert.equal(gw.url, 'https://registry.api.gateway.compellio.com');
    assert.throws(() => loadConfig({ ...base, COMPELLIO_EMAIL: 'a@b.c' }), /COMPELLIO_PASSWORD/);
  });
});
