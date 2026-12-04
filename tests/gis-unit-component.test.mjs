import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const component = fs.readFileSync(new URL("../src/pages/GISUnitPortal.jsx", import.meta.url), "utf8");
const styles = fs.readFileSync(new URL("../src/pages/GISUnitPortal.css", import.meta.url), "utf8");

test("GIS Unit component owns its page-scoped stylesheet", () => {
  assert.match(component, /import\s+["']\.\/GISUnitPortal\.css["']/);
  assert.doesNotMatch(component, /styles\/gis-unit\.css/);
  assert.match(styles, /\.gis-unit\s*\{/);
  assert.match(styles, /\.gis-map\s*\{/);
  assert.match(styles, /\.gis-tabs\s*\{/);
});

test("GIS capture state and GPS capability are defined before use", () => {
  assert.match(component, /\[captureMode,setCaptureMode\]=useState\("?"?\)/);
  assert.match(component, /\[captureCoords,setCaptureCoords\]=useState\(\[\]\)/);
  assert.match(component, /const gps=\(\)=>new Promise/);
  assert.match(component, /if\(!navigator\.geolocation\)/);
});

test("GIS Unit is exposed as a distinct workspace without replacing the existing GPS register", async () => {
  const portal = fs.readFileSync(new URL("../src/pages/GISMappingPortal.jsx", import.meta.url), "utf8");
  assert.match(portal, /import GISUnitPortal from ["']\.\/GISUnitPortal["']/);
  assert.match(portal, /function GISMappingRecordsPortal/);
  assert.match(portal, /GIS Mapping and GPS Register/);
  assert.match(portal, /GIS Unit Portal/);
  assert.match(portal, /GISUnitPortal \{\.\.\.props\}/);
  assert.match(portal, /gisFieldEntries/);
  assert.match(portal, /Save GPS field entry/);
});
