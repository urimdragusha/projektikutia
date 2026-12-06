import { Router } from 'express';
import { ethers } from 'ethers';
import { buildSiweMessage, extractNonce } from '../services/siwe.js';
import { requireClearance } from '../middleware/requireClearance.js';
import { clearSession, issueSession, readSession } from '../middleware/session.js';
import { badRequest, forbidden, unauthorized } from '../utils/errors.js';

const SIGNATURE_RE = /^0x[0-9a-fA-F]{130}$/;

export function createAuthRouter(deps) {
  const { config, blockchain, nonceStore, auditLog, revocations } = deps;
  const router = Router();

  // 1) Lëshimi i nonce-it + mesazhit SIWE
  router.get('/nonce/:address', (req, res) => {
    const raw = req.params.address;
    if (!ethers.isAddress(raw)) throw badRequest('INVALID_ADDRESS', 'Adresa Ethereum është e pavlefshme.');
    const address = ethers.getAddress(raw);

    const { nonce, message, issuedAt, expiresAt } = nonceStore.issue(address, ({ nonce, issuedAt, expiresAt }) =>
      buildSiweMessage({
        domain: config.siweDomain,
        uri: config.frontendUrl,
        address,
        chainId: config.chainId,
        nonce,
        issuedAt,
        expiresAt,
      }),
    );

    res.json({
      address,
      nonce,
      message,
      domain: config.siweDomain,
      chainId: config.chainId,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
  });

  // 2) Verifikimi kriptografik + autorizimi on-chain
  router.post('/verify', async (req, res) => {
    const { message, signature, address: claimed } = req.body ?? {};
    if (typeof message !== 'string' || message.length > 2000) {
      throw badRequest('INVALID_MESSAGE', 'Mesazhi SIWE mungon ose është i pavlefshëm.');
    }
    if (typeof signature !== 'string' || !SIGNATURE_RE.test(signature)) {
      throw badRequest('INVALID_SIGNATURE_FORMAT', 'Formati i nënshkrimit është i pavlefshëm.');
    }

    const nonce = extractNonce(message);
    if (!nonce) throw badRequest('INVALID_MESSAGE', 'Mesazhi nuk përmban nonce të vlefshëm.');

    // Përdorim i vetëm: nonce-i fshihet KËTU, para çdo kontrolli tjetër.
    // Edhe nëse verifikimi më poshtë dështon, i njëjti nonce/nënshkrim nuk pranohet më.
    const record = nonceStore.consume(nonce);
    if (!record) {
      auditLog.append({ action: 'LOGIN_REJECTED', details: 'Nonce i panjohur, i skaduar ose i ripërdorur (replay).', severity: 'warning' });
      throw unauthorized('NONCE_INVALID', 'Nonce i pavlefshëm, i skaduar ose i përdorur tashmë. Rifillo kyçjen.');
    }
    if (record.message !== message) {
      auditLog.append({ actor: record.address, action: 'LOGIN_REJECTED', details: 'Mesazhi SIWE u ndryshua pas lëshimit.', severity: 'warning' });
      throw unauthorized('MESSAGE_TAMPERED', 'Mesazhi i nënshkruar nuk përputhet me atë të lëshuar nga serveri.');
    }

    let recovered;
    try {
      recovered = ethers.getAddress(ethers.verifyMessage(message, signature));
    } catch {
      throw unauthorized('SIGNATURE_INVALID', 'Nënshkrimi kriptografik është i pavlefshëm.');
    }

    const claimedOk = claimed === undefined || (ethers.isAddress(claimed) && ethers.getAddress(claimed) === record.address);
    if (recovered !== record.address || !claimedOk) {
      auditLog.append({ actor: recovered, action: 'LOGIN_REJECTED', target: record.address, details: 'Nënshkruesi nuk përputhet me adresën e kërkuar.', severity: 'warning' });
      throw unauthorized('SIGNATURE_MISMATCH', 'Nënshkruesi nuk përputhet me adresën e portofolit.');
    }

    const role = await blockchain.getRole(recovered);
    if (!role) {
      auditLog.append({ actor: recovered, action: 'LOGIN_DENIED', details: 'Portofoli nuk ka rol në ChainAuth.', severity: 'warning' });
      throw forbidden('NOT_AUTHORIZED', 'Qasja u refuzua: ky portofol nuk është i regjistruar në blockchain.');
    }

    const expiresAt = issueSession(res, config, { address: recovered });
    auditLog.append({ actor: recovered, action: 'LOGIN', details: `Kyçje me portofol (SIWE) — rol: ${role}`, severity: 'info' });
    res.json({ address: recovered, role, expiresAt });
  });

  // 3) Sesioni aktual (me rikontroll on-chain)
  router.get('/me', requireClearance(deps), (req, res) => {
    res.json({
      address: req.user.address,
      role: req.user.role,
      expiresAt: new Date(req.user.exp * 1000).toISOString(),
    });
  });

  // 4) Dalja — funksionon edhe nëse qasja është revokuar
  router.post('/logout', (req, res) => {
    const payload = readSession(req, config);
    if (payload) {
      revocations.revoke(payload.jti, payload.exp);
      auditLog.append({ actor: payload.sub, action: 'LOGOUT', details: 'Sesioni u mbyll nga përdoruesi.', severity: 'info' });
    }
    clearSession(res, config);
    res.json({ ok: true });
  });

  return router;
}
