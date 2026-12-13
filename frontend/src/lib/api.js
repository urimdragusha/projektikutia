const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Thirrje API me cookie HttpOnly (credentials: 'include').
 * JWT nuk prek kurrë JavaScript-in — as localStorage, as memorien e aplikacionit.
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Serveri SEMS nuk është i arritshëm. Kontrollo që backend-i është i ndezur.');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    // 502/503/504 pa JSON vjen nga proxy-ja e Vite-it: backend-i (porta 4000) nuk po punon.
    if (!e && [502, 503, 504].includes(res.status)) {
      throw new ApiError(
        res.status,
        'BACKEND_DOWN',
        `Backend-i i SEMS nuk po përgjigjet (HTTP ${res.status}). Shiko dritaren "SEMS Backend" për gabimin, ose rinis me stop.bat dhe start.bat.`,
      );
    }
    throw new ApiError(res.status, e?.code ?? 'HTTP_' + res.status, e?.message ?? `Gabim HTTP ${res.status}`);
  }
  return data;
}

/** A e ka mbyllur serveri sesionin (skadim, logout, ose Kill-Switch on-chain)? */
export function isSessionEnd(err) {
  return err instanceof ApiError && (err.status === 401 || err.code === 'ACCESS_REVOKED');
}

export function sessionEndMessage(err) {
  if (err?.code === 'ACCESS_REVOKED') return 'Sesioni u ndërpre: qasja juaj u hoq në blockchain.';
  return 'Sesioni ka skaduar ose nuk është më i vlefshëm. Kyçu përsëri.';
}
