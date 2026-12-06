import { ethers } from 'ethers';
import { clearSession, readSession } from './session.js';
import { forbidden, unauthorized } from '../utils/errors.js';

/**
 * Zero-Trust: në ÇDO kërkesë të mbrojtur
 *   1. JWT e vlefshme në cookie HttpOnly
 *   2. jti nuk është revokuar (logout / kill-switch)
 *   3. Roli lexohet LIVE nga kontrata ChainAuth — nëse është hequr, sesioni ndërpritet.
 * Nëse blockchain-i s'arrihet => 503 (fail-closed).
 */
export function requireClearance({ config, blockchain, auditLog, revocations }) {
  return async function clearance(req, res, next) {
    const payload = readSession(req, config);
    if (!payload) {
      clearSession(res, config);
      throw unauthorized('NO_SESSION', 'Sesioni mungon ose ka skaduar. Kyçu përsëri.');
    }
    if (revocations.has(payload.jti) || !ethers.isAddress(payload.sub)) {
      clearSession(res, config);
      throw unauthorized('SESSION_REVOKED', 'Sesioni nuk është më i vlefshëm. Kyçu përsëri.');
    }

    const address = ethers.getAddress(payload.sub);
    const role = await blockchain.getRole(address); // ChainUnavailableError => 503

    if (!role) {
      revocations.revoke(payload.jti, payload.exp);
      clearSession(res, config);
      auditLog.append({ actor: address, action: 'ACCESS_BLOCKED', details: `Qasja u hoq on-chain — u bllokua ${req.method} ${req.originalUrl}`, severity: 'critical' });
      throw forbidden('ACCESS_REVOKED', 'Sesioni u ndërpre: qasja juaj u hoq në blockchain.');
    }

    req.user = { address, role, jti: payload.jti, exp: payload.exp };
    next();
  };
}
