import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

export function cookieOptions(config) {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: 'strict',
    path: '/',
  };
}

// Roli NUK futet në JWT: merret live nga kontrata në çdo kërkesë (requireClearance).
export function issueSession(res, config, { address }) {
  const token = jwt.sign({}, config.jwt.secret, {
    algorithm: 'HS256',
    subject: address,
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
    expiresIn: config.jwt.ttlSeconds,
    jwtid: randomUUID(),
  });
  res.cookie(config.cookie.name, token, { ...cookieOptions(config), maxAge: config.jwt.ttlSeconds * 1000 });
  // Klienti merr vetëm kohën e skadimit (për UI), kurrë vetë token-in.
  return new Date(jwt.decode(token).exp * 1000).toISOString();
}

export function clearSession(res, config) {
  res.clearCookie(config.cookie.name, cookieOptions(config));
}

/** Verifikon JWT-në nga cookie. Kthen payload-in ose null (asnjëherë nuk hedh gabim). */
export function readSession(req, config) {
  const token = req.cookies?.[config.cookie.name];
  if (!token || typeof token !== 'string') return null;
  try {
    return jwt.verify(token, config.jwt.secret, {
      algorithms: ['HS256'],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
  } catch {
    return null;
  }
}
