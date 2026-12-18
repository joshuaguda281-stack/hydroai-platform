import test from "node:test";
import assert from "node:assert/strict";
import { parseVesCsvText } from "./vesCsv.js";

test("parser sorts valid measurements and accepts rhoa alias", () => {
  const result = parseVesCsvText("rhoa,ab2\n20,5\n10,2\n");
  assert.deepEqual(result.points, [{ ab2: 2, rho_a: 10 }, { ab2: 5, rho_a: 20 }]);
  assert.equal(result.error, "");
});

test("parser explains missing columns and too few valid rows", () => {
  assert.match(parseVesCsvText("x,y\n1,2").error, /Missing required columns/);
  assert.match(parseVesCsvText("ab2,rho_a\n0,10\n2,nope").error, /at least two are required/);
});

test("parser reports skipped invalid rows while retaining usable points", () => {
  const result = parseVesCsvText("ab2,mn2,rho_a\n3,1,20\nnope,1,10\n1,0,5");
  assert.equal(result.points.length, 2);
  assert.match(result.error, /skipped invalid/);
  assert.deepEqual(result.points.map((p) => p.ab2), [1, 3]);
});
