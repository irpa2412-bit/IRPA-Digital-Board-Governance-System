import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
const page=readFileSync(new URL("../src/pages/GISMappingPortal.jsx",import.meta.url),"utf8");
const rules=readFileSync(new URL("../firestore.rules",import.meta.url),"utf8");
const employees=readFileSync(new URL("../src/pages/Employees.jsx",import.meta.url),"utf8");
test("GIS Mapping is a separately registered workspace portal and GIS unit route",()=>{
 assert.match(app,/GIS:\["GIS Mapping"\]/);
 assert.match(app,/"GIS Unit":\["GIS Mapping"\]/);
 assert.match(app,/active==="GIS Mapping"&&modules\.includes\("GIS Mapping"\)&&<GISMappingPortal/);
 assert.match(app,/GIS_MAPPING_ROLES=/);
});
test("GIS mapping captures validated GPS coordinates and persists attributable field entries",()=>{
 for(const field of ["latitude","longitude","accuracyMeters","recordedAt","project","activity","locationName","createdByUid","createdByEmail","recordOrigin"])assert.ok(page.includes(field),field);
 assert.ok(page.includes("navigator.geolocation.getCurrentPosition"));
 assert.ok(page.includes("function isTrialDataMode()"));
 assert.ok(page.includes("irpaActualDataAccessVerified"));
 assert.ok(page.includes('collection(db,"gisFieldEntries")'));
 assert.ok(page.includes("latitude< -90||latitude>90"));
 assert.ok(page.includes("longitude< -180||longitude>180"));
});
test("Google Maps views and route links are derived only from saved GPS coordinates",()=>{
 assert.ok(page.includes("https://www.google.com/maps?q="));
 assert.ok(page.includes("https://www.google.com/maps/dir/?api=1"));
 assert.ok(page.includes("Open location in Google Maps"));
});
test("GIS Firestore rules fail closed, validate coordinate bounds and prevent record deletion",()=>{
 assert.ok(rules.includes("match /gisFieldEntries/{entryId}{"));
 assert.match(rules,/gisUnitMember\(\)/);
 assert.match(rules,/latitude.*>=-90/);
 assert.match(rules,/longitude.*<=180/);
 assert.match(rules,/allow delete:if false/);
});
test("Employee registry includes a GIS Unit and dedicated GIS job titles",()=>{
 assert.ok(employees.includes('"GIS Officer"'));
 assert.ok(employees.includes('"GIS & Remote Sensing Unit"'));
 assert.ok(employees.includes('"GIS & Remote Sensing Unit"'));
});
