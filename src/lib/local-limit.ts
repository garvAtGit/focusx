/**
 * Sliding-window limit kept in this server's memory: no network, so it can neither fail nor
 * use up a quota. Each running server counts its own traffic.
 */
export class LocalLimit {
  private windows = new Map<string, { start: number; current: number; previous: number }>();

  constructor(private max: number, private windowMs: number) {}

  check(key: string, now = Date.now()) {
    const start = now - (now % this.windowMs);
    let w = this.windows.get(key);
    if (!w || w.start !== start) {
      w = { start, current: 0, previous: w && w.start === start - this.windowMs ? w.current : 0 };
      this.windows.delete(key);
      this.windows.set(key, w);
      // Oldest entries go first, so one flood of addresses can't grow memory for ever.
      if (this.windows.size > 10_000) this.windows.delete(this.windows.keys().next().value!);
    }
    const used = w.current + w.previous * (1 - (now - start) / this.windowMs);
    const success = used + 1 <= this.max;
    if (success) w.current += 1;
    return { success, limit: this.max, remaining: Math.max(0, Math.floor(this.max - used - (success ? 1 : 0))), reset: start + this.windowMs };
  }
}
