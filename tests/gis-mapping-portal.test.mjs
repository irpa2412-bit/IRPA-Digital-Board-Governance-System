import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {GIS_COORDINATE_REFERENCE_SYSTEM,validateWgs84Coordinates,partitionGisMapEntries,fitGisMap,buildGisKml,toWebMercator,buildGoogleMapsRecordUrl,buildGoogleMapsFilteredUrl,buildGoogleEarthRecordUrl,GOOGLE_MAPS_WAYPOINT_LIMIT} from "../src/gis/gisMapUtils.js";
const page=readFileSync(new URL("../src/pages/GISMappingPortal.jsx",import.meta.url),"utf8");
const map=readFileSync(new URL("../src/gis/GISNoKeyMap.jsx",import.meta.url),"utf8");
test("GIS portal captures GPS, supports manual WGS84 input and shows an unsaved draft preview",()=>{
 assert.ok(page.includes("navigator.geolocation.getCurrentPosition"));
 assert.ok(page.includes('name="latitude"'));
 assert.ok(page.includes('name="longitude"'));
 assert.ok(page.includes("Preview, not saved yet"));
 assert.ok(page.includes("accuracyMeters"));
 assert.ok(page.includes("recordedAt"));
});
test("GIS map uses no-key OpenStreetMap tiles and renders multiple selectable markers",()=>{
 assert.ok(map.includes("https://tile.openstreetmap.org/"));
 assert.ok(map.includes("points.map("));
 assert.ok(map.includes("onSelect(p)"));
 assert.ok(page.includes("GISNoKeyMap"));
 assert.ok(!page.includes("output=embed"));
 assert.ok(!page.includes("googleMapUrl"));
});
test("GIS register source remains gisFieldEntries and keeps provenance checks",()=>{
 assert.ok(page.includes('collection(db,"gisFieldEntries")'));
 assert.ok(page.includes("function isTrialDataMode()"));
 assert.ok(page.includes("irpaActualDataAccessVerified"));
 assert.ok(page.includes("irpaPortalDataEntryVerifications"));
 assert.ok(page.includes('recordOrigin:trial?"TRIAL":"PRODUCTION"'));
 assert.ok(!page.includes('collection(db,"researchSubmissions")'));
 assert.ok(!page.includes('collection(db,"researchObservations")'));
});
test("WGS84 EPSG:4326 contract rejects out-of-range coordinates",()=>{
 assert.equal(GIS_COORDINATE_REFERENCE_SYSTEM.code,4326);
 assert.equal(validateWgs84Coordinates(-2.5,36.7),true);
 assert.throws(()=>validateWgs84Coordinates(91,36.7),/latitude/);
 assert.throws(()=>validateWgs84Coordinates(-2.5,181),/longitude/);
});
test("map preparation separates production, TRIAL and unclassified records",()=>{
 const result=partitionGisMapEntries([
  {id:"p",recordOrigin:"PRODUCTION",latitude:-2.5,longitude:36.7,locationName:"Production"},
  {id:"t",recordOrigin:"TRIAL",latitude:-2.6,longitude:36.8,locationName:"Trial"},
  {id:"u",recordOrigin:"UNVERIFIED",latitude:-2.7,longitude:36.9,locationName:"Unknown"},
  {id:"bad",recordOrigin:"PRODUCTION",latitude:91,longitude:36,locationName:"Bad"}
 ]);
 assert.equal(result.production.length,1);
 assert.equal(result.trial.length,1);
 assert.equal(result.notPlotted.length,2);
 assert.match(result.notPlotted[0].reason,/not verified/);
 assert.match(result.notPlotted[1].reason,/bounds/);
});
test("map fitting and Web Mercator projection return finite positions",()=>{
 const fit=fitGisMap([{latitude:-2.5,longitude:36.7},{latitude:-2.6,longitude:36.8}]);
 assert.ok(Number.isFinite(fit.zoom));
 assert.ok(Number.isFinite(toWebMercator(-2.5,36.7,fit.zoom).x));
});
test("KML export contains production points only and excludes private recorder fields",()=>{
 const kml=buildGisKml([
  {recordOrigin:"PRODUCTION",locationName:"Field & site",project:"Rangeland",activity:"Survey",recordedAt:"2026-12-01",latitude:-2.5,longitude:36.7,createdByEmail:"private@example.test",notes:"private note"},
  {recordOrigin:"TRIAL",locationName:"Trial",latitude:-2.6,longitude:36.8},
  {recordOrigin:"SAMPLE",locationName:"Sample",latitude:-2.7,longitude:36.9}
 ]);
 assert.match(kml,/Field &amp; site/);
 assert.match(kml,/36.7,-2.5,0/);\n assert.match(kml,/name="recordOrigin"><value>PRODUCTION<\\/value>/);
 assert.doesNotMatch(kml,/private@example.test|private note|Trial|Sample/);\n const optional=buildGisKml([{recordOrigin:"PRODUCTION",locationName:"A",latitude:-2.5,longitude:36.7,notes:"chosen note",createdByEmail:"chosen@example.test",createdByName:"Recorder"}],{includeNotes:true,includeContact:true});\n assert.match(optional,/chosen note/);assert.match(optional,/chosen@example.test/);
});
test("GIS portal exposes filters, TRIAL toggle, test mode, KML export and Google Earth links",()=>{
 for(const value of ["Show TRIAL markers","Test the map","Download for Google Earth","Map (OpenStreetMap)","Google Maps","Earth","Show on map","OpenStreetMap"])assert.ok(page.includes(value),value);
 assert.ok(page.includes("earth.google.com/web/"));
});
test("GIS portal preserves the read-only register and avoids update/delete operations",()=>{
 assert.ok(page.includes("GPS field register"));
 assert.ok(!page.includes("updateDoc("));
 assert.ok(!page.includes("deleteDoc("));
});

test("Google Maps and Earth deep links use validated WGS84 coordinates and bounded waypoints",()=>{
 const a={recordOrigin:"PRODUCTION",latitude:-2.5,longitude:36.7,locationName:"A"};
 const b={recordOrigin:"PRODUCTION",latitude:-2.6,longitude:36.8,locationName:"B"};
 const c={recordOrigin:"PRODUCTION",latitude:-2.7,longitude:36.9,locationName:"C"};
 assert.match(buildGoogleMapsRecordUrl(a),/query=-2.5%2C36.7/);
 assert.match(buildGoogleEarthRecordUrl(a),/@-2.5,36.7,/);
 const url=new URL(buildGoogleMapsFilteredUrl([a,b,c],1));
 assert.equal(url.searchParams.get("origin"),"-2.5,36.7");
 assert.equal(url.searchParams.get("destination"),"-2.6,36.8");
 assert.equal(url.searchParams.get("waypoints"),null);
 assert.equal(GOOGLE_MAPS_WAYPOINT_LIMIT,9);
 assert.equal(buildGoogleMapsFilteredUrl([],9),null);
});
test("KML export marks provenance and is XML-well-formed for escaped field content",()=>{
 const kml=buildGisKml([{recordOrigin:"PRODUCTION",locationName:"A & B <site>",project:"Project & work",activity:"Survey",recordedAt:"2026-12-03",latitude:-2.5,longitude:36.7}]);
 assert.match(kml,/^<\\?xml version="1.0" encoding="UTF-8"\\?>/);
 assert.match(kml,/<kml xmlns="http:\/\/www.opengis.net\/kml\/2.2">[\\s\\S]*<\\/kml>$/);
 assert.match(kml,/A &amp; B &lt;site&gt;/);
 assert.match(kml,/Project &amp; work/);
 assert.equal((kml.match(/<Placemark>/g)||[]).length,1);
 assert.equal((kml.match(/<\\/Placemark>/g)||[]).length,1);
 assert.match(kml,/<ExtendedData><Data name="recordOrigin"><value>PRODUCTION<\\/value><\\/Data><\\/ExtendedData>/);
});
