import { Router } from 'express';
import { requireClearance } from '../middleware/requireClearance.js';
import { badRequest, forbidden, HttpError } from '../utils/errors.js';
import { PROFESSOR_COURSE } from '../services/semsStore.js';
import {
  GRADE_TTL_SEC,
  GRADE_TYPES,
  REASON_MAX,
  REASON_MIN,
  ZERO_HASH,
  buildGradeMessage,
  gradeDigest,
  gradeDomain,
  recoverGradeSigner,
  studentAddressFor,
} from '../services/gradeProof.js';

export function createSemsRouter(deps) {
  const { sems, auditLog, config, blockchain, registry } = deps;
  const router = Router();
  router.use(requireClearance(deps));

  const only = (role, message) => (req, res, next) => {
    if (req.user.role !== role) throw forbidden(`${role}_ONLY`, message);
    next();
  };
  const professorOnly = only('PROFESSOR', 'Ky veprim lejohet vetëm për profesorin.');
  const studentOnly = only('STUDENT', 'Ky veprim lejohet vetëm për studentin.');

  // Çfarë sheh përdoruesi varet nga roli që ka në kontratë.
  router.get('/me', (req, res) => {
    const { address, role } = req.user;
    const view = role === 'PROFESSOR' ? sems.professorView() : sems.studentView(address);
    res.json({ address, role, ...view });
  });

  /**
   * Ndryshimi i një note ekzistuese kërkon arsye dhe lidhet me versionin paraprak (previous = hash-i i tij).
   * Të dyja janë brenda mesazhit të nënshkruar, pra të angazhuara në hash-in që ankorohet.
   */
  function revisionOf(student, grade, body) {
    const current = sems.currentGrade(student);
    if (current.value === null) return { previous: ZERO_HASH, reason: '' };
    if (grade === current.value) throw badRequest('NO_CHANGE', 'Nota është e njëjtë me atë aktuale.');
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
      throw badRequest('REASON_REQUIRED', `Ndryshimi i notës kërkon arsye (${REASON_MIN}–${REASON_MAX} karaktere).`);
    }
    return { previous: current.proof?.digest ?? ZERO_HASH, reason };
  }

  // Hapi 1: serveri përgatit mesazhin EIP-712 që profesori do ta nënshkruajë në portofol.
  router.post('/grade/prepare', professorOnly, (req, res) => {
    const { studentId, grade } = req.body ?? {};
    const s = sems.assertGradable(studentId, grade);
    const { previous, reason } = revisionOf(s, grade, req.body);
    const message = buildGradeMessage({
      student: studentAddressFor(s),
      courseCode: PROFESSOR_COURSE,
      grade,
      timestamp: Math.floor(Date.now() / 1000),
      previous,
      reason,
    });
    res.json({ domain: gradeDomain(config), types: GRADE_TYPES, primaryType: 'Grade', message });
  });

  // Hapi 2: nota pranohet vetëm me nënshkrim të vlefshëm nga KY profesor; hash-i ankorohet në kontratë.
  router.post('/grade', professorOnly, async (req, res) => {
    const { studentId, grade, timestamp, signature } = req.body ?? {};
    const s = sems.assertGradable(studentId, grade);
    if (typeof signature !== 'string' || !Number.isInteger(timestamp)) {
      throw badRequest('SIGNATURE_REQUIRED', 'Nota duhet të nënshkruhet me portofolin (EIP-712).');
    }
    if (Math.abs(Date.now() / 1000 - timestamp) > GRADE_TTL_SEC) {
      throw badRequest('SIGNATURE_EXPIRED', 'Nënshkrimi ka skaduar. Provo përsëri.');
    }
    // Replay i nënshkrimit të versionit aktual: raportohet si duplikat, jo si "nota e njëjtë".
    if (sems.currentGrade(s).proof?.signature === signature) {
      throw new HttpError(409, 'DUPLICATE_SIGNATURE', 'Ky nënshkrim është përdorur tashmë.');
    }
    const { previous, reason } = revisionOf(s, grade, req.body);

    const domain = gradeDomain(config);
    const message = buildGradeMessage({ student: studentAddressFor(s), courseCode: PROFESSOR_COURSE, grade, timestamp, previous, reason });
    const signer = recoverGradeSigner(domain, message, signature);
    if (signer !== req.user.address) {
      throw forbidden('SIGNER_MISMATCH', 'Nënshkrimi nuk është nga portofoli i profesorit të kyçur.');
    }
    const digest = gradeDigest(domain, message);
    if (sems.digestUsed(digest)) throw new HttpError(409, 'DUPLICATE_SIGNATURE', 'Ky nënshkrim është përdorur tashmë.');

    // Compellio Registry: nota e parë → TAR i ri; ndryshimi → version i ri i TAR-it të notës paraprake.
    // Bëhet para ankorimit: nëse Registry dështon, asgjë nuk ruhet dhe profesori mund të riprovojë.
    const previousRef = previous !== ZERO_HASH ? (sems.currentGrade(s).proof?.registry ?? null) : null;
    const registryRef = await registry.recordGrade({ digest, previous, signer, timestamp, domain }, previousRef);

    const anchor = blockchain.canAnchor ? await blockchain.anchorGrade(digest, previous, signature) : null;
    sems.setGrade(
      s.id,
      grade,
      req.user.address,
      {
        student: message.student,
        digest,
        signature,
        timestamp,
        previous,
        reason,
        txHash: anchor?.txHash ?? null,
        mock: anchor?.mock ?? false,
        anchoredAt: anchor ? new Date().toISOString() : null,
        registry: registryRef,
      },
      reason,
    );
    auditLog.append({
      actor: req.user.address,
      action: reason ? 'CHANGE_GRADE' : 'SET_GRADE',
      target: `${s.index} ${s.name}`,
      details: `nota ${grade}${reason ? ` · arsye: ${reason}` : ''} · ${digest.slice(0, 12)}… ${anchor ? 'ankoruar' : 'pa ankorim'}${
        registryRef ? ` · Compellio TAR ${registryRef.tarId ?? registryRef.receipt} v${registryRef.version ?? '?'}` : ''
      }`,
    });
    res.json({ ok: true, digest, anchored: Boolean(anchor), txHash: anchor?.txHash ?? null, registry: registryRef });
  });

  router.post('/lecture', professorOnly, (req, res) => {
    res.json({ ok: true, lecture: sems.addLecture() });
  });

  // Vijueshmëria kyçet përgjithmonë me mbylljen e orës: nuk ndryshohet më nga askush.
  router.post('/attendance/lock', professorOnly, (req, res) => {
    const n = sems.lockLecture(req.body?.lecture);
    auditLog.append({ actor: req.user.address, action: 'LOCK_ATTENDANCE', target: `Ora ${n}`, details: 'vijueshmëria u kyç (e pandryshueshme)' });
    res.json({ ok: true });
  });

  router.post('/attendance', professorOnly, (req, res) => {
    const { lecture, studentId, present } = req.body ?? {};
    sems.setAttendance(lecture, studentId, present === true);
    res.json({ ok: true });
  });

  router.post('/exam-registration', studentOnly, (req, res) => {
    const { course, register } = req.body ?? {};
    sems.setRegistration(req.user.address, course, register === true);
    auditLog.append({ actor: req.user.address, action: register ? 'EXAM_REGISTER' : 'EXAM_UNREGISTER', target: course });
    res.json({ ok: true });
  });

  // Ankesa e studentit për notën (brenda APPEAL_DAYS nga vendosja). Ruhet përgjithmonë, nuk fshihet.
  router.post('/appeal', studentOnly, (req, res) => {
    const { course, text } = req.body ?? {};
    const appeal = sems.fileAppeal(req.user.address, course, text);
    auditLog.append({ actor: req.user.address, action: 'APPEAL_FILED', target: course, details: `ankesa #${appeal.id} për notën ${appeal.grade}` });
    res.json({ ok: true, appeal: appeal.id });
  });

  // Profesori pranon/refuzon ankesën. E pranuara lejon ndryshimin e notës edhe pas mbylljes së afatit.
  router.post('/appeal/respond', professorOnly, (req, res) => {
    const { appealId, accept, response } = req.body ?? {};
    const { student, appeal } = sems.respondAppeal(appealId, accept === true, response, req.user.address);
    auditLog.append({
      actor: req.user.address,
      action: appeal.status === 'ACCEPTED' ? 'APPEAL_ACCEPTED' : 'APPEAL_REJECTED',
      target: `${student.index} ${student.name}`,
      details: `ankesa #${appeal.id} · ${appeal.response}`,
    });
    res.json({ ok: true, status: appeal.status });
  });

  return router;
}
