import test from "node:test";
import assert from "node:assert/strict";
import {csvToGeoJSON,normalizeFeatureCollection,validateLayerMetadata,validateWgs84,toFeature} from "../src/gisUnit/gisUnitUtils.js";
test("GIS Unit validates WGS84 longitude/latitude bounds",()=>{assert.equal(validateWgs84(36.7,-3.2),true);assert.throws(()=>validateWgs84(181,0));assert.throws(()=>validateWgs84(0,91));});
test("GIS Unit normalizes GeoJSON Feature to FeatureCollection",()=>{const f=toFeature({type:"Point",coordinates:[36.7,-3.2]});assert.equal(normalizeFeatureCollection(f).features.length,1);assert.throws(()=>normalizeFeatureCollection({type:"FeatureCollection",features:"bad"}));});
test("GIS Unit imports CSV with lat/lon fields as WGS84 points",()=>{const result=csvToGeoJSON('name,latitude,longitude\nSite A,-3.2,36.7');assert.equal(result.features.length,1);assert.deepEqual(result.features[0].geometry.coordinates,[36.7,-3.2]);assert.throws(()=>csvToGeoJSON('name,latitude\nA,-3.2'));});
test("GIS Unit requires complete source metadata and positional accuracy",()=>{assert.equal(validateLayerMetadata({name:"RANGELAND_LONGIDO_IRPA_20261204_V01",category:"rangeland zones",source:"Survey",date:"2026-12-04",author:"GIS Analyst",accuracy:5}),true);assert.throws(()=>validateLayerMetadata({name:"Rangeland"}));});
