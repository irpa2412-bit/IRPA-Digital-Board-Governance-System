import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../src/gisUnit.mjs", import.meta.url), "utf8");

test("GIS Worker exposes a dedicated /api/gis router", () => {
  assert.match(worker, /export function createGisUnitRouter/);
  assert.match(worker, /pathname\.startsWith\("\/api\/gis\/"\)/);
});

test("GIS Worker restricts editing to registered GIS roles", () => {
  assert.match(worker, /GIS Analyst/);
  assert.match(worker, /GIS Officer/);
  assert.match(worker, /GIS Specialist/);
  assert.match(worker, /GIS Technician/);
});

test("GIS Worker protects ACTUAL layers from deletion", () => {
  assert.match(worker, /ACTUAL GIS layers cannot be deleted/);
});

test("GIS Worker stamps environment and provenance", () => {
  assert.match(worker, /provenance:"IRPA GIS Unit Worker"/);
  assert.match(worker, /environment:env\.IRPA_ENVIRONMENT/);
});

test("GIS Worker grants administrator access only to an active Administrator profile", () => {
  assert.match(worker, /roleData\.adminProfiles\?\.active===true&&lower\(roleData\.adminProfiles\.role\)==="administrator"/);
  assert.doesNotMatch(worker, /claims\.admin===true/);
  assert.doesNotMatch(worker, /irpa2412@gmail\.com/);
});
