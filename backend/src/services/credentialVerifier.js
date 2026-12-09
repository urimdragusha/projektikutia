import { ethers } from 'ethers';
import { badRequest, HttpError } from '../utils/errors.js';
import { COURSES } from './semsStore.js';
import { REASON_MAX, ZERO_HASH, buildGradeMessage, gradeDigest, gradeDomain, recoverGradeSigner } from './gradeProof.js';

/**
 * Verifikim publik (pa kyçje) i një note të nënshkruar.
 * Kredenciali = { student, course, grade, timestamp, signature } — e ndan vetë studenti (link/QR).
 *
 *   VERIFIED    — hash-i është ankoruar në kontratë nga i njëjti nënshkrues (profesor në atë moment),
 *                 ose është regjistruar në Compellio Registry (TAR) dhe nënshkruesi është profesor
 *   SIGNED_ONLY — nënshkrimi është i vlefshëm dhe nënshkruesi është profesor tani, por s'ka ankorim
 *   INVALID     — nënshkrim i gabuar, nota e ndryshuar, ose nënshkruesi nuk është/nuk ka qenë profesor
 */
export async function verifyCredential({ config, blockchain, registry, sems }, payload) {
  const { student, course, grade, timestamp, signature, previous = ZERO_HASH, reason: changeReason = '' } = payload ?? {};
  const courseInfo = COURSES.find((c) => c.code === course);
  if (
    !ethers.isAddress(student) ||
    !courseInfo ||
    !Number.isInteger(grade) ||
    grade < 5 ||
    grade > 10 ||
    !Number.isInteger(timestamp) ||
    timestamp <= 0 ||
    typeof signature !== 'string' ||
    signature.length > 200 ||
    !ethers.isHexString(previous, 32) ||
    typeof changeReason !== 'string' ||
    changeReason.length > REASON_MAX
  ) {
    throw badRequest('INVALID_CREDENTIAL', 'Kredenciali i notës është i paplotë ose i pavlefshëm.');
  }

  const domain = gradeDomain(config);
  const message = buildGradeMessage({ student, courseCode: course, grade, timestamp, previous, reason: changeReason });
  const digest = gradeDigest(domain, message);

  const base = {
    digest,
    course: { code: courseInfo.code, name: courseInfo.name },
    grade,
    student: message.student,
    signedAt: new Date(timestamp * 1000).toISOString(),
    revision: previous === ZERO_HASH ? null : { previous, reason: changeReason },
    network: { chainId: config.chainId, contractAddress: config.contractAddress, mock: config.mockChain },
  };

  let signer;
  try {
    signer = recoverGradeSigner(domain, message, signature);
  } catch (err) {
    if (err instanceof HttpError) return { ...base, status: 'INVALID', reason: 'Nënshkrimi nuk lexohet.' };
    throw err;
  }

  // Referenca e TAR-it: nga kredenciali (studenti e ndan) ose nga dosja e serverit. Nuk i besohet verbërisht:
  // TAR-i lexohet nga Compellio dhe hash-i + nënshkruesi duhet të përputhen.
  const ref = registryRef(payload?.registry) ?? sems?.registryRefFor(digest) ?? null;
  const [anchor, roleNow, registryCheck] = await Promise.all([
    blockchain.getAnchor(digest), // 503 nëse RPC bie
    blockchain.getRole(signer),
    registry ? registry.check(ref, { digest, signer }) : { status: 'DISABLED' },
  ]);
  // `previous` te kontrata dërgohet veç nënshkrimit, prandaj duhet të përputhet me atë të nënshkruar.
  const anchoredBySigner = Boolean(anchor) && anchor.professor === signer && anchor.previous === previous;
  const signerIsProfessorNow = roleNow === 'PROFESSOR';
  const registered = registryCheck.status === 'REGISTERED';
  const superseded = (anchoredBySigner && anchor.next !== ZERO_HASH) || (registered && registryCheck.superseded === true);

  let status = 'INVALID';
  let reason = 'Nënshkruesi nuk është profesor i autorizuar, ose nota është ndryshuar pas nënshkrimit.';
  if (anchoredBySigner || (registered && signerIsProfessorNow)) {
    status = 'VERIFIED';
    reason = superseded ? 'Ky version është zëvendësuar me një ndryshim më të ri të notës.' : null;
  } else if (signerIsProfessorNow) {
    status = 'SIGNED_ONLY';
    reason = 'Nënshkrimi është i vlefshëm, por hash-i nuk është ankoruar ende në blockchain.';
  }

  return {
    ...base,
    status,
    reason,
    signer,
    signerIsProfessorNow,
    superseded,
    anchor: anchor ? { professor: anchor.professor, anchoredAt: new Date(anchor.anchoredAt * 1000).toISOString() } : null,
    registry: registryCheck,
  };
}

/** Pranon vetëm një referencë TAR të formuar mirë nga kredenciali; çdo gjë tjetër injorohet. */
function registryRef(r) {
  if (!r || typeof r !== 'object') return null;
  const tarId = typeof r.tarId === 'string' && /^urn:tar:[A-Za-z0-9.:_-]{1,200}$/.test(r.tarId) ? r.tarId : null;
  const receipt = typeof r.receipt === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(r.receipt) ? r.receipt : null;
  const version = Number.isInteger(r.version) && r.version > 0 ? r.version : null;
  return tarId || receipt ? { tarId, receipt, version } : null;
}
