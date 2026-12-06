/**
 * Lista e sesioneve të revokuara (jti -> skadimi). JWT-të janë pa gjendje; kjo listë siguron
 * që pas logout-it ose Kill-Switch-it, i njëjti token të mos pranohet më edhe nëse vidhet.
 */
export class SessionRevocations {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.map = new Map();
  }

  revoke(jti, expSeconds) {
    if (!jti) return;
    this.map.set(jti, (expSeconds ?? 0) * 1000 || this.now() + 15 * 60 * 1000);
    this.sweep();
  }

  has(jti) {
    return this.map.has(jti);
  }

  sweep() {
    const t = this.now();
    for (const [k, exp] of this.map) if (exp <= t) this.map.delete(k);
  }
}
