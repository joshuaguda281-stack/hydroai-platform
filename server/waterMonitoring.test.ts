import test from "node:test";
import assert from "node:assert/strict";
import { parseWaterReading, summarizeWaterMeter } from "./waterMonitoring.js";

const meter: any = { id: "m1", owner_user_id: 1, name: "Home", location: "Kitchen", daily_limit_liters: 500, tds_warning_threshold_mg_l: 700, ec_warning_threshold_us_cm: 1200, device_key_hash: "hash", created_at: "2026-01-01T00:00:00Z", last_seen_at: null };
test("water readings require a valid totalizer and bound sensor values", () => {
  assert.equal(parseWaterReading({ total_liters: 120 }).value?.total_liters, 120);
  assert.ok(parseWaterReading({ total_liters: -2 }).error);
  assert.ok(parseWaterReading({ total_liters: 120, ec_us_cm: "NaN" }).error);
});
test("meter summary detects consumption and configured quality thresholds", () => {
  const readings: any[] = [
    { recorded_at: "2026-12-18T08:00:00.000Z", total_liters: 1000, tds_mg_l: 850, ec_us_cm: 1400 },
    { recorded_at: "2026-12-18T09:00:00.000Z", total_liters: 1700, tds_mg_l: 850, ec_us_cm: 1400 },
  ];
  const report = summarizeWaterMeter(meter, readings, new Date("2026-12-18T09:01:00.000Z"));
  assert.equal(report.daily_consumption_liters, 700);
  assert.deepEqual(report.alerts.map((x) => x.code), ["daily_limit", "tds_threshold", "ec_threshold"]);
});
