import { ethers } from 'ethers';
import { badRequest } from '../utils/errors.js';

/** Sa sekonda vlen një mesazh i përgatitur për nënshkrim (mbron nga nënshkrime të vjetra). */
export const GRADE_TTL_SEC = 10 * 60;

/** Struktura EIP-712 e notës. Në blockchain shkon vetëm hash-i i saj, kurrë vetë të dhënat. */
export const GRADE_TYPES = Object.freeze({
  Grade: [
    { name: 'student', type: 'address' },
    { name: 'courseId', type: 'bytes32' },
    { name: 'grade', type: 'uint8' },
    { name: 'timestamp', type: 'uint64' },
    // Ndryshimi i notës: hash-i i versionit paraprak (ZeroHash për notën e parë) dhe arsyeja (e angazhuar në hash).
    { name: 'previous', type: 'bytes32' },
    { name: 'reason', type: 'string' },
  ],
});

export function gradeDomain(config) {
  return {
    name: 'SEMS ChainAuth',
    version: '1',
    chainId: config.chainId,
    verifyingContract: config.contractAddress ?? ethers.ZeroAddress,
  };
}

/**
 * Adresa që përfaqëson studentin në mesazh: portofoli i tij, ose (për studentët pa portofol)
 * një adresë pseudonim e nxjerrë nga indeksi — emri dhe indeksi nuk dalin kurrë nga serveri.
 */
export function studentAddressFor(student) {
  if (student.wallet) return student.wallet;
  const hash = ethers.keccak256(ethers.toUtf8Bytes(`sems-student:${student.index}`));
  return ethers.getAddress(ethers.dataSlice(hash, 12));
}

export const ZERO_HASH = ethers.ZeroHash;
export const REASON_MIN = 5;
export const REASON_MAX = 200;

export function buildGradeMessage({ student, courseCode, grade, timestamp, previous = ZERO_HASH, reason = '' }) {
  return {
    student: ethers.getAddress(student),
    courseId: ethers.encodeBytes32String(courseCode),
    grade,
    timestamp,
    previous,
    reason,
  };
}

/**
 * Profesorët e të dhënave fillestare (demo): çelës i derivuar nga kodi i lëndës — PUBLIK me qëllim.
 * Me ta nënshkruhen notat ekzistuese që të shfaqen si të nënshkruara nga profesorët e tjerë.
 */
const seedWallets = new Map();
export function seedProfessor(courseCode) {
  if (!seedWallets.has(courseCode)) seedWallets.set(courseCode, new ethers.Wallet(ethers.id(`sems-seed-professor:${courseCode}`)));
  return seedWallets.get(courseCode);
}

export function gradeDigest(domain, message) {
  return ethers.TypedDataEncoder.hash(domain, GRADE_TYPES, message);
}

/** Kthen adresën që e nënshkroi mesazhin; hedh 400 nëse nënshkrimi nuk lexohet. */
export function recoverGradeSigner(domain, message, signature) {
  try {
    return ethers.verifyTypedData(domain, GRADE_TYPES, message, signature);
  } catch {
    throw badRequest('INVALID_SIGNATURE', 'Nënshkrimi EIP-712 nuk është i vlefshëm.');
  }
}
