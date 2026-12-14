import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {authorityHasCapability} from "../drive-gateway/src/authorityRegistry.mjs";
const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
const employees=readFileSync(new URL("../src/pages/Employees.jsx",import.meta.url),"utf8");
const rules=readFileSync(new URL("../firestore.rules",import.meta.url),"utf8");
test("GIS workspace is separately navigable and only rendered for GIS-authorized modules",()=>{
 assert.ok(app.includes('FIELD:["GIS Mapping"]'));
 assert.ok(app.includes('if(authorityHasCapability(selected,"gis-mapping")'),"GIS access is resolved from the selected authority capability");
 assert.ok(app.includes('m.push("GIS Mapping")'));
 assert.ok(app.includes('modules=sessionAdministrator ?'),"verified administrator sessions receive the complete portal module set");
 assert.ok(app.includes('ALL_MODULES.filter(module=>!MEETING_PORTAL_MODULES.includes(module))'));
 assert.ok(app.includes('active==="GIS Mapping"&&modules.includes("GIS Mapping")&&<GISMappingPortal'));
 assert.ok(app.includes('import GISMappingPortal from "./pages/GISMappingPortal"'));
});
test("GIS employee roles and specialist sub-units are registered under Programmes",()=>{
 for(const role of ["GIS Officer","GIS Specialist","GIS Technician"])assert.ok(employees.includes('"'+role+'"'));
 for(const unit of ["GIS & Remote Sensing Unit","GPS Field Data Unit","Spatial Data Management Unit"])assert.ok(employees.includes('"'+unit+'"'));
 assert.ok(app.includes('"GIS Unit":["GIS Mapping"]'));
 assert.ok(!app.includes('"Programmes":["GIS Mapping"]'));
});
test("Firestore rules authorize GIS roles and designated sub-units but fail closed for unrelated users",()=>{
 assert.ok(rules.includes("function gisUnitMember()"));
 assert.ok(rules.includes('match /gisFieldEntries/{entryId}'));
 assert.ok(rules.includes('allow read:if gisUnitMember()'));
 assert.ok(rules.includes('allow create:if signedIn()&&gisUnitMember()&&actualCreateAllowed()'));
 assert.ok(rules.includes('allow update:if false;'));
 assert.ok(rules.includes('allow delete:if false;'));
});
