import { randomBytes } from 'node:crypto';

/**
 * Ruajtja e nonce-ve me përdorim të vetëm (single-use) dhe skadim.
 * - nonce: 16 byte kriptografikisht të rastësishëm (32 karaktere hex)
 * - consume() e FSHIN nonce-in para çdo verifikimi => replay i pamundur
 */
export class NonceStore {
  constructor({ ttlMs = 5 * 60 * 1000, maxEntries = 10_000, maxPerAddress = 5, now = () => Date.now() } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.maxPerAddress = maxPerAddress;
    this.now = now;
    this.entries = new Map();
    this.timer = null;
  }

  static generate() {
    return randomBytes(16).toString('hex');
  }

  issue(address, buildMessage) {
    this.sweep();
    // Kufizo nonce-t e hapura për adresë (kundër mbushjes së memories).
    const own = [...this.entries].filter(([, r]) => r.address === address);
    while (own.length >= this.maxPerAddress) this.entries.delete(own.shift()[0]);
    if (this.entries.size >= this.maxEntries) {
      const err = new Error('Shumë kërkesa autentifikimi në pritje. Provo përsëri pas pak.');
      err.status = 503;
      err.code = 'NONCE_CAPACITY';
      throw err;
    }

    const nonce = NonceStore.generate();
    const issuedAt = new Date(this.now());
    const expiresAt = new Date(issuedAt.getTime() + this.ttlMs);
    const message = buildMessage({ nonce, issuedAt, expiresAt });
    this.entries.set(nonce, { address, message, expiresAt: expiresAt.getTime() });
    return { nonce, message, issuedAt, expiresAt };
  }

  /** Merr dhe fshin atomikisht nonce-in. Kthen null nëse mungon ose ka skaduar. */
  consume(nonce) {
    const record = this.entries.get(nonce);
    this.entries.delete(nonce);
    if (!record) return null;
    if (record.expiresAt <= this.now()) return null;
    return record;
  }

  sweep() {
    const t = this.now();
    for (const [nonce, r] of this.entries) if (r.expiresAt <= t) this.entries.delete(nonce);
  }

  start(intervalMs = 60_000) {
    this.stop();
    this.timer = setInterval(() => this.sweep(), intervalMs);
    this.timer.unref();
    return this;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
