import test from "node:test";
import assert from "node:assert/strict";
import { canAcceptQuote, toPublicProvider } from "./providerDirectory.js";

const profile = {
  id: "company-1", user_id: 5, business_name: "Example Drilling Ltd", contact_phone: "private",
  county: "Nairobi", service_areas: ["Nairobi"], services: ["Borehole drilling"],
  rigs_and_equipment: "DTH rig", wra_licence_number: "WRA/TEST/1",
  verification_status: "Verified", availability_status: "Available", updated_at: "2026-01-01",
};

test("public directory excludes unreviewed profiles and private contact fields", () => {
  assert.equal(toPublicProvider({ ...profile, verification_status: "Pending" }), null);
  const published = toPublicProvider(profile);
  assert.equal(published.business_name, profile.business_name);
  assert.equal("contact_phone" in published, false);
});

test("quote submission requires the exact reviewed, available company id", () => {
  assert.equal(canAcceptQuote(profile, "company-1"), true);
  assert.equal(canAcceptQuote(profile, "forged-id"), false);
  assert.equal(canAcceptQuote({ ...profile, availability_status: "Paused" }, "company-1"), false);
  assert.equal(canAcceptQuote({ ...profile, verification_status: "Pending" }, "company-1"), false);
});
