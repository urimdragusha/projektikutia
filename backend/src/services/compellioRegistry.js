import { ethers } from 'ethers';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../utils/errors.js';

/**
 * Compellio Registry API (https://docs.compellio.com/registry/api/reference)
 *
 * Çdo notë e nënshkruar regjistrohet si TAR (Tokenised Asset Record). Ndryshimi i notës bëhet
 * VERSION I RI i të njëjtit TAR (PUT), kështu që historia e notës është e lexueshme në Registry.
 * Në TAR shkon vetëm hash-i EIP-712 i notës + nënshkruesi: asnjë emër, indeks apo notë (GDPR).
 *
 *   POST /api/v1/Token                        (multipart: Email, PassWord) → access_token
 *   POST /api/v1/TAR                          krijon TAR-in → { id, receipt, version, checksum, data }
 *   PUT  /api/v1/TAR/{tarId}                  version i ri i TAR-it
 *   GET  /api/v1/TAR/{tarId}                  versioni i fundit
 *   GET  /api/v1/TAR/version/{tarId}:{v}      një version specifik
 *   GET  /api/v1/TAR/receipt/{receiptId}      TAR-i para se të konfirmohet on-chain (tarId vjen asinkron)
 *   Header: x-session-key: <access_token>
 */

import { payloadChecksums, sameChecksum, tarChecksum } from './jcs.js';

export const RECORD_TYPE = 'SEMS.GradeRecord';

/**
 * Lexon checksum-in e një versioni TAR drejtpërdrejt nga smart contract-i i tij
 * (adresa = pjesa e fundit e urn:tar:eip155.<chainId>:<adresa>). Kështu verifikimi nuk i beson
 * as serverit SEMS, as Registry-t: krahason SHA-256(JCS(payload)) me atë që ruan blockchain-i.
 */
export class TarChainReader {
  // Emrat e funksionit dhe tipi i kthimit ndryshojnë mes versioneve të kontratës: provohen të gjitha.
  static FNS = ['getChecksum', 'checksum'];

  constructor({ rpcUrl, timeoutMs = 8000, fetchImpl = globalThis.fetch }) {
    this.rpcUrl = rpcUrl;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
  }

  static contractOf(tarId) {
    const m = /^urn:tar:eip155\.(\d+):(?:0x)?([0-9a-fA-F]{40})$/.exec(tarId ?? '');
    return m ? { chainId: Number(m[1]), address: ethers.getAddress(`0x${m[2]}`) } : null;
  }

  /** eth_call i thjeshtë JSON-RPC (pa provider që riprovon pafundësisht kur zinxhiri nuk arrihet). */
  async #call(address, fn, version) {
    const data = ethers.concat([ethers.id(`${fn}(uint256)`).slice(0, 10), ethers.zeroPadValue(ethers.toBeHex(version), 32)]);
    let res;
    try {
      res = await this.fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: address, data }, 'latest'] }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new Error(`network: ${err.cause?.code ?? err.message}`);
    }
    const body = await res.json().catch(() => null);
    if (!body) throw new Error(`network: HTTP ${res.status}`);
    if (body.error) {
      const e = new Error(`revert: ${body.error.message ?? 'eth_call error'}`);
      e.code = 'CALL_EXCEPTION';
      throw e;
    }
    const raw = body.result;
    if (!raw || raw === '0x') return null;
    try {
      const [s] = ethers.AbiCoder.defaultAbiCoder().decode(['string'], raw);
      if (s) return s.startsWith('0x') ? s : `0x${s}`;
    } catch {
      /* jo string: provo bytes32 */
    }
    return ethers.dataLength(raw) === 32 && raw !== ethers.ZeroHash ? raw : null;
  }

  /** Checksum-i on-chain i versionit, ose null nëse kontrata nuk e njeh. Hedh gabim vetëm kur RPC nuk arrihet. */
  async checksum(tarId, version) {
    const c = TarChainReader.contractOf(tarId);
    if (!c || !Number.isInteger(version)) return null;
    // Kontrata e DCAP.Web i numëron versionet nga 0: versioni 1 i API-së = getChecksum(0) (verifikuar me Registry-n real).
    const index = version - 1;
    if (index < 0) return null;
    let lastErr = null;
    for (const fn of TarChainReader.FNS) {
      try {
        const value = await this.#call(c.address, fn, index);
        if (value) return value;
      } catch (err) {
        if (/timeout|ECONNREFUSED|fetch failed|network/i.test(err.message)) throw err;
        lastErr = err;
      }
    }
    if (lastErr && !/revert|CALL_EXCEPTION|missing revert|BAD_DATA/i.test(`${lastErr.code} ${lastErr.message}`)) throw lastErr;
    return null;
  }
}
const TAR_ID = /^urn:tar:[A-Za-z0-9.:_-]{1,200}$/;
const RECEIPT_ID = /^[A-Za-z0-9-]{1,100}$/;

/** Përmbajtja e TAR-it: vetëm prova kriptografike, asnjë e dhënë personale. */
export function gradeRecordPayload({ digest, previous, signer, timestamp, domain }) {
  return {
    type: RECORD_TYPE,
    schemaVersion: 1,
    gradeDigest: digest,
    previousDigest: previous,
    signer: ethers.getAddress(signer),
    signedAt: new Date(timestamp * 1000).toISOString(),
    eip712Domain: `${domain.name} v${domain.version} · chain ${domain.chainId} · ${domain.verifyingContract}`,
  };
}

function normalizeTar(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    tarId: typeof r.id === 'string' && TAR_ID.test(r.id) ? r.id : null,
    receipt: typeof r.receipt === 'string' ? r.receipt : null,
    version: Number.isInteger(r.version) ? r.version : null,
    checksum: typeof r.checksum === 'string' ? r.checksum : null,
    data: r.data && typeof r.data === 'object' ? r.data : r,
  };
}

/** Klienti HTTP i vërtetë për Compellio Gateway Registry API. */
export class CompellioHttpClient {
  constructor({ url, email, password, assetProfile = '', timeoutMs = 15_000, fetchImpl = globalThis.fetch }) {
    this.mode = 'live';
    this.baseUrl = url.replace(/\/+$/, '');
    this.email = email;
    this.password = password;
    this.assetProfile = assetProfile;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.token = null; // { value, expiresAt }
    this.authenticated = Boolean(email && password);
    // DCAP.Web nuk mbështet regjistrime paralele ("Register one TAR at a time"): shkrimet shkojnë një nga një.
    this.writeQueue = Promise.resolve();
  }

  #serial(fn) {
    const result = this.writeQueue.then(fn, fn);
    this.writeQueue = result.catch(() => {});
    return result;
  }

  async #login() {
    const form = new FormData();
    form.append('Email', this.email);
    form.append('PassWord', this.password);
    const res = await this.fetch(`${this.baseUrl}/api/v1/Token`, { method: 'POST', body: form, signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`Hyrja në Compellio dështoi (HTTP ${res.status}). Kontrollo COMPELLIO_EMAIL / COMPELLIO_PASSWORD.`);
    const body = await res.json();
    if (typeof body?.access_token !== 'string') throw new Error('Compellio nuk ktheu access_token.');
    const ttl = Number(body.expires_in) > 0 ? Number(body.expires_in) : 3600;
    this.token = { value: body.access_token, expiresAt: Date.now() + (ttl - 60) * 1000 };
  }

  /** Kërkesë me x-session-key; në 401 rihyn një herë (token-i ka skaduar). 404 → null. */
  async #request(method, path, body, retry = true, raw = false) {
    const headers = { Accept: 'application/json' };
    // Registry lokal (DCAP.Web) nuk kërkon autentifikim; Compellio Gateway kërkon x-session-key.
    if (this.authenticated) {
      if (!this.token || Date.now() >= this.token.expiresAt) await this.#login();
      headers['x-session-key'] = this.token.value;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (res.status === 401 && retry && this.authenticated) {
      this.token = null;
      return this.#request(method, path, body, false, raw);
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Compellio ${method} ${path} → HTTP ${res.status} ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return null;
    return raw ? res.text() : res.json();
  }

  /** Teksti i kanonikalizuar i versionit, pikërisht bajtet që Registry hash-on për checksum-in. */
  async getCanonical(tarId, version) {
    if (!TAR_ID.test(tarId) || !Number.isInteger(version)) return null;
    return this.#request('GET', `/api/v1/TAR/version/canonicalized/${tarId}:${version}`, undefined, true, true);
  }

  /** Kontroll në nisje: Registry arrihet (dhe, për Gateway, kredencialet pranohen)? */
  async verifyConnection() {
    if (this.authenticated) await this.#login();
    await this.#request('GET', `/api/v1/TAR/receipt/${randomUUID()}`); // pritet 404 → null
  }

  #withProfile(data) {
    return this.assetProfile ? { '@context': this.assetProfile, ...data } : data;
  }

  async create(data) {
    return this.#serial(async () => normalizeTar(await this.#request('POST', '/api/v1/TAR', this.#withProfile(data))));
  }

  async update(tarId, data) {
    if (!TAR_ID.test(tarId)) throw new Error('tarId i pavlefshëm.');
    return this.#serial(async () => normalizeTar(await this.#request('PUT', `/api/v1/TAR/${tarId}`, this.#withProfile(data))));
  }

  async getLatest(tarId) {
    if (!TAR_ID.test(tarId)) return null;
    return normalizeTar(await this.#request('GET', `/api/v1/TAR/${tarId}`));
  }

  async getVersion(tarId, version) {
    if (!TAR_ID.test(tarId) || !Number.isInteger(version)) return null;
    return normalizeTar(await this.#request('GET', `/api/v1/TAR/version/${tarId}:${version}`));
  }

  async getByReceipt(receipt) {
    if (!RECEIPT_ID.test(receipt)) return null;
    return normalizeTar(await this.#request('GET', `/api/v1/TAR/receipt/${receipt}`));
  }
}

/**
 * Registry i simuluar në memorie (pa llogari Compellio): të njëjtat rregulla si API-ja —
 * receipt menjëherë, tarId (urn:tar:…) dhe checksum, version që rritet me çdo PUT.
 */
export class MockCompellioClient {
  constructor() {
    this.mode = 'mock';
    this.tars = new Map(); // tarId => [{ version, checksum, receipt, data }]
    this.receipts = new Map(); // receipt => { tarId, version }
  }

  #save(tarId, data, receipt = randomUUID()) {
    const versions = this.tars.get(tarId) ?? [];
    const version = versions.length + 1;
    const checksum = tarChecksum(data); // si Registry: SHA-256(JCS(payload))
    versions.push({ version, checksum, receipt, data });
    this.tars.set(tarId, versions);
    this.receipts.set(receipt, { tarId, version });
    return { tarId, receipt, version, checksum, data };
  }

  async create(data) {
    const tarId = `urn:tar:eip155.31337:${ethers.hexlify(ethers.randomBytes(20)).slice(2)}`;
    return this.#save(tarId, data);
  }

  async update(tarId, data) {
    if (!this.tars.has(tarId)) throw new Error('TAR nuk ekziston.');
    return this.#save(tarId, data);
  }

  async getLatest(tarId) {
    const v = this.tars.get(tarId);
    return v ? { tarId, ...v[v.length - 1] } : null;
  }

  async getVersion(tarId, version) {
    const v = this.tars.get(tarId)?.find((x) => x.version === version);
    return v ? { tarId, ...v } : null;
  }

  async getByReceipt(receipt) {
    const r = this.receipts.get(receipt);
    return r ? this.getVersion(r.tarId, r.version) : null;
  }

  /** Ekuivalenti i leximit të checksum-it nga smart contract-i i TAR-it (zinxhiri i simuluar). */
  async onChainChecksum(tarId, version) {
    return this.tars.get(tarId)?.find((x) => x.version === version)?.checksum ?? null;
  }

  /** Rindërton një version të ruajtur (mock jeton në memorie) pas rinisjes së serverit. */
  restore(ref, data) {
    if (!ref?.tarId || this.receipts.has(ref.receipt)) return;
    this.#save(ref.tarId, data, ref.receipt ?? randomUUID());
  }
}

/** Logjika e SEMS mbi Registry-n: regjistrimi i notës dhe kontrolli i saj gjatë verifikimit publik. */
export class GradeRegistry {
  constructor(client, chain = null) {
    this.client = client;
    this.mode = client?.mode ?? 'off';
    this.enabled = Boolean(client);
    // Lexuesi i checksum-it on-chain: RPC i zinxhirit të Registry-t (live) ose vetë mock-u.
    this.chain = chain ?? (client?.onChainChecksum ? { checksum: (t, v) => client.onChainChecksum(t, v) } : null);
  }

  /**
   * Hapi 5 "Verify" i udhëzuesit BlockJump: SHA-256(JCS(payload)) krahasohet me checksum-in e Registry-t
   * dhe me atë që ruan smart contract-i i TAR-it. onChain: MATCH | MISMATCH | NOT_FOUND | UNAVAILABLE | SKIPPED
   */
  async #integrity(tar, tarId) {
    let canonical = null;
    if (this.client.getCanonical && tarId && Number.isInteger(tar.version)) {
      canonical = await this.client.getCanonical(tarId, tar.version).catch(() => null);
    }
    // Të gjitha llogariten nga të dhënat; checksum-i që deklaron Registry nuk përdoret si referencë.
    const candidates = payloadChecksums(tar.data ?? {}, canonical);
    const matchOf = (value) => candidates.find((c) => sameChecksum(c, value)) ?? null;
    const registryHit = matchOf(tar.checksum);
    const result = {
      computed: registryHit ?? candidates[candidates.length - 1],
      registry: tar.checksum ?? null,
      registryMatches: Boolean(registryHit),
      onChain: 'SKIPPED',
      onChainValue: null,
    };
    if (!this.chain || !tarId || !Number.isInteger(tar.version)) return result;
    try {
      const value = await this.chain.checksum(tarId, tar.version);
      result.onChainValue = value;
      if (!value) result.onChain = 'NOT_FOUND';
      // Krahasohet me hash-in e llogaritur nga të dhënat që na ktheu Registry, jo me checksum-in që deklaron vetë Registry.
      else result.onChain = matchOf(value) ? 'MATCH' : 'MISMATCH';
    } catch (err) {
      console.warn(`[compellio] checksum on-chain: ${err.message}`);
      result.onChain = 'UNAVAILABLE';
    }
    return result;
  }

  /**
   * Regjistron versionin e notës. Nota e parë → POST (TAR i ri). Ndryshimi → PUT mbi TAR-in e notës paraprake.
   * Kthen ref = { tarId, receipt, version, checksum, registeredAt, mock }. Dështimi → 502 (nota nuk ruhet).
   */
  async recordGrade(record, previousRef = null) {
    if (!this.enabled) return null;
    try {
      const data = gradeRecordPayload(record);
      // Një notë e regjistruar më parë në Registry-n e simuluar nuk ekziston në Registry-n e vërtetë: TAR i ri (POST).
      if (previousRef?.mock && this.mode !== 'mock') previousRef = null;
      let tarId = previousRef?.tarId ?? null;
      if (!tarId && previousRef?.receipt) tarId = (await this.client.getByReceipt(previousRef.receipt))?.tarId ?? null;
      const tar = tarId ? await this.client.update(tarId, data) : await this.client.create(data);
      if (!tar || (!tar.tarId && !tar.receipt)) throw new Error('Përgjigje e papritur nga Registry.');
      return {
        tarId: tar.tarId,
        receipt: tar.receipt,
        version: tar.version,
        checksum: tar.checksum,
        registeredAt: new Date().toISOString(),
        mock: this.mode === 'mock',
      };
    } catch (err) {
      throw new HttpError(502, 'REGISTRY_FAILED', `Regjistrimi në Compellio Registry dështoi: ${err.message}`);
    }
  }

  /**
   * Kontroll i pavarur: lexon TAR-in nga Compellio dhe krahason hash-in dhe nënshkruesin.
   * status: REGISTERED | MISMATCH | NOT_FOUND | NOT_REGISTERED | UNAVAILABLE | DISABLED
   */
  async check(ref, { digest, signer }) {
    if (!this.enabled) return { status: 'DISABLED' };
    if (!ref || (!ref.tarId && !ref.receipt)) return { status: 'NOT_REGISTERED' };
    try {
      let tar = null;
      if (ref.tarId && Number.isInteger(ref.version)) tar = await this.client.getVersion(ref.tarId, ref.version);
      if (!tar && ref.receipt) tar = await this.client.getByReceipt(ref.receipt);
      if (!tar) return { status: 'NOT_FOUND', tarId: ref.tarId ?? null, receipt: ref.receipt ?? null };

      const d = tar.data ?? {};
      const matches = d.type === RECORD_TYPE && d.gradeDigest === digest && Boolean(signer) && d.signer === signer;
      const tarId = tar.tarId ?? ref.tarId ?? null;
      const latest = matches && tarId ? await this.client.getLatest(tarId) : null;
      const integrity = await this.#integrity(tar, tarId);
      // Blockchain-i ruan tjetër checksum → të dhënat në Registry janë ndryshuar pas ankorimit.
      const tampered = integrity.onChain === 'MISMATCH';
      return {
        status: matches && !tampered ? 'REGISTERED' : 'MISMATCH',
        integrity,
        tarId,
        receipt: tar.receipt ?? ref.receipt ?? null,
        version: tar.version ?? ref.version ?? null,
        checksum: tar.checksum ?? null,
        superseded: Boolean(latest && tar.version && latest.version > tar.version),
        mock: this.mode === 'mock',
      };
    } catch (err) {
      console.warn(`[compellio] leximi dështoi: ${err.message}`);
      return { status: 'UNAVAILABLE', tarId: ref.tarId ?? null, receipt: ref.receipt ?? null };
    }
  }
}

export function createRegistry(config) {
  const c = config.compellio;
  if (c.mode === 'off') return new GradeRegistry(null);
  if (c.mode === 'mock') return new GradeRegistry(new MockCompellioClient());
  const chain = c.chainRpc ? new TarChainReader({ rpcUrl: c.chainRpc, timeoutMs: c.timeoutMs }) : null;
  return new GradeRegistry(new CompellioHttpClient(c), chain);
}
