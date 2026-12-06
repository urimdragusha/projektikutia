import { Router } from 'express';
import { requireClearance } from '../middleware/requireClearance.js';
import { forbidden } from '../utils/errors.js';

export function createSemsRouter(deps) {
  const { sems, auditLog } = deps;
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

  router.post('/grade', professorOnly, (req, res) => {
    const { studentId, grade } = req.body ?? {};
    const s = sems.setGrade(studentId, grade, req.user.address);
    auditLog.append({ actor: req.user.address, action: 'SET_GRADE', target: `${s.index} ${s.name}`, details: `nota ${grade}` });
    res.json({ ok: true });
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
