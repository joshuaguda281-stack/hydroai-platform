import crypto from "crypto";

type WindowEntry = { count: number; resetAt: number };

export class FixedWindowLimiter {
  private entries = new Map<string, WindowEntry>();
  constructor(readonly maxAttempts: number, readonly windowMs: number, private readonly now = () => Date.now()) {}

  consume(key: string) {
    const now = this.now();
    if (this.entries.size > 10_000) {
      for (const [entryKey, value] of this.entries) {
        if (value.resetAt <= now) this.entries.delete(entryKey);
      }
    }
    let entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.entries.set(key, entry);
    }
    if (entry.count >= this.maxAttempts) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
    }
    entry.count += 1;
    return { allowed: true, remaining: this.maxAttempts - entry.count, retryAfterSeconds: 0 };
  }

  get size() { return this.entries.size; }
}

export function fingerprint(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 16);
}
