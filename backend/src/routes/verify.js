import { Router } from 'express';
import { verifyCredential } from '../services/credentialVerifier.js';

/** Rrugë PUBLIKE (pa sesion): kushdo mund të verifikojë një notë të nënshkruar. Nuk kthen asnjë të dhënë personale. */
export function createVerifyRouter(deps) {
  const router = Router();
  router.post('/', async (req, res) => {
    res.json(await verifyCredential(deps, req.body));
  });
  return router;
}
