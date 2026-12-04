import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {featureCollectionCentroid,normalizePlotFeatures,parseGoogleMapsReference,polygonMetrics,validatePosition} from "../src/utils/gisPlotExtractor.mjs";
const square={type:"Feature",properties:{name:"Test plot"},geometry:{type:"Polygon",coordinates:[[[36, -3],[36.001,-3],[36.001,-3.001],[36,-3.001],[36,-3]]]}};
test("normalizes and closes imported plot rings using WGS 84 longitude-latitude order",()=>{
 const result=normalizePlotFeatures(square);
 assert.equal(result.features.length,1);
 assert.deepEqual(result.features[0].geometry.coordinates[0][0],[36,-3]);
 assert.deepEqual(result.features[0].geometry.coordinates[0].at(-1),[36,-3]);
});
test("rejects invalid WGS 84 coordinates and malformed feature collections",()=>{
 assert.throws(()=>validatePosition([181,0]),/WGS 84/);
 assert.throws(()=>validatePosition([0,91]),/WGS 84/);
 assert.throws(()=>normalizePlotFeatures({type:"FeatureCollection",features:[]}),/No supported/);
});
test("calculates non-zero geodesic plot area, perimeter and vertex count",()=>{
 const metrics=polygonMetrics(normalizePlotFeatures(square));
 assert.ok(metrics.areaM2>1000&&metrics.areaM2<15000);
 assert.ok(metrics.areaHa>0);
 assert.ok(metrics.perimeterM>300&&metrics.perimeterM<600);
 assert.equal(metrics.vertices,4);
});
test("computes a centroid for plot features",()=>{
 assert.deepEqual(featureCollectionCentroid(normalizePlotFeatures(square)),[36.0004,-3.0004]);
});
test("reads Google Maps coordinate URLs and literal coordinate pairs as points",()=>{
 const fromUrl=parseGoogleMapsReference("https://www.google.com/maps/@-3.12345,36.54321,15z");
 assert.deepEqual(fromUrl.geometry.coordinates,[36.54321,-3.12345]);
 const fromPair=parseGoogleMapsReference("-3.1, 36.5");
 assert.deepEqual(fromPair.geometry.coordinates,[36.5,-3.1]);
});
test("rejects Maps references without extractable coordinates rather than claiming polygon extraction",()=>{
 assert.throws(()=>parseGoogleMapsReference("https://maps.app.goo.gl/example"),/Could not read coordinates/);
});

test("mapping workspace exposes plot extraction and printable output without replacing GPS register",()=>{
 const page=readFileSync(new URL("../src/pages/GISMappingPortal.jsx",import.meta.url),"utf8");
 const component=readFileSync(new URL("../src/pages/GISPlotExtractor.jsx",import.meta.url),"utf8");
 assert.ok(page.includes('import GISPlotExtractor from "./GISPlotExtractor"'));
 assert.ok(page.includes("<GISPlotExtractor/>"));
 assert.ok(page.includes("GPS Field Register"));
 assert.ok(component.includes("Print / Save as PDF"));
 assert.ok(component.includes("Export GeoJSON"));
 assert.ok(component.includes("Export KML for Google Earth"));
 assert.ok(component.includes("application/vnd.google-earth.kmz"));
});
