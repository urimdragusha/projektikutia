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

export function buildGradeMessage({ student, courseCode, grade, timestamp }) {
  return {
    student: ethers.getAddress(student),
    courseId: ethers.encodeBytes32String(courseCode),
    grade,
    timestamp,
  };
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
