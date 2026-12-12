import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { loadConfig } from '../src/config/index.js';
import { MockChainAuth } from '../src/services/blockchain.js';
import { AuditLog } from '../src/services/auditLog.js';
import { NonceStore } from '../src/services/nonceStore.js';
import { createApp, createDeps } from '../src/app.js';

const FRONTEND = 'http://localhost:5173';

const config = loadConfig({
  NODE_ENV: 'test',
  MOCK_CHAIN: 'true',
  FRONTEND_URL: FRONTEND,
  JWT_SECRET: 'test-secret-'.padEnd(64, 'x'),
  // Afat i hapur gjatë testeve, pavarësisht datës së sotme (afati testohet te exam-window.test.js).
  EXAM_REGISTRATION_CLOSES: '2099-01-01T00:00:00Z',
  EXAM_GRADING_CLOSES: '2099-02-01T00:00:00Z',
  AUTH_RATE_LIMIT: '1000',
  API_RATE_LIMIT: '1000',
});

const student = ethers.Wallet.createRandom();
const professor = ethers.Wallet.createRandom();
const stranger = ethers.Wallet.createRandom();

let server;
let baseUrl;
let deps;
let chain;

async function startApp() {
  chain = new MockChainAuth({ students: [student.address], professors: [professor.address] });
  deps = createDeps(config, chain, { auditLog: new AuditLog({ silent: true }) });
  const app = createApp(deps);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}

async function stopApp() {
  await new Promise((resolve) => server.close(resolve));
}

async function call(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  return { res, json };
}

async function getChallenge(wallet) {
  const { res, json } = await call(`/api/auth/nonce/${wallet.address.toLowerCase()}`);
  assert.equal(res.status, 200);
  return json;
}

async function signIn(wallet) {
  const challenge = await getChallenge(wallet);
  const signature = await wallet.signMessage(challenge.message);
  const result = await call('/api/auth/verify', {
    method: 'POST',
    body: { message: challenge.message, signature, address: wallet.address },
  });
  const setCookie = result.res.headers.getSetCookie();
  const cookie = setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith(`${config.cookie.name}=`));
  return { ...result, challenge, signature, setCookie, cookie };
}

/** Profesori nënshkruan notën me EIP-712; nëse përgatitja refuzohet, kthen përgjigjen e refuzimit. */
async function signedGrade(wallet, cookie, studentId, grade, reason) {
  const prep = await call('/api/sems/grade/prepare', { method: 'POST', cookie, body: { studentId, grade, reason } });
  if (prep.res.status !== 200) return prep;
  const { domain, types, message } = prep.json;
  const signature = await wallet.signTypedData(domain, types, message);
  return call('/api/sems/grade', { method: 'POST', cookie, body: { studentId, grade, reason, timestamp: message.timestamp, signature } });
}

describe('SEMS — Autentifikimi Zero-Trust pa fjalëkalime', () => {
  before(startApp);
  after(stopApp);
  beforeEach(async () => {
    await stopApp();
    await startApp();
  });

  test('Mesazhi SIWE lidh domain-in, adresën e normalizuar, Chain ID dhe nonce 16-byte', async () => {
    const c = await getChallenge(professor);
    assert.equal(c.address, professor.address, 'adresa duhet të jetë e normalizuar (checksum)');
    assert.match(c.nonce, /^[0-9a-f]{32}$/);
    assert.ok(c.message.startsWith('localhost:5173 wants you to sign in with your Ethereum account:\n' + professor.address));
    assert.match(c.message, /^URI: http:\/\/localhost:5173$/m);
    assert.match(c.message, /^Chain ID: 11155111$/m);
    assert.match(c.message, new RegExp(`^Nonce: ${c.nonce}$`, 'm'));
    assert.match(c.message, /^Expiration Time: /m);
    assert.equal(new Date(c.expiresAt) - new Date(c.issuedAt), 5 * 60 * 1000);

    const bad = await call('/api/auth/nonce/0x123');
    assert.equal(bad.res.status, 400);
    assert.equal(bad.json.error.code, 'INVALID_ADDRESS');
  });

  test('1) Nënshkrim i vlefshëm + përdorues i autorizuar → cookie HttpOnly dhe qasje në SEMS', async () => {
    const login = await signIn(professor);
    assert.equal(login.res.status, 200);
    const { expiresAt, ...identity } = login.json;
    assert.deepEqual(identity, { address: professor.address, role: 'PROFESSOR' });
    const ttl = new Date(expiresAt).getTime() - Date.now();
    assert.ok(ttl > 14 * 60 * 1000 && ttl <= 15 * 60 * 1000, 'JWT jetëshkurtër: 15 minuta');

    const raw = login.setCookie.find((c) => c.startsWith(`${config.cookie.name}=`));
    assert.ok(raw, 'cookie e sesionit duhet të vendoset');
    assert.match(raw, /HttpOnly/i);
    assert.match(raw, /SameSite=Strict/i);
    assert.match(raw, /Max-Age=900/);
    assert.ok(!('token' in login.json), 'JWT nuk duhet të kthehet kurrë në trupin JSON');

    const me = await call('/api/auth/me', { cookie: login.cookie });
    assert.equal(me.res.status, 200);
    assert.equal(me.json.address, professor.address);

    const view = await call('/api/sems/me', { cookie: login.cookie });
    assert.equal(view.res.status, 200);
    assert.equal(view.json.role, 'PROFESSOR');
    assert.equal(view.json.course.name, 'Programimi për rrjete');
    assert.equal(view.json.students.length, 9, '8 studentë fillestarë + Urim Dragusha');

    const noCookie = await call('/api/sems/me');
    assert.equal(noCookie.res.status, 401);
  });

  test('2) Replay Attack → ripërdorimi i të njëjtit nonce/nënshkrim refuzohet', async () => {
    const first = await signIn(professor);
    assert.equal(first.res.status, 200);

    const replay = await call('/api/auth/verify', {
      method: 'POST',
      body: { message: first.challenge.message, signature: first.signature, address: professor.address },
    });
    assert.equal(replay.res.status, 401);
    assert.equal(replay.json.error.code, 'NONCE_INVALID');
    assert.equal(replay.res.headers.getSetCookie().length, 0, 'asnjë cookie për replay');
  });

  test('2b) Nonce konsumohet edhe kur nënshkrimi dështon (asnjë provë e dytë)', async () => {
    const c = await getChallenge(professor);
    const forged = await stranger.signMessage(c.message);
    const r1 = await call('/api/auth/verify', { method: 'POST', body: { message: c.message, signature: forged } });
    assert.equal(r1.res.status, 401);
    assert.equal(r1.json.error.code, 'SIGNATURE_MISMATCH');

    const genuine = await professor.signMessage(c.message);
    const r2 = await call('/api/auth/verify', { method: 'POST', body: { message: c.message, signature: genuine } });
    assert.equal(r2.res.status, 401);
    assert.equal(r2.json.error.code, 'NONCE_INVALID');
  });

  test('2c) Mesazh i manipuluar (p.sh. domain phishing) refuzohet', async () => {
    const c = await getChallenge(professor);
    const tampered = c.message.replace('localhost:5173', 'evil.example');
    const signature = await professor.signMessage(tampered);
    const r = await call('/api/auth/verify', { method: 'POST', body: { message: tampered, signature } });
    assert.equal(r.res.status, 401);
    assert.equal(r.json.error.code, 'MESSAGE_TAMPERED');
  });

  test('2d) Nonce i skaduar refuzohet', async () => {
    // Ora e kontrolluar: rinisim app-in me një NonceStore që përdor kohë fiktive.
    let fakeNow = Date.now();
    await stopApp();
    chain = new MockChainAuth({ students: [student.address], professors: [professor.address] });
    const store = new NonceStore({ ttlMs: config.nonceTtlMs, now: () => fakeNow });
    deps = createDeps(config, chain, { auditLog: new AuditLog({ silent: true }), nonceStore: store });
    const app = createApp(deps);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const c = await getChallenge(professor);
    const signature = await professor.signMessage(c.message);
    fakeNow += 5 * 60 * 1000 + 1;
    const r = await call('/api/auth/verify', { method: 'POST', body: { message: c.message, signature } });
    assert.equal(r.res.status, 401);
    assert.equal(r.json.error.code, 'NONCE_INVALID');
  });

  test('3) Portofol i paautorizuar → 403 Forbidden', async () => {
    const r = await signIn(stranger);
    assert.equal(r.res.status, 403);
    assert.equal(r.json.error.code, 'NOT_AUTHORIZED');
    assert.match(r.json.error.message, /nuk është i regjistruar në blockchain/);
    assert.equal(r.cookie, undefined, 'asnjë sesion për portofol të paautorizuar');
  });

  test('4) Kill-Switch në mes të sesionit → setRole(adresa, 0) bllokon menjëherë vendosjen e notës', async () => {
    const login = await signIn(professor);
    assert.equal(login.res.status, 200);

    const ok = await signedGrade(professor, login.cookie, 3, 8);
    assert.equal(ok.res.status, 200);
    assert.equal(deps.sems.students[2].grades.BC.value, 8);
    assert.equal(deps.sems.students[2].grades.BC.by, professor.address);

    // Qasja hiqet on-chain (JWT mbetet kriptografikisht i vlefshëm).
    chain.setRole(professor.address, null);

    const blocked = await signedGrade(professor, login.cookie, 3, 10);
    assert.equal(blocked.res.status, 403);
    assert.equal(blocked.json.error.code, 'ACCESS_REVOKED');
    assert.equal(deps.sems.students[2].grades.BC.value, 8, 'nota NUK duhet të ndryshojë pas heqjes së qasjes');

    // Edhe pas rikthimit të rolit, token-i i vjetër mbetet i revokuar (jti në listën e zezë).
    chain.setRole(professor.address, 'PROFESSOR');
    const stale = await call('/api/sems/me', { cookie: login.cookie });
    assert.equal(stale.res.status, 401);
    assert.equal(stale.json.error.code, 'SESSION_REVOKED');
  });

  test('5) Studenti sheh vetëm notat e veta dhe nuk mund të vendosë nota', async () => {
    const login = await signIn(student);
    assert.equal(login.res.status, 200);
    assert.equal(login.json.role, 'STUDENT');

    const view = await call('/api/sems/me', { cookie: login.cookie });
    assert.equal(view.res.status, 200);
    assert.equal(view.json.role, 'STUDENT');
    assert.equal(view.json.courses.length, 6);
    assert.ok(!('students' in view.json), 'studenti nuk sheh listën e të tjerëve');

    const denied = await call('/api/sems/grade', { method: 'POST', cookie: login.cookie, body: { studentId: 1, grade: 10 } });
    assert.equal(denied.res.status, 403);
    assert.equal(denied.json.error.code, 'PROFESSOR_ONLY');
  });

  test('6) Studenti paraqet provimin → profesori vendos notën → studenti e sheh me adresën e profesorit', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    const prof = await signIn(professor);

    // Pa paraqitje provimi nuk ka notë.
    const early = await call('/api/sems/grade/prepare', { method: 'POST', cookie: prof.cookie, body: { studentId: 1, grade: 9 } });
    assert.equal(early.res.status, 409);
    assert.equal(early.json.error.code, 'NOT_REGISTERED');

    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const set = await signedGrade(professor, prof.cookie, 1, 9);
    assert.equal(set.res.status, 200);

    const bc = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');
    assert.equal(bc.grade.value, 9);
    assert.equal(bc.grade.by, professor.address);

    const bad = await signedGrade(professor, prof.cookie, 1, 11);
    assert.equal(bad.res.status, 400);
  });

  test('7) Paraqitja e provimit (student) dhe vijueshmëria (profesor)', async () => {
    const stu = await signIn(student);
    const reg = await call('/api/sems/exam-registration', { method: 'POST', cookie: stu.cookie, body: { course: 'IOT', register: true } });
    assert.equal(reg.res.status, 200);
    let view = await call('/api/sems/me', { cookie: stu.cookie });
    assert.equal(view.json.courses.find((c) => c.code === 'IOT').registered, true);

    const prof = await signIn(professor);
    const asProf = await call('/api/sems/exam-registration', { method: 'POST', cookie: prof.cookie, body: { course: 'IOT', register: true } });
    assert.equal(asProf.res.status, 403);

    const lec = await call('/api/sems/lecture', { method: 'POST', cookie: prof.cookie, body: {} });
    assert.equal(lec.json.lecture, 10);
    const me = (await call('/api/sems/me', { cookie: stu.cookie })).json;
    const studentId = deps.sems.studentForWallet(student.address).id;
    const mark = await call('/api/sems/attendance', { method: 'POST', cookie: prof.cookie, body: { lecture: 10, studentId, present: true } });
    assert.equal(mark.res.status, 200);
    view = await call('/api/sems/me', { cookie: stu.cookie });
    const bcBefore = me.courses.find((c) => c.code === 'PR').attendance;
    const bcAfter = view.json.courses.find((c) => c.code === 'PR').attendance;
    assert.equal(bcAfter.held, 10);
    assert.equal(bcAfter.attended, bcBefore.attended + 1);

    const denied = await call('/api/sems/lecture', { method: 'POST', cookie: stu.cookie, body: {} });
    assert.equal(denied.res.status, 403);
  });

  test('8) Nota e nënshkruar EIP-712 ankorohet (vetëm hash) dhe verifikohet publikisht pa kyçje', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const prof = await signIn(professor);

    const set = await signedGrade(professor, prof.cookie, 1, 9);
    assert.equal(set.res.status, 200);
    assert.equal(set.json.anchored, true);
    assert.match(set.json.digest, /^0x[0-9a-f]{64}$/);

    // Në kontratë ruhet vetëm digest-i + nënshkruesi, jo emri/nota.
    const anchor = chain.anchors.get(set.json.digest);
    assert.equal(anchor.professor, professor.address);

    // Studenti merr kredencialin për ta ndarë; verifikimi është publik (pa cookie).
    const bc = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');
    assert.equal(bc.credential.grade, 9);
    const ok = await call('/api/verify', { method: 'POST', body: bc.credential });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.json.status, 'VERIFIED');
    assert.equal(ok.json.signer, professor.address);
    assert.equal(ok.json.digest, set.json.digest);
    assert.ok(!('name' in ok.json) && !JSON.stringify(ok.json).includes('Arbër'), 'verifikimi nuk zbulon emra');
  });

  test('8b) Kredenciali i manipuluar (nota 9 → 10) dështon verifikimin publik', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const prof = await signIn(professor);
    await signedGrade(professor, prof.cookie, 1, 9);
    const { credential } = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');

    const forged = await call('/api/verify', { method: 'POST', body: { ...credential, grade: 10 } });
    assert.equal(forged.res.status, 200);
    assert.equal(forged.json.status, 'INVALID');

    const garbage = await call('/api/verify', { method: 'POST', body: { ...credential, signature: '0x1234' } });
    assert.equal(garbage.json.status, 'INVALID');

    const malformed = await call('/api/verify', { method: 'POST', body: { grade: 'dhjete' } });
    assert.equal(malformed.res.status, 400);
    assert.equal(malformed.json.error.code, 'INVALID_CREDENTIAL');
  });

  test('8c) Nënshkrim nga portofol tjetër, i skaduar ose i ripërdorur refuzohet', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const prof = await signIn(professor);

    const prep = await call('/api/sems/grade/prepare', { method: 'POST', cookie: prof.cookie, body: { studentId: 1, grade: 8 } });
    const { domain, types, message } = prep.json;
    const body = (timestamp, signature) => ({ studentId: 1, grade: 8, timestamp, signature });

    const foreign = await stranger.signTypedData(domain, types, message);
    const mismatch = await call('/api/sems/grade', { method: 'POST', cookie: prof.cookie, body: body(message.timestamp, foreign) });
    assert.equal(mismatch.res.status, 403);
    assert.equal(mismatch.json.error.code, 'SIGNER_MISMATCH');

    const missing = await call('/api/sems/grade', { method: 'POST', cookie: prof.cookie, body: { studentId: 1, grade: 8 } });
    assert.equal(missing.res.status, 400);
    assert.equal(missing.json.error.code, 'SIGNATURE_REQUIRED');

    const mine = await professor.signTypedData(domain, types, message);
    const stale = await call('/api/sems/grade', { method: 'POST', cookie: prof.cookie, body: body(message.timestamp - 3600, mine) });
    assert.equal(stale.res.status, 400);
    assert.equal(stale.json.error.code, 'SIGNATURE_EXPIRED');
    assert.equal(deps.sems.students[0].grades.BC.value, null, 'asnjë notë pa nënshkrim të vlefshëm');

    const first = await call('/api/sems/grade', { method: 'POST', cookie: prof.cookie, body: body(message.timestamp, mine) });
    assert.equal(first.res.status, 200);
    const replay = await call('/api/sems/grade', { method: 'POST', cookie: prof.cookie, body: body(message.timestamp, mine) });
    assert.equal(replay.res.status, 409);
    assert.equal(replay.json.error.code, 'DUPLICATE_SIGNATURE');
  });

  test('8d) Kill-Switch: profesori i revokuar nuk ankoron dot; kredenciali i vjetër mbetet VERIFIED por shënohet', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const prof = await signIn(professor);
    await signedGrade(professor, prof.cookie, 1, 9);
    const { credential } = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');

    chain.setRole(professor.address, null);
    const after = await call('/api/verify', { method: 'POST', body: credential });
    assert.equal(after.json.status, 'VERIFIED', 'ankorimi ndodhi kur ai ishte profesor');
    assert.equal(after.json.signerIsProfessorNow, false);

    await assert.rejects(
      chain.anchorGrade(ethers.id('tjeter'), ethers.ZeroHash, professor.signingKey.sign(ethers.id('tjeter')).serialized),
      (err) => err.code === 'ANCHOR_REJECTED',
    );
  });

  test('9) Ndryshimi i notës kërkon arsye, lidhet me versionin paraprak dhe ankorohet me histori lineare', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    deps.sems.setRegistration(DEMO_STUDENT, 'PR', true);
    const prof = await signIn(professor);

    const first = await signedGrade(professor, prof.cookie, 1, 8);
    assert.equal(first.res.status, 200);

    const noReason = await signedGrade(professor, prof.cookie, 1, 10);
    assert.equal(noReason.res.status, 400);
    assert.equal(noReason.json.error.code, 'REASON_REQUIRED');
    const noChange = await signedGrade(professor, prof.cookie, 1, 8, 'asnjë ndryshim');
    assert.equal(noChange.json.error.code, 'NO_CHANGE');
    assert.equal(deps.sems.students[0].grades.BC.value, 8, 'pa arsye nota nuk ndryshon');

    const revised = await signedGrade(professor, prof.cookie, 1, 10, 'Gabim në përmbledhjen e pikëve');
    assert.equal(revised.res.status, 200);

    // Zinxhiri on-chain: versioni i ri tregon te paraprak; paraprak tregon te pasardhësi.
    const newer = await chain.getAnchor(revised.json.digest);
    const older = await chain.getAnchor(first.json.digest);
    assert.equal(newer.previous, first.json.digest);
    assert.equal(older.next, revised.json.digest);

    // Historia ruhet (nota e vjetër nuk fshihet) dhe kredenciali i ri mban arsyen.
    const bc = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');
    assert.equal(bc.grade.value, 10);
    assert.equal(bc.grade.history.length, 1);
    assert.equal(bc.grade.history[0].value, 8);
    assert.equal(bc.credential.reason, 'Gabim në përmbledhjen e pikëve');

    const now = await call('/api/verify', { method: 'POST', body: bc.credential });
    assert.equal(now.json.status, 'VERIFIED');
    assert.equal(now.json.superseded, false);
    assert.equal(now.json.revision.reason, 'Gabim në përmbledhjen e pikëve');

    const old = bc.grade.history[0].proof;
    const oldCred = { student: old.student, course: 'PR', grade: 8, timestamp: old.timestamp, previous: old.previous, reason: '', signature: old.signature };
    const stale = await call('/api/verify', { method: 'POST', body: oldCred });
    assert.equal(stale.json.status, 'VERIFIED');
    assert.equal(stale.json.superseded, true, 'versioni i vjetër shënohet si i zëvendësuar');

    // Arsyeja është e angazhuar në hash: ndryshimi i saj e prish kredencialin.
    const forged = await call('/api/verify', { method: 'POST', body: { ...bc.credential, reason: 'arsye tjetër' } });
    assert.equal(forged.json.status, 'INVALID');
  });

  test('10) Notat e profesorëve të tjerë shfaqen të nënshkruara dhe verifikohen', async () => {
    const { DEMO_STUDENT } = await import('../src/demoWallets.js');
    const { seedProfessor } = await import('../src/services/gradeProof.js');
    const kr = deps.sems.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'IOT');
    assert.equal(kr.grade.value, 9);
    assert.equal(kr.grade.byName, 'Prof. Dr. Bujar Krasniqi');
    assert.equal(kr.grade.by, seedProfessor('IOT').address);
    assert.equal(kr.grade.proof.seed, true);

    const check = await call('/api/verify', { method: 'POST', body: kr.credential });
    assert.equal(check.json.status, 'VERIFIED');
    assert.equal(check.json.signer, seedProfessor('IOT').address);
  });

  test('11) Vijueshmëria kyçet: pas mbylljes së orës askush nuk e ndryshon më', async () => {
    const prof = await signIn(professor);
    const studentId = deps.sems.studentForWallet(student.address).id;

    const old = await call('/api/sems/attendance', { method: 'POST', cookie: prof.cookie, body: { lecture: 1, studentId, present: true } });
    assert.equal(old.res.status, 409, 'orët e kaluara janë të kyçura');
    assert.equal(old.json.error.code, 'ATTENDANCE_LOCKED');

    const lec = await call('/api/sems/lecture', { method: 'POST', cookie: prof.cookie, body: {} });
    const n = lec.json.lecture;
    const open = await call('/api/sems/attendance', { method: 'POST', cookie: prof.cookie, body: { lecture: n, studentId, present: true } });
    assert.equal(open.res.status, 200);

    const lock = await call('/api/sems/attendance/lock', { method: 'POST', cookie: prof.cookie, body: { lecture: n } });
    assert.equal(lock.res.status, 200);
    const after = await call('/api/sems/attendance', { method: 'POST', cookie: prof.cookie, body: { lecture: n, studentId, present: false } });
    assert.equal(after.res.status, 409);
    assert.equal(after.json.error.code, 'ATTENDANCE_LOCKED');
    assert.equal(deps.sems.professorView().lectures.find((l) => l.n === n).present.includes(studentId), true);

    const again = await call('/api/sems/attendance/lock', { method: 'POST', cookie: prof.cookie, body: { lecture: n } });
    assert.equal(again.res.status, 409);

    const stu = await signIn(student);
    const denied = await call('/api/sems/attendance/lock', { method: 'POST', cookie: stu.cookie, body: { lecture: n } });
    assert.equal(denied.res.status, 403);
  });

  test('Logout fshin cookie-n dhe e bën token-in e pavlefshëm', async () => {
    const login = await signIn(professor);
    const out = await call('/api/auth/logout', { method: 'POST', cookie: login.cookie, body: {} });
    assert.equal(out.res.status, 200);
    assert.ok(out.res.headers.getSetCookie().some((c) => c.startsWith(`${config.cookie.name}=;`)));
    const after = await call('/api/auth/me', { cookie: login.cookie });
    assert.equal(after.res.status, 401);
  });

  test('JWT i falsifikuar ose cookie e manipuluar refuzohet', async () => {
    const forged = `${config.cookie.name}=eyJhbGciOiJub25lIn0.eyJzdWIiOiIweDAwIn0.`;
    const r = await call('/api/sems/me', { cookie: forged });
    assert.equal(r.res.status, 401);
  });

  test('Forcimi HTTP: helmet, CORS i kufizuar, JSON i detyrueshëm dhe limit i madhësisë', async () => {
    const r = await fetch(`${baseUrl}/api/config`, { headers: { Origin: FRONTEND } });
    assert.equal(r.headers.get('access-control-allow-origin'), FRONTEND);
    assert.equal(r.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store');

    const evil = await fetch(`${baseUrl}/api/config`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);

    const form = await fetch(`${baseUrl}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'message=x&signature=y',
    });
    assert.equal(form.status, 415);

    const big = await call('/api/auth/verify', { method: 'POST', body: { message: 'x'.repeat(20_000), signature: '0x' } });
    assert.equal(big.res.status, 413);
  });

  test('Fail-closed: nëse RPC dështon, qasja refuzohet me 503', async () => {
    const login = await signIn(professor);
    chain.getRole = async () => {
      const { ChainUnavailableError } = await import('../src/utils/errors.js');
      throw new ChainUnavailableError(new Error('rpc down'));
    };
    const r = await call('/api/sems/me', { cookie: login.cookie });
    assert.equal(r.res.status, 503);
    assert.equal(r.json.error.code, 'CHAIN_UNAVAILABLE');
  });
});
