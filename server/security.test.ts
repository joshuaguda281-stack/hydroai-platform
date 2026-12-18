import test from "node:test";
import assert from "node:assert/strict";
import { FixedWindowLimiter, fingerprint } from "./security.js";

test("fixed-window limiter allows only the configured number of attempts", () => {
  let now = 10_000;
  const limiter = new FixedWindowLimiter(2, 1_000, () => now);
  assert.equal(limiter.consume("client-a").allowed, true);
  assert.equal(limiter.consume("client-a").allowed, true);
  const blocked = limiter.consume("client-a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 1);
  assert.equal(limiter.consume("client-b").allowed, true);
  now += 1_001;
  assert.equal(limiter.consume("client-a").allowed, true);
});

test("fingerprints are stable and do not disclose source identifiers", () => {
  const value = fingerprint("203.0.113.12");
  assert.equal(value, fingerprint("203.0.113.12"));
  assert.match(value, /^[a-f0-9]{16}$/);
  assert.equal(value.includes("203"), false);
});
