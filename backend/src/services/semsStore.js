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
  constructor({ storage = null, domain = null, shareSeeds = false } = {}) {
    this.storage = storage;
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
    this.students = data.students.map((s) => ({ ...s, registered: new Set(s.registered) }));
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
    }));
    const values = courses.map((c) => c.grade.value).filter((v) => v !== null);
    const attended = courses.reduce((a, c) => a + c.attendance.attended, 0);
    const held = courses.reduce((a, c) => a + c.attendance.held, 0);
    return {
      student: { index: s.index, name: s.name },
      semesters: semestersFor(s.index),
      examPeriod: EXAM_PERIOD,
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
      exam: c.exam,
      students: this.students.map((s) => ({
        id: s.id,
        index: s.index,
        name: s.name,
        grade: s.grades[c.code],
        registered: s.registered.has(c.code),
        attended: this.#attended(c.code, s.id),
      })),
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
    s.grades[PROFESSOR_COURSE] = { value: grade, by: professor, at: new Date().toISOString(), proof, reason: reason || null, history };
    if (proof) this.usedDigests.add(proof.digest);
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
    if (register) s.registered.add(c.code);
    else s.registered.delete(c.code);
    this.#changed();
  }
}
