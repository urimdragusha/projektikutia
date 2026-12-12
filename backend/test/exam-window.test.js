import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SemsStore, normalizeExamWindow } from '../src/services/semsStore.js';
import { DEMO_PROFESSOR, URIM_STUDENT } from '../src/demoWallets.js';

// Ora e simuluar: testet nuk varen nga data e sotme.
const T = (iso) => Date.parse(iso);
const WINDOW = { registrationCloses: '2027-01-15T23:59:00Z', gradingCloses: '2027-02-10T23:59:00Z', appealDays: 3 };

function makeStore(startIso) {
  const clock = { t: T(startIso) };
  const store = new SemsStore({ examWindow: WINDOW, now: () => clock.t });
  const urim = store.studentForWallet(URIM_STUDENT);
  return { store, clock, urim };
}

const code = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.code;
  }
  return null;
};

test('afati: fazat registration → grading → closed sipas datave', () => {
  const { store, clock } = makeStore('2027-01-10T10:00:00Z');
  assert.equal(store.examStatus().phase, 'registration');
  clock.t = T('2027-01-20T10:00:00Z');
  assert.equal(store.examStatus().phase, 'grading');
  clock.t = T('2027-02-11T10:00:00Z');
  assert.equal(store.examStatus().phase, 'closed');
});

test('afati: paraqitja e provimit refuzohet pas mbylljes së paraqitjes', () => {
  const { store, clock } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'BC', true);
  clock.t = T('2027-01-16T10:00:00Z');
  assert.equal(code(() => store.setRegistration(URIM_STUDENT, 'BC', false)), 'REGISTRATION_CLOSED');
});

test('afati: pas mbylljes nota nuk vendoset pa ankesë të pranuar', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'BC', true);
  clock.t = T('2027-02-11T10:00:00Z');
  assert.equal(code(() => store.assertGradable(urim.id, 8)), 'EXAM_PERIOD_CLOSED');
});

test('ankesa: student → profesori pranon → nota ndryshohet edhe pas mbylljes së afatit', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'BC', true);
  clock.t = T('2027-02-09T10:00:00Z');
  store.setGrade(urim.id, 6, DEMO_PROFESSOR);

  clock.t = T('2027-02-11T10:00:00Z'); // afati u mbyll, por ankesa është brenda 3 ditëve
  const appeal = store.fileAppeal(URIM_STUDENT, 'BC', 'Pyetja 3 nuk është vlerësuar sipas zgjidhjes.');
  assert.equal(appeal.status, 'OPEN');
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'BC', 'Edhe një ankesë tjetër për të njëjtën notë.')), 'APPEAL_PENDING');
  assert.equal(code(() => store.assertGradable(urim.id, 7)), 'EXAM_PERIOD_CLOSED');
  assert.equal(store.professorView().openAppeals, 1);

  store.respondAppeal(appeal.id, true, 'Ke të drejtë, rishikova pyetjen 3.', DEMO_PROFESSOR);
  assert.equal(code(() => store.respondAppeal(appeal.id, false, 'Ndryshova mendje.', DEMO_PROFESSOR)), 'APPEAL_NOT_OPEN');
  assert.doesNotThrow(() => store.assertGradable(urim.id, 7));
  store.setGrade(urim.id, 7, DEMO_PROFESSOR, null, `Ankesa #${appeal.id} u pranua`);

  const bc = store.studentView(URIM_STUDENT).courses.find((c) => c.code === 'BC');
  assert.equal(bc.grade.value, 7);
  assert.equal(bc.appeal.status, 'RESOLVED');
  assert.equal(bc.appeal.resolvedGrade, 7);
  assert.equal(store.professorView().openAppeals, 0);
  // Ankesa u konsumua: afati është përsëri i mbyllur për ndryshime të tjera.
  assert.equal(code(() => store.assertGradable(urim.id, 9)), 'EXAM_PERIOD_CLOSED');
});

test('ankesa: refuzohet pas afatit të ankesës, me tekst të shkurtër ose pa notë', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'BC', 'Nuk kam notë ende në këtë lëndë.')), 'NOT_GRADED');
  store.setRegistration(URIM_STUDENT, 'BC', true);
  clock.t = T('2027-01-20T10:00:00Z');
  store.setGrade(urim.id, 8, DEMO_PROFESSOR);
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'BC', 'shkurt')), 'APPEAL_TEXT');
  clock.t = T('2027-01-24T10:00:00Z'); // 4 ditë më vonë
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'BC', 'Ankesë pas afatit të lejuar.')), 'APPEAL_WINDOW_CLOSED');
  assert.equal(store.studentView(URIM_STUDENT).courses.find((c) => c.code === 'BC').canAppeal, false);
});

test('ankesa: e refuzuara nuk lejon ankesë të dytë për të njëjtën notë', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'BC', true);
  clock.t = T('2027-01-20T10:00:00Z');
  store.setGrade(urim.id, 8, DEMO_PROFESSOR);
  const a = store.fileAppeal(URIM_STUDENT, 'BC', 'Kërkoj rishikimin e provimit.');
  assert.equal(code(() => store.respondAppeal(a.id, false, 'ok', DEMO_PROFESSOR)), 'RESPONSE_REQUIRED');
  store.respondAppeal(a.id, false, 'Vlerësimi është sipas skemës.', DEMO_PROFESSOR);
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'BC', 'Kërkoj rishikimin përsëri.')), 'APPEAL_EXISTS');
});

test('ankesa: profesori nuk i përgjigjet ankesës së një lënde tjetër', () => {
  const { store, urim } = makeStore('2027-01-10T10:00:00Z');
  const kr = urim.grades.KR;
  kr.at = new Date(T('2027-01-09T10:00:00Z')).toISOString(); // nota KR e vendosur nga profesori i KR
  const a = store.fileAppeal(URIM_STUDENT, 'KR', 'Ankesë për Kriptografinë e Aplikuar.');
  assert.equal(code(() => store.respondAppeal(a.id, true, 'E pranoj ankesën.', DEMO_PROFESSOR)), 'NOT_YOUR_COURSE');
});

test('ankesat ruhen në DAR dhe kthehen pas rinisjes', () => {
  let saved = null;
  const storage = { load: () => saved, save: (s) => (saved = JSON.parse(JSON.stringify(s))) };
  const now = () => T('2027-01-20T10:00:00Z');
  const a = new SemsStore({ storage, examWindow: WINDOW, now });
  const urim = a.studentForWallet(URIM_STUDENT);
  urim.registered.add('BC');
  a.setGrade(urim.id, 9, DEMO_PROFESSOR);
  a.fileAppeal(URIM_STUDENT, 'BC', 'Ankesë që duhet të mbijetojë rinisjen.');
  const b = new SemsStore({ storage, examWindow: WINDOW, now });
  assert.equal(b.studentView(URIM_STUDENT).courses.find((c) => c.code === 'BC').appeal.status, 'OPEN');
});

test('afati: konfigurim i pavlefshëm ndalon nisjen (fail-fast)', () => {
  assert.throws(() => normalizeExamWindow({ registrationCloses: '2027-03-01', gradingCloses: '2027-02-01' }));
  assert.throws(() => normalizeExamWindow({ gradingCloses: 'jo-datë' }));
  assert.throws(() => normalizeExamWindow({ appealDays: 0 }));
});
