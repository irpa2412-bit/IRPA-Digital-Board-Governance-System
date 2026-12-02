const assert = require("node:assert/strict");
const {before,after,beforeEach,test}=require("node:test");
const {initializeTestEnvironment,assertFails,assertSucceeds}=require("@firebase/rules-unit-testing");
const fs=require("node:fs");
let env;
const projectId=process.env.GCLOUD_PROJECT||"irpa-digital-board-governance";
before(async()=>{env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync("firestore.rules","utf8")}})});
after(async()=>{await env.cleanup()});
beforeEach(async()=>{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async context=>{
  const db=context.firestore();
  await db.doc("members/gis-officer").set({uid:"gis-officer",status:"Active",role:"GIS Officer"});
  await db.doc("members/field-assistant").set({uid:"field-assistant",status:"Active",role:"Field Assistant"});
  await db.doc("members/gis-unit-user").set({uid:"gis-unit-user",status:"Active",role:"Employee",department:"Programmes",unit:"GIS & Remote Sensing Unit"});
  await db.doc("members/unrelated-user").set({uid:"unrelated-user",status:"Active",role:"Outreach Officer"});
  await db.doc("members/programmes-user").set({uid:"programmes-user",status:"Active",role:"Programme/Technical Officer",department:"Programmes",unit:"Programme Management Unit"});
  await db.doc("adminProfiles/admin-user").set({active:true,email:"admin@example.test"});
  await db.doc("systemSettings/actualDataAccess").set({enabled:true,status:"OPEN",finalTestsAttested:true});
 });
});
function entry(uid,overrides={}){
 const now=new Date("2026-12-02T04:00:00.000Z");
 return {project:"Rangeland Baseline",activity:"Water point survey",locationName:"Test borehole",latitude:-2.5,longitude:36.7,accuracyMeters:5,recordedAt:now.toISOString(),fieldTeam:"North field team",notes:"Test GPS record",createdByUid:uid,createdByEmail:uid+"@example.test",createdByName:"Test Recorder",createdByRole:"GIS Officer",recordOrigin:"PRODUCTION",trialData:false,isTrial:false,status:"RECORDED",createdAt:now,updatedAt:now,...overrides};
}
const dbFor=uid=>env.authenticatedContext(uid).firestore();
test("GIS role, field contributor and GIS Unit profile can read and create GPS entries",async()=>{
 await assertSucceeds(dbFor("gis-officer").doc("gisFieldEntries/gis-read").set(entry("gis-officer")));
 await assertSucceeds(dbFor("field-assistant").doc("gisFieldEntries/field-read").set(entry("field-assistant",{createdByRole:"Field Assistant"})));
 await assertSucceeds(dbFor("gis-unit-user").doc("gisFieldEntries/unit-read").set(entry("gis-unit-user")));
 await assertSucceeds(dbFor("gis-officer").doc("gisFieldEntries/gis-read").get());
});
test("unrelated active institutional users cannot read or create GIS field entries",async()=>{
 await env.withSecurityRulesDisabled(async context=>{await context.firestore().doc("gisFieldEntries/private").set(entry("gis-officer"))});
 await assertFails(dbFor("unrelated-user").doc("gisFieldEntries/private").get());
 await assertFails(dbFor("unrelated-user").doc("gisFieldEntries/forbidden").set(entry("unrelated-user",{createdByRole:"Outreach Officer"})));
 await assertFails(dbFor("programmes-user").doc("gisFieldEntries/non-gis-programmes").get());
 await assertFails(dbFor("programmes-user").doc("gisFieldEntries/non-gis-programmes-write").set(entry("programmes-user",{createdByRole:"Programme/Technical Officer"})));
});
test("GPS latitude, longitude, accuracy and provenance are validated",async()=>{
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/bad-latitude").set(entry("gis-officer",{latitude:91})));
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/bad-longitude").set(entry("gis-officer",{longitude:-181})));
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/bad-accuracy").set(entry("gis-officer",{accuracyMeters:-1})));
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/forged-actor").set(entry("field-assistant")));
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/extra-field").set(entry("gis-officer",{admin:true})));
});
test("production GPS writes respect actual-data gate while TRIAL entries remain isolated and tagged",async()=>{
 await env.withSecurityRulesDisabled(async context=>{await context.firestore().doc("systemSettings/actualDataAccess").set({enabled:false,status:"CLOSED",finalTestsAttested:false})});
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/production-closed").set(entry("gis-officer")));
 await assertSucceeds(dbFor("gis-officer").doc("gisFieldEntries/trial-entry").set(entry("gis-officer",{recordOrigin:"TRIAL",trialData:true,isTrial:true})));
});
test("GPS field entries are immutable and cannot be deleted, including by administrators",async()=>{
 await env.withSecurityRulesDisabled(async context=>{await context.firestore().doc("gisFieldEntries/immutable").set(entry("gis-officer"))});
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/immutable").update({notes:"changed"}));
 await assertFails(dbFor("admin-user").doc("gisFieldEntries/immutable").update({notes:"administrator edit must also be denied"}));
 await assertFails(dbFor("gis-officer").doc("gisFieldEntries/immutable").delete());
 await assertFails(dbFor("admin-user").doc("gisFieldEntries/immutable").delete());
 await assertSucceeds(dbFor("admin-user").doc("gisFieldEntries/immutable").get());
 await assertSucceeds(dbFor("admin-user").doc("gisFieldEntries/admin-created").set(entry("admin-user",{createdByRole:"Administrator"})));
});

test("workspace search projections are never directly readable or writable by browser clients",async()=>{
 await env.withSecurityRulesDisabled(async context=>{
  await context.firestore().doc("workspaceSearchIndex/gis-officer/authorities/IRPA-AUTH-GIS-OFFICER/entries/private").set({
   principalUid:"gis-officer",authorityId:"IRPA-AUTH-GIS-OFFICER",approvedForSearch:true,
   resultType:"document",title:"Private indexed title",approvedSnippet:"Private indexed snippet",
   route:"/documents/private",searchTokens:["private"]
  });
 });
 const ref=dbFor("gis-officer").doc("workspaceSearchIndex/gis-officer/authorities/IRPA-AUTH-GIS-OFFICER/entries/private");
 await assertFails(ref.get());
 await assertFails(ref.set({title:"client injection"}));
});
