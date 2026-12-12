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
  store.setRegistration(URIM_STUDENT, 'PR', true);
  clock.t = T('2027-01-16T10:00:00Z');
  assert.equal(code(() => store.setRegistration(URIM_STUDENT, 'PR', false)), 'REGISTRATION_CLOSED');
});

test('afati: pas mbylljes nota nuk vendoset pa ankesë të pranuar', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'PR', true);
  clock.t = T('2027-02-11T10:00:00Z');
  assert.equal(code(() => store.assertGradable(urim.id, 8)), 'EXAM_PERIOD_CLOSED');
});

test('ankesa: student → profesori pranon → nota ndryshohet edhe pas mbylljes së afatit', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'PR', true);
  clock.t = T('2027-02-09T10:00:00Z');
  store.setGrade(urim.id, 6, DEMO_PROFESSOR);

  clock.t = T('2027-02-11T10:00:00Z'); // afati u mbyll, por ankesa është brenda 3 ditëve
  const appeal = store.fileAppeal(URIM_STUDENT, 'PR', 'Pyetja 3 nuk është vlerësuar sipas zgjidhjes.');
  assert.equal(appeal.status, 'OPEN');
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'PR', 'Edhe një ankesë tjetër për të njëjtën notë.')), 'APPEAL_PENDING');
  assert.equal(code(() => store.assertGradable(urim.id, 7)), 'EXAM_PERIOD_CLOSED');
  assert.equal(store.professorView().openAppeals, 1);

  store.respondAppeal(appeal.id, true, 'Ke të drejtë, rishikova pyetjen 3.', DEMO_PROFESSOR);
  assert.equal(code(() => store.respondAppeal(appeal.id, false, 'Ndryshova mendje.', DEMO_PROFESSOR)), 'APPEAL_NOT_OPEN');
  assert.doesNotThrow(() => store.assertGradable(urim.id, 7));
  store.setGrade(urim.id, 7, DEMO_PROFESSOR, null, `Ankesa #${appeal.id} u pranua`);

  const bc = store.studentView(URIM_STUDENT).courses.find((c) => c.code === 'PR');
  assert.equal(bc.grade.value, 7);
  assert.equal(bc.appeal.status, 'RESOLVED');
  assert.equal(bc.appeal.resolvedGrade, 7);
  assert.equal(store.professorView().openAppeals, 0);
  // Ankesa u konsumua: afati është përsëri i mbyllur për ndryshime të tjera.
  assert.equal(code(() => store.assertGradable(urim.id, 9)), 'EXAM_PERIOD_CLOSED');
});

test('ankesa: refuzohet pas afatit të ankesës, me tekst të shkurtër ose pa notë', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'PR', 'Nuk kam notë ende në këtë lëndë.')), 'NOT_GRADED');
  store.setRegistration(URIM_STUDENT, 'PR', true);
  clock.t = T('2027-01-20T10:00:00Z');
  store.setGrade(urim.id, 8, DEMO_PROFESSOR);
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'PR', 'shkurt')), 'APPEAL_TEXT');
  clock.t = T('2027-01-24T10:00:00Z'); // 4 ditë më vonë
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'PR', 'Ankesë pas afatit të lejuar.')), 'APPEAL_WINDOW_CLOSED');
  assert.equal(store.studentView(URIM_STUDENT).courses.find((c) => c.code === 'PR').canAppeal, false);
});

test('ankesa: e refuzuara nuk lejon ankesë të dytë për të njëjtën notë', () => {
  const { store, clock, urim } = makeStore('2027-01-10T10:00:00Z');
  store.setRegistration(URIM_STUDENT, 'PR', true);
  clock.t = T('2027-01-20T10:00:00Z');
  store.setGrade(urim.id, 8, DEMO_PROFESSOR);
  const a = store.fileAppeal(URIM_STUDENT, 'PR', 'Kërkoj rishikimin e provimit.');
  assert.equal(code(() => store.respondAppeal(a.id, false, 'ok', DEMO_PROFESSOR)), 'RESPONSE_REQUIRED');
  store.respondAppeal(a.id, false, 'Vlerësimi është sipas skemës.', DEMO_PROFESSOR);
  assert.equal(code(() => store.fileAppeal(URIM_STUDENT, 'PR', 'Kërkoj rishikimin përsëri.')), 'APPEAL_EXISTS');
});

test('ankesa: profesori nuk i përgjigjet ankesës së një lënde tjetër', () => {
  const { store, urim } = makeStore('2027-01-10T10:00:00Z');
  const iot = urim.grades.IOT;
  iot.at = new Date(T('2027-01-09T10:00:00Z')).toISOString(); // nota IOT e vendosur nga profesori i IOT
  const a = store.fileAppeal(URIM_STUDENT, 'IOT', 'Ankesë për Internet of Things.');
  assert.equal(code(() => store.respondAppeal(a.id, true, 'E pranoj ankesën.', DEMO_PROFESSOR)), 'NOT_YOUR_COURSE');
});

test('ankesat ruhen në DAR dhe kthehen pas rinisjes', () => {
  let saved = null;
  const storage = { load: () => saved, save: (s) => (saved = JSON.parse(JSON.stringify(s))) };
  const now = () => T('2027-01-20T10:00:00Z');
  const a = new SemsStore({ storage, examWindow: WINDOW, now });
  const urim = a.studentForWallet(URIM_STUDENT);
  urim.registered.add('PR');
  a.setGrade(urim.id, 9, DEMO_PROFESSOR);
  a.fileAppeal(URIM_STUDENT, 'PR', 'Ankesë që duhet të mbijetojë rinisjen.');
  const b = new SemsStore({ storage, examWindow: WINDOW, now });
  assert.equal(b.studentView(URIM_STUDENT).courses.find((c) => c.code === 'PR').appeal.status, 'OPEN');
});

test('afati: konfigurim i pavlefshëm ndalon nisjen (fail-fast)', () => {
  assert.throws(() => normalizeExamWindow({ registrationCloses: '2027-03-01', gradingCloses: '2027-02-01' }));
  assert.throws(() => normalizeExamWindow({ gradingCloses: 'jo-datë' }));
  assert.throws(() => normalizeExamWindow({ appealDays: 0 }));
});

test('plani mësimor: semestrat e kaluar kanë lëndët reale me profesorët dhe notat', () => {
  const view = new SemsStore().studentView(URIM_STUDENT);
  assert.equal(view.courses.length, 6);
  assert.equal(view.courses.find((c) => c.code === 'PR').name, 'Programimi për rrjete');
  const first = view.semesters.history.find((s) => s.number === 1);
  assert.equal(first.courses.length, 6);
  assert.equal(first.courses[0].name, 'Algjebra lineare me Kalkulus 1');
  assert.ok(first.courses.every((c) => c.grade >= 6 && c.grade <= 10));
  assert.ok(first.average >= 6 && first.average <= 10);
  assert.equal(view.semesters.current.courses.find((c) => c.code === 'IOT').grade, 10);
});

test('DAR me lëndët e vjetra demo krijohet nga e para pa u rrëzuar', () => {
  let saved = { version: 1, students: [{ id: 1, grades: { BC: {} }, registered: [] }], lectures: { BC: [] }, usedDigests: [] };
  const storage = { load: () => saved, save: (s) => (saved = s) };
  const store = new SemsStore({ storage });
  assert.equal(store.students.length, 9);
  assert.deepEqual(saved.courses, ['PRK', 'IOT', 'PR', 'PSS', 'PRA5', 'TSM']);
});
