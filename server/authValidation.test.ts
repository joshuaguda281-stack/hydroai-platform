import test from "node:test";
import assert from "node:assert/strict";
import { validateSignupInput } from "./authValidation.js";

const valid = { name: "A User", email: "user@example.test", password: "correct horse battery", role: "customer" };
test("signup accepts supported account types and normalized email syntax", () => {
  assert.equal(validateSignupInput(valid), null);
  assert.equal(validateSignupInput({ ...valid, role: "provider", email: " USER@example.test " }), null);
});
test("signup rejects short passwords, invalid email, blank names, and privilege escalation", () => {
  assert.match(validateSignupInput({ ...valid, password: "short" }) || "", /12 characters/);
  assert.match(validateSignupInput({ ...valid, email: "broken" }) || "", /valid email/);
  assert.match(validateSignupInput({ ...valid, name: " " }) || "", /Name/);
  assert.match(validateSignupInput({ ...valid, role: "admin" }) || "", /customer.*provider/);
});
