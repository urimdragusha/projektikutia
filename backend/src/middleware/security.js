import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../utils/errors.js';

export function limiter({ windowMs, limit }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new HttpError(429, 'RATE_LIMITED', 'Shumë kërkesa. Prit pak dhe provo përsëri.')),
  });
}

/**
 * Mbrojtje CSRF (defense-in-depth krahas SameSite=Strict + CORS):
 * çdo kërkesë që ndryshon gjendjen duhet të jetë application/json —
 * një formular HTML nga një origjinë tjetër nuk mund ta dërgojë këtë pa preflight CORS.
 */
export function requireJsonForMutations(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json')) {
    return next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Kërkesa duhet të jetë application/json.'));
  }
  next();
}

export function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  next();
}
