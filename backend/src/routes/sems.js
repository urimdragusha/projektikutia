import { Router } from 'express';
import { requireClearance } from '../middleware/requireClearance.js';
import { badRequest, forbidden, HttpError } from '../utils/errors.js';
import { PROFESSOR_COURSE } from '../services/semsStore.js';
import {
  GRADE_TTL_SEC,
  GRADE_TYPES,
  buildGradeMessage,
  gradeDigest,
  gradeDomain,
  recoverGradeSigner,
  studentAddressFor,
} from '../services/gradeProof.js';

export function createSemsRouter(deps) {
  const { sems, auditLog, config, blockchain } = deps;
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

  // Hapi 1: serveri përgatit mesazhin EIP-712 që profesori do ta nënshkruajë në portofol.
  router.post('/grade/prepare', professorOnly, (req, res) => {
    const { studentId, grade } = req.body ?? {};
    const s = sems.assertGradable(studentId, grade);
    const message = buildGradeMessage({
      student: studentAddressFor(s),
      courseCode: PROFESSOR_COURSE,
      grade,
      timestamp: Math.floor(Date.now() / 1000),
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

    const domain = gradeDomain(config);
    const message = buildGradeMessage({ student: studentAddressFor(s), courseCode: PROFESSOR_COURSE, grade, timestamp });
    const signer = recoverGradeSigner(domain, message, signature);
    if (signer !== req.user.address) {
      throw forbidden('SIGNER_MISMATCH', 'Nënshkrimi nuk është nga portofoli i profesorit të kyçur.');
    }
    const digest = gradeDigest(domain, message);
    if (sems.digestUsed(digest)) throw new HttpError(409, 'DUPLICATE_SIGNATURE', 'Ky nënshkrim është përdorur tashmë.');

    const anchor = blockchain.canAnchor ? await blockchain.anchorGrade(digest, signature) : null;
    sems.setGrade(s.id, grade, req.user.address, {
      student: message.student,
      digest,
      signature,
      timestamp,
      txHash: anchor?.txHash ?? null,
      mock: anchor?.mock ?? false,
      anchoredAt: anchor ? new Date().toISOString() : null,
    });
    auditLog.append({
      actor: req.user.address,
      action: 'SET_GRADE',
      target: `${s.index} ${s.name}`,
      details: `nota ${grade} · ${digest.slice(0, 12)}… ${anchor ? 'ankoruar' : 'pa ankorim'}`,
    });
    res.json({ ok: true, digest, anchored: Boolean(anchor), txHash: anchor?.txHash ?? null });
  });

  router.post('/lecture', professorOnly, (req, res) => {
    res.json({ ok: true, lecture: sems.addLecture() });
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

  return router;
}
