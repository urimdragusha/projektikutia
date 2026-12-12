import { ethers } from 'ethers';
import { badRequest, notFound, HttpError } from '../utils/errors.js';
import { DEMO_STUDENT, URIM_STUDENT } from '../demoWallets.js';
import { ZERO_HASH, buildGradeMessage, gradeDigest, seedProfessor, studentAddressFor } from './gradeProof.js';

// Të dhëna fiktive.
export const COURSES = Object.freeze([
  { code: 'BC', name: 'Teknologjitë Blockchain', professor: 'Prof. Dr. Agron Rexha', exam: { date: '2027-01-20T10:00', room: 'Salla 312' } },
  { code: 'KR', name: 'Kriptografia e Aplikuar', professor: 'Prof. Asoc. Mimoza Leka', exam: { date: '2027-01-24T12:00', room: 'Salla 205' } },
  { code: 'RR', name: 'Siguria e Rrjetave Kompjuterike', professor: 'Prof. Dr. Ilir Dema', exam: { date: '2027-01-28T09:00', room: 'Amfiteatri A' } },
]);

export const EXAM_PERIOD = 'Afati i Janarit 2027';

/**
 * Afati i provimeve ka data reale, jo vetëm emër:
 *  - `registration`: studentët paraqesin/anulojnë provimet deri në `registrationCloses`;
 *  - `grading`: paraqitja është mbyllur, profesori vendos notat deri në `gradingCloses`;
 *  - `closed`: afati është mbyllur — nota vendoset ose ndryshohet VETËM përmes një ankese të pranuar.
 * Datat ndryshohen te backend\.env (EXAM_REGISTRATION_CLOSES, EXAM_GRADING_CLOSES, APPEAL_DAYS),
 * p.sh. për ta treguar në demo mbylljen e afatit.
 */
export const DEFAULT_EXAM_WINDOW = Object.freeze({
  name: EXAM_PERIOD,
  registrationCloses: '2027-01-15T23:59:00+01:00',
  gradingCloses: '2027-02-10T23:59:00+01:00',
  appealDays: 3,
});
export const APPEAL_TEXT_MIN = 10;
export const APPEAL_TEXT_MAX = 500;
export const APPEAL_RESPONSE_MIN = 5;
export const APPEAL_RESPONSE_MAX = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (ms) => {
  const d = new Date(ms);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
};

/** Bashkon datat nga konfigurimi me ato të parazgjedhura dhe i validon (fail-fast). */
export function normalizeExamWindow(input = {}) {
  const given = Object.fromEntries(Object.entries(input ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  const w = { ...DEFAULT_EXAM_WINDOW, ...given };
  const registrationCloses = Date.parse(w.registrationCloses);
  const gradingCloses = Date.parse(w.gradingCloses);
  if (!Number.isFinite(registrationCloses) || !Number.isFinite(gradingCloses)) {
    throw new Error('Afati i provimeve: EXAM_REGISTRATION_CLOSES / EXAM_GRADING_CLOSES duhet të jenë data (p.sh. 2027-01-15T23:59).');
  }
  if (registrationCloses >= gradingCloses) {
    throw new Error('Afati i provimeve: mbyllja e paraqitjes duhet të jetë para mbylljes së notimit.');
  }
  if (!Number.isInteger(w.appealDays) || w.appealDays < 1 || w.appealDays > 30) {
    throw new Error('APPEAL_DAYS duhet të jetë numër i plotë nga 1 deri në 30.');
  }
  return Object.freeze({ name: w.name, registrationCloses, gradingCloses, appealDays: w.appealDays });
}

/** Lënda që jep profesori (një lëndë për PoC). */
export const PROFESSOR_COURSE = 'BC';

// [emri, portofoli, notat {BC, KR, RR}, provime të paraqitura pa notë]
const SEED = [
  ['Arbër Krasniqi', DEMO_STUDENT, { KR: 9, RR: 8 }, []],
  ['Blerta Gashi', null, { BC: 10, KR: 10, RR: 9 }, []],
  ['Dren Berisha', null, { KR: 7 }, ['BC']],
  ['Elira Hoxha', null, { BC: 8, KR: 8, RR: 10 }, []],
  ['Fatlind Morina', null, { KR: 6, RR: 7 }, ['BC']],
  ['Gentiana Shala', null, { BC: 7, KR: 9, RR: 8 }, []],
  ['Jehona Kastrati', null, { BC: 6, RR: 6 }, ['KR']],
  ['Lirije Zeka', null, { KR: 8, RR: 9 }, []],
  // Notat KR dhe RR i kanë vendosur profesorët e atyre lëndëve; BC e paraqet vetë në demo.
  ['Urim Dragusha', URIM_STUDENT, { KR: 10, RR: 9 }, []],
];

const LECTURES_HELD = { BC: 9, KR: 10, RR: 10 };

// Notat fillestare janë nënshkruar më 15.09.2026 nga profesorët e lëndëve (çelësa demo të derivuar).
const SEED_TS = Math.floor(Date.UTC(2026, 8, 15, 10, 0) / 1000);

function lectureDate(i) {
  const d = new Date(2026, 8, 30 + i * 7, 10, 0); // çdo javë nga 30 shtatori 2026
  return d.toISOString();
}

/** Gjendja e SEMS në memorie: studentët, notat, vijueshmëria dhe paraqitja e provimeve. */
// Regjistrimet në semestra (Baçelor, 2 semestra në vit). Viti i regjistrimit merret nga indeksi (p.sh. 2024-0163).
const SEMESTER_NAMES = ['parë', 'dytë', 'tretë', 'katërt', 'pestë', 'gjashtë'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const CURRENT_YEAR = 2026; // viti akademik 2026/27, semestri dimëror
const REGISTRATION_DAYS = { winter: ['09-04', '09-16', '09-21'], summer: ['02-10', '02-16'] };

export function semestersFor(index) {
  const start = Number(String(index).slice(0, 4)) || CURRENT_YEAR;
  const count = Math.min(6, Math.max(1, (CURRENT_YEAR - start) * 2 + 1));
  const all = [];
  for (let n = 1; n <= count; n++) {
    const yearOffset = Math.floor((n - 1) / 2);
    const winter = n % 2 === 1;
    const acad = start + yearOffset;
    const calYear = winter ? acad : acad + 1;
    const days = winter ? REGISTRATION_DAYS.winter : REGISTRATION_DAYS.summer;
    const day = days[Math.min(yearOffset, days.length - 1)];
    all.push({
      number: n,
      label: `Semestri i ${SEMESTER_NAMES[n - 1]} (${ROMAN[n - 1]})-Baçelor`,
      year: `${acad}/${acad + 1}`,
      registeredAt: `${calYear}-${day}`,
    });
  }
  const current = all.at(-1);
  return { current, history: all.slice(0, -1).reverse() };
}

export class SemsStore {
  /**
   * storage (opsional) = EncryptedFile: nëse ekziston, gjendja ngarkohet prej tij dhe ruhet pas çdo ndryshimi.
   * domain (opsional) = domain-i EIP-712: nëse jepet, notat fillestare nënshkruhen nga profesorët demo të lëndëve.
   * shareSeeds: kredencialet e notave fillestare ndahen vetëm kur ato mund të verifikohen (modaliteti mock).
   */
  constructor({ storage = null, domain = null, shareSeeds = false, examWindow = null, now = () => Date.now() } = {}) {
    this.storage = storage;
    this.examWindow = normalizeExamWindow(examWindow ?? {});
    this.now = now;
    this.domain = domain;
    this.shareSeeds = shareSeeds;
    this.ready = false;
    this.students = [];
    this.usedDigests = new Set(); // nënshkrimet e përdorura (kundër replay)
    this.lectures = {}; // kodi i lëndës => [{ n, date, present: Set<studentId> }]

    const saved = storage?.load() ?? null;
    let added = false;
    if (saved) {
      this.#restore(saved);
      added = this.#addMissingSeedWallets();
    } else this.#seed();
    this.ready = true;
    if (!saved || added) this.#changed();
  }

  /** Skedar DAR më i vjetër: shton studentët me portofol nga SEED që mungojnë (p.sh. Urim Dragusha). */
  #addMissingSeedWallets() {
    const missing = SEED.filter(([, wallet]) => wallet && !this.students.some((s) => s.wallet === ethers.getAddress(wallet)));
    for (const [name, wallet, grades, registered] of missing) {
      const s = this.#add(name, wallet, grades, registered);
      if (this.domain) this.#signSeeds([s]);
      for (const c of COURSES) {
        for (const l of this.lectures[c.code] ?? []) {
          if (l.locked && (s.id * 5 + l.n * 3 + c.code.charCodeAt(0)) % 11 < 9) l.present.add(s.id);
        }
      }
    }
    return missing.length > 0;
  }

  #seed() {
    for (const [name, wallet, grades, registered] of SEED) this.#add(name, wallet, grades, registered);
    if (this.domain) this.#signSeeds();

    for (const c of COURSES) {
      this.lectures[c.code] = Array.from({ length: LECTURES_HELD[c.code] }, (_, i) => {
        const n = i + 1;
        const present = new Set(this.students.filter((s) => (s.id * 5 + n * 3 + c.code.charCodeAt(0)) % 11 < 9).map((s) => s.id));
        return { n, date: lectureDate(i), present, locked: true }; // orët e kaluara janë të kyçura
      });
    }
  }

  /** Çdo notë ekzistuese e nënshkruan profesori i lëndës përkatëse (EIP-712), si çdo notë e re. */
  #signSeeds(students = this.students) {
    for (const s of students) {
      for (const c of COURSES) {
        const g = s.grades[c.code];
        if (g.value == null) continue;
        const prof = seedProfessor(c.code);
        const message = buildGradeMessage({ student: studentAddressFor(s), courseCode: c.code, grade: g.value, timestamp: SEED_TS });
        const digest = gradeDigest(this.domain, message);
        g.by = prof.address;
        g.at = new Date(SEED_TS * 1000).toISOString();
        g.proof = {
          student: message.student,
          digest,
          signature: prof.signingKey.sign(digest).serialized,
          timestamp: SEED_TS,
          previous: ZERO_HASH,
          reason: '',
          txHash: null,
          mock: false,
          anchoredAt: null,
          seed: true,
        };
        this.usedDigests.add(digest);
      }
    }
  }

  /** Gjendja si JSON i thjeshtë (Set → array) për ruajtje të enkriptuar. */
  snapshot() {
    return {
      version: 1,
      students: this.students.map((s) => ({ ...s, registered: [...s.registered] })),
      lectures: Object.fromEntries(
        Object.entries(this.lectures).map(([code, list]) => [code, list.map((l) => ({ ...l, present: [...l.present] }))]),
      ),
      usedDigests: [...this.usedDigests],
    };
  }

  #restore(data) {
    this.students = data.students.map((s) => ({ ...s, registered: new Set(s.registered), appeals: s.appeals ?? [] }));
    this.lectures = Object.fromEntries(
      Object.entries(data.lectures).map(([code, list]) => [code, list.map((l) => ({ ...l, present: new Set(l.present), locked: l.locked ?? true }))]),
    );
    this.usedDigests = new Set(data.usedDigests);
  }

  #changed() {
    if (this.ready) this.storage?.save(this.snapshot());
  }

  /** Provat e të gjitha versioneve të notave — për të rindërtuar ankorimet në modalitetin mock pas rinisjes. */
  proofs() {
    const list = [];
    for (const s of this.students) {
      for (const g of Object.values(s.grades)) {
        for (const v of [...(g.history ?? []), g]) {
          if (v.proof && (v.proof.txHash || v.proof.seed)) {
            list.push({
              digest: v.proof.digest,
              previous: v.proof.previous ?? ZERO_HASH,
              professor: v.by,
              anchoredAt: v.proof.anchoredAt ?? v.at,
              mock: v.proof.mock,
              seed: Boolean(v.proof.seed),
            });
          }
        }
      }
    }
    return list;
  }

  #versions() {
    return this.students.flatMap((s) => Object.values(s.grades).flatMap((g) => [...(g.history ?? []), g]));
  }

  /** Versionet e notave të regjistruara në Registry-n mock (për t'i rindërtuar pas rinisjes), sipas radhës. */
  registryRecords() {
    return this.#versions()
      .filter((v) => v.proof?.registry?.mock)
      .map((v) => ({ ref: v.proof.registry, digest: v.proof.digest, previous: v.proof.previous ?? ZERO_HASH, signer: v.by, timestamp: v.proof.timestamp }));
  }

  /** Notat fillestare (nga profesorët e lëndëve të tjera) që ende nuk janë regjistruar si TAR në Compellio. */
  unregisteredSeedGrades({ live = false } = {}) {
    return this.#versions()
      .filter((v) => v.proof?.seed && (!v.proof.registry || (live && v.proof.registry.mock)))
      .map((v) => ({ digest: v.proof.digest, previous: v.proof.previous ?? ZERO_HASH, signer: v.by, timestamp: v.proof.timestamp }));
  }

  /** Ruan referencën e TAR-it (tarId, receipt, version) te nota me këtë hash. */
  attachRegistry(digest, ref) {
    const v = this.#versions().find((x) => x.proof?.digest === digest);
    if (!v || !ref) return;
    v.proof.registry = ref;
    this.#changed();
  }

  /** Referenca e TAR-it në Compellio për një hash note (nëse është regjistruar). */
  registryRefFor(digest) {
    return this.#versions().find((v) => v.proof?.digest === digest)?.proof.registry ?? null;
  }

  #add(name, wallet, grades = {}, registered = []) {
    const id = this.students.length + 1;
    const student = {
      id,
      index: `2024-${String(100 + id * 7).padStart(4, '0')}`,
      name,
      wallet: wallet ? ethers.getAddress(wallet) : null,
      grades: Object.fromEntries(COURSES.map((c) => [c.code, { value: grades[c.code] ?? null, by: null, at: null, proof: null, reason: null, history: [] }])),
      // Provimi i notuar llogaritet si i paraqitur.
      registered: new Set([...COURSES.filter((c) => grades[c.code] != null).map((c) => c.code), ...registered]),
      appeals: [], // ankesat e studentit për notat (historia e plotë, nuk fshihen)
    };
    this.students.push(student);
    this.#changed();
    return student;
  }

  #course(code) {
    const c = COURSES.find((x) => x.code === code);
    if (!c) throw badRequest('INVALID_COURSE', 'Lënda nuk ekziston.');
    return c;
  }

  #student(studentId) {
    const id = Number(studentId);
    const s = Number.isInteger(id) ? this.students.find((x) => x.id === id) : null;
    if (!s) throw notFound('STUDENT_NOT_FOUND', 'Studenti nuk u gjet.');
    return s;
  }

  #attended(code, studentId) {
    return this.lectures[code].filter((l) => l.present.has(studentId)).length;
  }

  /** Dosja e studentit për një portofol; krijohet automatikisht herën e parë (p.sh. MetaMask i ri). */
  studentForWallet(address) {
    const wallet = ethers.getAddress(address);
    return this.students.find((s) => s.wallet === wallet) ?? this.#add(`Student ${wallet.slice(0, 6)}…${wallet.slice(-4)}`, wallet);
  }

  #credential(s, code) {
    const g = s.grades[code];
    if (!g.proof || (g.proof.seed && !this.shareSeeds)) return null;
    const { student, timestamp, signature, previous = ZERO_HASH, registry } = g.proof;
    const credential = { student, course: code, grade: g.value, timestamp, previous, reason: g.reason ?? '', signature };
    // Referenca e TAR-it: verifikuesi mund ta kontrollojë notën drejtpërdrejt në Compellio Registry.
    if (registry) credential.registry = { tarId: registry.tarId, receipt: registry.receipt, version: registry.version };
    return credential;
  }

  /** Pamja e studentit: vetëm të dhënat e veta. */
  studentView(address) {
    const s = this.studentForWallet(address);
    const courses = COURSES.map((c) => ({
      code: c.code,
      name: c.name,
      professor: c.professor,
      grade: { ...s.grades[c.code], byName: s.grades[c.code].by ? c.professor : null },
      // Kredenciali që studenti mund ta ndajë (link/QR) për verifikim publik.
      credential: this.#credential(s, c.code),
      attendance: { attended: this.#attended(c.code, s.id), held: this.lectures[c.code].length },
      exam: c.exam,
      registered: s.registered.has(c.code),
      appeal: this.#publicAppeal(this.#latestAppeal(s, c.code)),
      appealDeadline: this.#appealDeadline(s.grades[c.code]),
      canAppeal: this.#appealBlock(s, c.code) === null,
    }));
    const values = courses.map((c) => c.grade.value).filter((v) => v !== null);
    const attended = courses.reduce((a, c) => a + c.attendance.attended, 0);
    const held = courses.reduce((a, c) => a + c.attendance.held, 0);
    return {
      student: { index: s.index, name: s.name },
      semesters: semestersFor(s.index),
      examPeriod: EXAM_PERIOD,
      examWindow: this.examStatus(),
      courses,
      summary: {
        average: values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null,
        passed: values.length,
        total: COURSES.length,
        attendancePct: held ? Math.round((attended / held) * 100) : null,
      },
    };
  }

  /** Pamja e profesorit: studentët e lëndës, notat, vijueshmëria dhe paraqitjet. */
  professorView() {
    const c = this.#course(PROFESSOR_COURSE);
    return {
      course: { code: c.code, name: c.name, professor: c.professor },
      examPeriod: EXAM_PERIOD,
      examWindow: this.examStatus(),
      exam: c.exam,
      students: this.students.map((s) => ({
        id: s.id,
        index: s.index,
        name: s.name,
        grade: s.grades[c.code],
        registered: s.registered.has(c.code),
        attended: this.#attended(c.code, s.id),
        appeal: this.#publicAppeal(this.#latestAppeal(s, c.code)),
      })),
      openAppeals: this.students.filter((s) => s.appeals.some((a) => a.course === c.code && a.status === 'OPEN')).length,
      lectures: this.lectures[c.code].map((l) => ({ n: l.n, date: l.date, present: [...l.present], locked: l.locked })),
    };
  }

  /** Validon (pa ndryshuar asgjë) që kjo notë mund t'i jepet këtij studenti; kthen studentin. */
  assertGradable(studentId, grade) {
    if (!Number.isInteger(grade) || grade < 5 || grade > 10) {
      throw badRequest('INVALID_GRADE', 'Nota duhet të jetë numër i plotë nga 5 deri në 10.');
    }
    const s = this.#student(studentId);
    if (!s.registered.has(PROFESSOR_COURSE)) {
      throw new HttpError(409, 'NOT_REGISTERED', 'Studenti nuk e ka paraqitur provimin.');
    }
    if (this.examStatus().phase === 'closed' && !this.#appealWith(s, PROFESSOR_COURSE, 'ACCEPTED')) {
      throw new HttpError(
        409,
        'EXAM_PERIOD_CLOSED',
        `${this.examWindow.name} u mbyll më ${fmtDate(this.examWindow.gradingCloses)}. Nota mund të ndryshohet vetëm përmes një ankese të pranuar.`,
      );
    }
    return s;
  }

  /** Versioni aktual i notës së profesorit për këtë student (për ndryshim: previous + arsye e detyrueshme). */
  currentGrade(student) {
    return student.grades[PROFESSOR_COURSE];
  }

  /**
   * proof = { student, digest, signature, timestamp, previous, reason, txHash, mock, anchoredAt }.
   * Nota e mëparshme nuk fshihet: kalon në `history` bashkë me nënshkrimin dhe arsyen e saj.
   */
  setGrade(studentId, grade, professor, proof = null, reason = '') {
    const s = this.assertGradable(studentId, grade);
    const current = s.grades[PROFESSOR_COURSE];
    const history = [...(current.history ?? [])];
    if (current.value !== null) {
      history.push({ value: current.value, by: current.by, at: current.at, reason: current.reason ?? null, proof: current.proof });
    }
    const at = new Date(this.now()).toISOString();
    s.grades[PROFESSOR_COURSE] = { value: grade, by: professor, at, proof, reason: reason || null, history };
    if (proof) this.usedDigests.add(proof.digest);
    // Ankesa e pranuar (ose ende e hapur) mbyllet me versionin e ri të notës.
    for (const a of s.appeals) {
      if (a.course === PROFESSOR_COURSE && (a.status === 'ACCEPTED' || a.status === 'OPEN')) {
        a.status = 'RESOLVED';
        a.resolvedAt = at;
        a.resolvedGrade = grade;
        a.resolvedDigest = proof?.digest ?? null;
      }
    }
    this.#changed();
    return s;
  }

  digestUsed(digest) {
    return this.usedDigests.has(digest);
  }

  addLecture() {
    const list = this.lectures[PROFESSOR_COURSE];
    const lecture = { n: list.length + 1, date: new Date().toISOString(), present: new Set(), locked: false };
    list.push(lecture);
    this.#changed();
    return lecture.n;
  }

  setAttendance(lectureNo, studentId, present) {
    const lecture = this.lectures[PROFESSOR_COURSE].find((l) => l.n === Number(lectureNo));
    if (!lecture) throw notFound('LECTURE_NOT_FOUND', 'Ora nuk u gjet.');
    if (lecture.locked) throw new HttpError(409, 'ATTENDANCE_LOCKED', 'Vijueshmëria e kësaj ore është e kyçur dhe nuk mund të ndryshohet.');
    const s = this.#student(studentId);
    if (present) lecture.present.add(s.id);
    else lecture.present.delete(s.id);
    this.#changed();
  }

  /** Kyç orën: pas kësaj vijueshmëria nuk ndryshohet më nga askush (as nga profesori). E pakthyeshme. */
  lockLecture(lectureNo) {
    const lecture = this.lectures[PROFESSOR_COURSE].find((l) => l.n === Number(lectureNo));
    if (!lecture) throw notFound('LECTURE_NOT_FOUND', 'Ora nuk u gjet.');
    if (lecture.locked) throw new HttpError(409, 'ATTENDANCE_LOCKED', 'Vijueshmëria e kësaj ore është e kyçur tashmë.');
    lecture.locked = true;
    this.#changed();
    return lecture.n;
  }

  setRegistration(address, code, register) {
    const c = this.#course(code);
    const s = this.studentForWallet(address);
    if (s.grades[c.code].value !== null) {
      throw new HttpError(409, 'ALREADY_GRADED', 'Ky provim është notuar tashmë.');
    }
    if (this.examStatus().phase !== 'registration') {
      throw new HttpError(409, 'REGISTRATION_CLOSED', `Paraqitja e provimeve për ${this.examWindow.name} u mbyll më ${fmtDate(this.examWindow.registrationCloses)}.`);
    }
    if (register) s.registered.add(c.code);
    else s.registered.delete(c.code);
    this.#changed();
  }
  // ───────────── Afati i provimeve ─────────────

  /** Faza aktuale e afatit: 'registration' → 'grading' → 'closed'. */
  examStatus() {
    const w = this.examWindow;
    const t = this.now();
    const phase = t < w.registrationCloses ? 'registration' : t < w.gradingCloses ? 'grading' : 'closed';
    return {
      name: w.name,
      phase,
      registrationCloses: new Date(w.registrationCloses).toISOString(),
      gradingCloses: new Date(w.gradingCloses).toISOString(),
      appealDays: w.appealDays,
    };
  }

  // ───────────── Ankesat ─────────────

  #appealWith(s, code, status) {
    return s.appeals.find((a) => a.course === code && a.status === status) ?? null;
  }

  #latestAppeal(s, code) {
    return s.appeals.filter((a) => a.course === code).at(-1) ?? null;
  }

  #publicAppeal(a) {
    if (!a) return null;
    const { id, grade, text, at, status, response, respondedAt, resolvedGrade = null, resolvedAt = null } = a;
    return { id, grade, text, at, status, response, respondedAt, resolvedGrade, resolvedAt };
  }

  /** Afati i ankesës: `appealDays` ditë nga vendosja e notës (ISO), ose null nëse nuk ka notë. */
  #appealDeadline(g) {
    if (g.value === null || !g.at) return null;
    return new Date(Date.parse(g.at) + this.examWindow.appealDays * DAY_MS).toISOString();
  }

  /** Pse studenti NUK mund të ankohet tani (HttpError), ose null nëse mundet. */
  #appealBlock(s, code) {
    const g = s.grades[code];
    if (g.value === null) return new HttpError(409, 'NOT_GRADED', 'Ankesa bëhet vetëm për një notë të vendosur.');
    if (s.appeals.some((a) => a.course === code && (a.status === 'OPEN' || a.status === 'ACCEPTED'))) {
      return new HttpError(409, 'APPEAL_PENDING', 'Ke tashmë një ankesë në shqyrtim për këtë lëndë.');
    }
    if (s.appeals.some((a) => a.course === code && a.gradeAt === g.at)) {
      return new HttpError(409, 'APPEAL_EXISTS', 'Për këtë notë është bërë tashmë një ankesë.');
    }
    const deadline = this.#appealDeadline(g);
    if (!deadline || this.now() > Date.parse(deadline)) {
      return new HttpError(409, 'APPEAL_WINDOW_CLOSED', `Ankesa bëhet brenda ${this.examWindow.appealDays} ditëve nga vendosja e notës.`);
    }
    return null;
  }

  /** Studenti ankohet për notën e një lënde (brenda afatit të ankesës). Ankesa nuk fshihet kurrë. */
  fileAppeal(address, code, text) {
    const c = this.#course(code);
    const s = this.studentForWallet(address);
    const body = typeof text === 'string' ? text.trim() : '';
    if (body.length < APPEAL_TEXT_MIN || body.length > APPEAL_TEXT_MAX) {
      throw badRequest('APPEAL_TEXT', `Përshkruaj arsyen e ankesës (${APPEAL_TEXT_MIN}–${APPEAL_TEXT_MAX} karaktere).`);
    }
    const block = this.#appealBlock(s, c.code);
    if (block) throw block;
    const g = s.grades[c.code];
    const id = 1 + Math.max(0, ...this.students.flatMap((x) => x.appeals.map((a) => a.id)));
    const appeal = {
      id,
      course: c.code,
      grade: g.value,
      gradeAt: g.at,
      gradeDigest: g.proof?.digest ?? null,
      text: body,
      at: new Date(this.now()).toISOString(),
      status: 'OPEN',
      response: null,
      respondedAt: null,
      respondedBy: null,
    };
    s.appeals.push(appeal);
    this.#changed();
    return appeal;
  }

  /** Profesori i lëndës e pranon ose e refuzon ankesën, me përgjigje të detyrueshme. */
  respondAppeal(appealId, accept, response, professor) {
    const id = Number(appealId);
    const s = this.students.find((x) => x.appeals.some((a) => a.id === id));
    const appeal = s?.appeals.find((a) => a.id === id);
    if (!appeal) throw notFound('APPEAL_NOT_FOUND', 'Ankesa nuk u gjet.');
    if (appeal.course !== PROFESSOR_COURSE) throw new HttpError(403, 'NOT_YOUR_COURSE', 'Kjo ankesë nuk është për lëndën tënde.');
    if (appeal.status !== 'OPEN') throw new HttpError(409, 'APPEAL_NOT_OPEN', 'Kësaj ankese i është përgjigjur tashmë.');
    const text = typeof response === 'string' ? response.trim() : '';
    if (text.length < APPEAL_RESPONSE_MIN || text.length > APPEAL_RESPONSE_MAX) {
      throw badRequest('RESPONSE_REQUIRED', `Shkruaj përgjigjen për studentin (${APPEAL_RESPONSE_MIN}–${APPEAL_RESPONSE_MAX} karaktere).`);
    }
    appeal.status = accept ? 'ACCEPTED' : 'REJECTED';
    appeal.response = text;
    appeal.respondedAt = new Date(this.now()).toISOString();
    appeal.respondedBy = professor;
    this.#changed();
    return { student: s, appeal };
  }
}
