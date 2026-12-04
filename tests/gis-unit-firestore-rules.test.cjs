const assert=require("node:assert/strict");
const {before,after,beforeEach,test}=require("node:test");
const {initializeTestEnvironment,assertFails,assertSucceeds}=require("@firebase/rules-unit-testing");
const fs=require("node:fs");
let env;
const projectId=process.env.GCLOUD_PROJECT||"irpa-digital-board-governance";
before(async()=>{env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync("firestore.rules","utf8")}})});
after(async()=>{await env.cleanup()});
beforeEach(async()=>{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await db.doc("employees/analyst").set({uid:"analyst",status:"Active",role:"GIS Analyst"});
  await db.doc("employees/executive").set({uid:"executive",status:"Active",role:"Executive Director"});
  await db.doc("employees/director").set({uid:"director",status:"Active",role:"Director Environment"});
  await db.doc("employees/oversight").set({uid:"oversight",status:"Active",role:"Director Internal Oversight"});
  await db.doc("employees/unrelated").set({uid:"unrelated",status:"Active",role:"Outreach Officer"});
  await db.doc("adminProfiles/admin").set({active:true,role:"Administrator"});
  await db.doc("systemSettings/actualDataAccess").set({enabled:true,status:"OPEN",finalTestsAttested:true});
 });
});
const db=uid=>env.authenticatedContext(uid).firestore();
const layer=(uid,origin="PRODUCTION")=>({createdByUid:uid,name:"Longido rangeland zones",category:"rangeland zones",source:"IRPA field survey",date:"2026-12-04",author:"GIS Analyst",accuracy:5,coordinateSystem:"EPSG:4326",storageFileId:"drive-file-test",featureCount:1,geojson:{type:"FeatureCollection",features:[]},recordOrigin:origin});
test("GIS Analyst can create, read and update layer metadata",async()=>{
 const ref=db("analyst").doc("gisUnitLayers/analyst-layer");
 await assertSucceeds(ref.set(layer("analyst")));
 await assertSucceeds(ref.get());
 await assertSucceeds(ref.update({enabled:false}));
});
test("Executive Director, heads and Internal Oversight have read-only access",async()=>{
 await env.withSecurityRulesDisabled(async ctx=>ctx.firestore().doc("gisUnitLayers/actual").set(layer("analyst")));
 for(const uid of ["executive","director","oversight"]) {
  await assertSucceeds(db(uid).doc("gisUnitLayers/actual").get());
  await assertFails(db(uid).doc("gisUnitLayers/"+uid+"-write").set(layer(uid)));
  await assertFails(db(uid).doc("gisUnitLayers/actual").update({enabled:false}));
 }
});
test("Administrator manages layers but cannot directly delete ACTUAL records",async()=>{
 const ref=db("admin").doc("gisUnitLayers/admin-layer");
 await assertSucceeds(ref.set(layer("admin")));
 await assertSucceeds(ref.update({enabled:false}));
 await assertFails(ref.delete());
});
test("GIS Analyst may delete TRIAL layer metadata but not ACTUAL layers",async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
  await ctx.firestore().doc("gisUnitLayers/trial").set(layer("analyst","TRIAL"));
  await ctx.firestore().doc("gisUnitLayers/actual").set(layer("analyst","PRODUCTION"));
 });
 await assertSucceeds(db("analyst").doc("gisUnitLayers/trial").delete());
 await assertFails(db("analyst").doc("gisUnitLayers/actual").delete());
});
test("actual GIS Unit records are unreadable while the actual-data gate is closed",async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
  await ctx.firestore().doc("gisUnitLayers/actual-closed").set(layer("analyst","PRODUCTION"));
  await ctx.firestore().doc("gisUnitFeatures/actual-closed").set({createdByUid:"analyst",recordOrigin:"PRODUCTION",geometry:{type:"Point",coordinates:[36.7,-3.2]}});
  await ctx.firestore().doc("systemSettings/actualDataAccess").set({enabled:false,status:"CLOSED",finalTestsAttested:false});
 });
 await assertFails(db("analyst").doc("gisUnitLayers/actual-closed").get());
 await assertFails(db("analyst").doc("gisUnitFeatures/actual-closed").get());
});
test("unrelated users cannot read or create GIS Unit layers",async()=>{
 await env.withSecurityRulesDisabled(async ctx=>ctx.firestore().doc("gisUnitLayers/private").set(layer("analyst")));
 await assertFails(db("unrelated").doc("gisUnitLayers/private").get());
 await assertFails(db("unrelated").doc("gisUnitLayers/forbidden").set(layer("unrelated")));
});
test("GIS Unit field features follow editor, viewer and trial deletion controls",async()=>{
 const feature={createdByUid:"analyst",recordOrigin:"TRIAL",geometry:{type:"Point",coordinates:[36.7,-3.2]},properties:{captureType:"Point"}};
 const ref=db("analyst").doc("gisUnitFeatures/trial-point");
 await assertSucceeds(ref.set(feature));
 await assertSucceeds(db("executive").doc("gisUnitFeatures/trial-point").get());
 await assertFails(db("executive").doc("gisUnitFeatures/forbidden").set({...feature,createdByUid:"executive"}));
 await assertSucceeds(ref.delete());
});
