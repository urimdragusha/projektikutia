/**
 * Regjistri i auditimit të sigurisë (ring buffer në memorie, vetëm-shtim).
 * Ndryshimet e lejeve ruhen në mënyrë të pandryshueshme edhe on-chain përmes eventeve;
 * ky regjistër i bashkon me veprimet e aplikacionit (hyrje, nota, shikime PII).
 */
export class AuditLog {
  constructor({ capacity = 500, silent = false } = {}) {
    this.capacity = capacity;
    this.silent = silent;
    this.entries = [];
    this.seq = 0;
  }

  append({ actor = null, action, target = null, details = null, severity = 'info', txHash = null }) {
    const entry = Object.freeze({
      id: ++this.seq,
      timestamp: new Date().toISOString(),
      actor,
      action,
      target,
      details,
      severity,
      txHash,
    });
    this.entries.push(entry);
    if (this.entries.length > this.capacity) this.entries.shift();
    if (!this.silent) {
      const who = actor ? ` actor=${actor}` : '';
      const what = target ? ` target=${target}` : '';
      console.log(`[audit] ${entry.timestamp} ${severity.toUpperCase()} ${action}${who}${what}${details ? ` — ${details}` : ''}`);
    }
    return entry;
  }

  list(limit = 50) {
    return this.entries.slice(-limit).reverse();
  }
}
