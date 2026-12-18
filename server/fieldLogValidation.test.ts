import test from "node:test";
import assert from "node:assert/strict";
import { validateFieldLogInput } from "./fieldLogValidation.js";

test("field log validates real dates, measurements, and monotonically increasing drilled depth", () => {
  const base = { log_date: "2026-12-18", activity: "Drilled through weathered basalt", drilled_depth_m: 82.5 };
  assert.equal(validateFieldLogInput(base, 80).value?.drilled_depth_m, 82.5);
  assert.match(validateFieldLogInput({ ...base, drilled_depth_m: 79 }, 80).error || "", /less than the latest/);
  assert.match(validateFieldLogInput({ ...base, log_date: "2026-02-31" }).error || "", /real calendar date/);
  assert.match(validateFieldLogInput({ ...base, water_strike_depth_m: -1 }).error || "", /real calendar date/);
});

test("field log normalizes optional measurements and bounds narrative fields", () => {
  const result = validateFieldLogInput({ log_date: "2026-12-18", activity: "  Rotary drilling  ", materials_used: "x".repeat(1100) });
  assert.equal(result.value?.activity, "Rotary drilling");
  assert.equal(result.value?.drilled_depth_m, null);
  assert.equal(result.value?.materials_used.length, 1000);
});
