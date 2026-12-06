import { ethers } from 'ethers';
import { badRequest, notFound, HttpError } from '../utils/errors.js';
import { DEMO_STUDENT } from '../demoWallets.js';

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
];

const LECTURES_HELD = { BC: 9, KR: 10, RR: 10 };

function lectureDate(i) {
  const d = new Date(2026, 8, 30 + i * 7, 10, 0); // çdo javë nga 30 shtatori 2026
  return d.toISOString();
}

/** Gjendja e SEMS në memorie: studentët, notat, vijueshmëria dhe paraqitja e provimeve. */
export class SemsStore {
  /** storage (opsional) = EncryptedFile: nëse ekziston, gjendja ngarkohet prej tij dhe ruhet pas çdo ndryshimi. */
  constructor({ storage = null } = {}) {
    this.storage = storage;
    this.ready = false;
    this.students = [];
    this.usedDigests = new Set(); // nënshkrimet e përdorura (kundër replay)
    this.lectures = {}; // kodi i lëndës => [{ n, date, present: Set<studentId> }]

    const saved = storage?.load() ?? null;
    if (saved) this.#restore(saved);
    else this.#seed();
    this.ready = true;
    if (!saved) this.#changed();
  }

  #seed() {
    for (const [name, wallet, grades, registered] of SEED) this.#add(name, wallet, grades, registered);

    for (const c of COURSES) {
      this.lectures[c.code] = Array.from({ length: LECTURES_HELD[c.code] }, (_, i) => {
        const n = i + 1;
        const present = new Set(this.students.filter((s) => (s.id * 5 + n * 3 + c.code.charCodeAt(0)) % 11 < 9).map((s) => s.id));
        return { n, date: lectureDate(i), present };
      });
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
      Object.entries(data.lectures).map(([code, list]) => [code, list.map((l) => ({ ...l, present: new Set(l.present) }))]),
    );
    this.usedDigests = new Set(data.usedDigests);
  }

  #changed() {
    if (this.ready) this.storage?.save(this.snapshot());
  }

  /** Provat e notave të ruajtura — përdoren për të rindërtuar ankorimet në modalitetin mock pas rinisjes. */
  proofs() {
    const list = [];
    for (const s of this.students) {
      for (const g of Object.values(s.grades)) {
        if (g.proof?.txHash) list.push({ digest: g.proof.digest, professor: g.by, anchoredAt: g.proof.anchoredAt, mock: g.proof.mock });
      }
    }
    return list;
  }

  #add(name, wallet, grades = {}, registered = []) {
    const id = this.students.length + 1;
    const student = {
      id,
      index: `2024-${String(100 + id * 7).padStart(4, '0')}`,
      name,
      wallet: wallet ? ethers.getAddress(wallet) : null,
      grades: Object.fromEntries(COURSES.map((c) => [c.code, { value: grades[c.code] ?? null, by: null, at: null, proof: null }])),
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

  /** Pamja e studentit: vetëm të dhënat e veta. */
  studentView(address) {
    const s = this.studentForWallet(address);
    const courses = COURSES.map((c) => ({
      code: c.code,
      name: c.name,
      professor: c.professor,
      grade: s.grades[c.code],
      // Kredenciali që studenti mund ta ndajë (link/QR) për verifikim publik.
      credential: s.grades[c.code].proof
        ? { student: s.grades[c.code].proof.student, course: c.code, grade: s.grades[c.code].value, timestamp: s.grades[c.code].proof.timestamp, signature: s.grades[c.code].proof.signature }
        : null,
      attendance: { attended: this.#attended(c.code, s.id), held: this.lectures[c.code].length },
      exam: c.exam,
      registered: s.registered.has(c.code),
    }));
    const values = courses.map((c) => c.grade.value).filter((v) => v !== null);
    const attended = courses.reduce((a, c) => a + c.attendance.attended, 0);
    const held = courses.reduce((a, c) => a + c.attendance.held, 0);
    return {
      student: { index: s.index, name: s.name },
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
      lectures: this.lectures[c.code].map((l) => ({ n: l.n, date: l.date, present: [...l.present] })),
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

  /** proof = { student, digest, signature, timestamp, txHash, mock, anchoredAt } (nënshkrimi EIP-712 i profesorit). */
  setGrade(studentId, grade, professor, proof = null) {
    const s = this.assertGradable(studentId, grade);
    s.grades[PROFESSOR_COURSE] = { value: grade, by: professor, at: new Date().toISOString(), proof };
    if (proof) this.usedDigests.add(proof.digest);
    this.#changed();
    return s;
  }

  digestUsed(digest) {
    return this.usedDigests.has(digest);
  }

  addLecture() {
    const list = this.lectures[PROFESSOR_COURSE];
    const lecture = { n: list.length + 1, date: new Date().toISOString(), present: new Set() };
    list.push(lecture);
    this.#changed();
    return lecture.n;
  }

  setAttendance(lectureNo, studentId, present) {
    const lecture = this.lectures[PROFESSOR_COURSE].find((l) => l.n === Number(lectureNo));
    if (!lecture) throw notFound('LECTURE_NOT_FOUND', 'Ora nuk u gjet.');
    const s = this.#student(studentId);
    if (present) lecture.present.add(s.id);
    else lecture.present.delete(s.id);
    this.#changed();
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
