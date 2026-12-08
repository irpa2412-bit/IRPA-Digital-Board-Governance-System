import test from "node:test";
import assert from "node:assert/strict";
import { authorizeSharedDocumentCategory, createSharedDocumentPathway } from "../src/sharedDocumentPathway.mjs";
import { withLegacyDocumentFallback } from "../../src/firebase/sharedDocumentPathwayFallback.mjs";

const testEnv = Object.freeze({IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:"true",IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:"true",IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:""});
const identity=(actorType="PERSONAL_PROFILE",roles=[],department="")=>({uid:"u1",email:"u@example.invalid",actorType,roles,department,unit:""});
test("explicit all-users mode allows every activated identity only with an empty canary list", async () => {
  const { documentPathwayFlags } = await import("../src/documentPathwayFlags.mjs");
  const allUsers = documentPathwayFlags({IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:"true",IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:"true",IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:""});
  assert.equal(allUsers.mode,"all-users");
  assert.equal(allUsers.canaryCount,0);
  assert.equal(allUsers.allowsUid("profile-owner-a"),true);
  assert.equal(allUsers.allowsUid("profile-owner-b"),true);
  assert.equal(allUsers.allowsUid(""),false);
  assert.equal(allUsers.allowsUid("   "),false);
  const malformed = documentPathwayFlags({IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:"true",IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS:"true",IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:"uid-a"});
  assert.equal(malformed.mode,"misconfigured");
  assert.equal(malformed.allowsUid("uid-a"),false);
  const noMode = documentPathwayFlags({IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS:"true",IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS:""});
  assert.equal(noMode.mode,"misconfigured");
  assert.equal(noMode.allowsUid("any-user"),false);
});

test("role x category matrix: profile owners can upload ordinary categories only",()=>{
  const cases=[
    [identity(),{classification:"Internal",archiveCategory:"Administrative Documents",documentType:"Administrative"},true],
    [identity(),{classification:"Restricted",archiveCategory:"Administrative Documents",documentType:"Administrative"},false],
    [identity(),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},false],
    [identity("EMPLOYEE",["Finance"]),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},true],
    [identity("EMPLOYEE",["Procurement"]),{classification:"Internal",archiveCategory:"Procurement Documents",documentType:"Procurement"},true],
    [identity("EMPLOYEE",["Research"]),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},true],
    [identity("MEMBER",["Administrator"]),{classification:"Restricted",archiveCategory:"Administrator Documents",documentType:"Administrator"},true],
    [identity("ADMINISTRATOR"),{classification:"Restricted",archiveCategory:"Administrator Documents",documentType:"Administrator"},true],
    [identity("EMPLOYEE",["  fInAnCe  "]),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},true],
    [identity("EMPLOYEE",["  PROCUREMENT  "]),{classification:"Internal",archiveCategory:"Procurement Documents",documentType:"Procurement"},true],
    [identity("EMPLOYEE",["  rEsEaRcH  "]),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},true],
    [identity("EMPLOYEE",["  aDmInIsTrAtOr  "]),{classification:"Internal",archiveCategory:"Administrator Documents",documentType:"Administrator"},true],
    [identity("EMPLOYEE",[" finance officer "]),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},false],
    [identity("EMPLOYEE",["Procurement Officer"]),{classification:"Internal",archiveCategory:"Procurement Documents",documentType:"Procurement"},false],
    [identity("EMPLOYEE",["Researcher"]),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},false],
    [identity("EMPLOYEE",["Administrator Assistant"]),{classification:"Internal",archiveCategory:"Administrator Documents",documentType:"Administrator"},false],
    [identity("EMPLOYEE",[],"Finance"),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},false],
    [identity("EMPLOYEE",[],"Procurement"),{classification:"Internal",archiveCategory:"Procurement Documents",documentType:"Procurement"},false],
    [identity("EMPLOYEE",[],"Research"),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},false],
    [identity("EMPLOYEE",["Finance"]),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},false]
  ];
  for(const [who,input,expected] of cases) assert.equal(authorizeSharedDocumentCategory(who,input).allowed,expected,JSON.stringify({who,input}));
});

test("post-Drive verification failure retains object and marks record uploadFailed",async()=>{
  const calls={updates:[],deletes:0,driveWritten:false};
  const deps={
    authenticateFirebaseRequest:async()=>({user_id:"u1",email:"u@example.invalid"}),
    resolveActivatedIdentity:async()=>({uid:"u1",activated:true,adminRecord:null,memberRecord:null,employeeRecord:null,personalProfile:{fields:{active:{booleanValue:true}}}}),
    firestoreDocumentToPlain:raw=>raw?.fields?.active?.booleanValue?{active:true}:raw,
    getFirestoreAdminAccessToken:async()=>"admin",
    getFirestoreDocumentsByField:async()=>[],
    updateFirestoreDocument:async(_e,path,_t,fs)=>{calls.updates.push({path,fs});},
    getDriveAccessToken:async()=>"drive",
    findOrCreateFolder:async()=> "folder",
    fetch:async(url,options={})=>{
      if(url.includes("/upload/")){calls.driveWritten=true;return new Response(JSON.stringify({id:"drive-1"}),{status:200});}
      return new Response("mismatch",{status:200});
    },
    commitDocumentAndAudit:async()=>{throw new Error("should not reach audit");},
    getFirestoreDocument:async()=>null,
    json:(body,status)=>new Response(JSON.stringify(body),{status}),
    corsHeaders:()=>({})
  };
  const route=createSharedDocumentPathway(deps);
  const bytes=new TextEncoder().encode("%PDF-1.4\nfixture");
  const req=new Request("https://worker/api/shared-documents/upload",{method:"POST",headers:{Authorization:"Bearer test"},body:JSON.stringify({base64:btoa(String.fromCharCode(...bytes)),contentType:"application/pdf",fileName:"fixture.pdf",archiveCategory:"Administrative Documents",documentType:"Administrative",classification:"Internal"})});
  const response=await route(req,testEnv,new URL(req.url).pathname);
  const body=await response.json();
  assert.equal(response.status,502);
  assert.equal(calls.driveWritten,true);
  assert.equal(calls.deletes,0);
  assert.equal(body.code,"DRIVE_HASH_MISMATCH");
  assert.equal(body.driveObjectRetained,true);
  assert.ok(calls.updates.some(x=>x.fs.status?.stringValue==="uploadFailed"));
});

test("feature flag on selects v2; flag off invokes the legacy route and never returns null",async()=>{
  const route=createSharedDocumentPathway({json:(body,status)=>new Response(JSON.stringify(body),{status}),corsHeaders:()=>({})});
  const request=new Request("https://worker/api/shared-documents/upload",{method:"GET"});
  const enabled=await route(request,testEnv,"/api/shared-documents/upload");
  assert.ok(enabled instanceof Response); assert.equal(enabled.status,405);
  const disabled=await route(request,{},"/api/shared-documents/upload");
  assert.ok(disabled instanceof Response); assert.equal(disabled.status,404);
  assert.equal((await disabled.json()).code,"SHARED_DOCUMENT_PATHWAY_DISABLED");
  let legacyCalls=0;
  const fallback=await withLegacyDocumentFallback(async()=>{
    const response=await route(request,{},"/api/shared-documents/upload");
    if(!response.ok){const error=new Error("v2 route unavailable");error.status=response.status;throw error;}
    return response;
  },async()=>{legacyCalls++;return {ok:true,pathway:"legacy"};});
  assert.deepEqual(fallback,{ok:true,pathway:"legacy"});
  assert.equal(legacyCalls,1);
  assert.notEqual(fallback,null);
  await assert.rejects(
    ()=>withLegacyDocumentFallback(async()=>{const error=new Error("disabled");error.status=404;throw error;},async()=>null),
    /legacy document pathway returned no result/i
  );
});

test("all-users eligibility does not grant restricted-category authorization", async () => {
  const { documentPathwayFlags } = await import("../src/documentPathwayFlags.mjs");
  const flags = documentPathwayFlags({
    IRPA_DOCUMENT_PATHWAY_V2_DOCUMENTS: "true",
    IRPA_DOCUMENT_PATHWAY_V2_ALL_USERS: "true",
    IRPA_DOCUMENT_PATHWAY_V2_CANARY_UIDS: ""
  });
  const profileOwner = identity("PERSONAL_PROFILE", []);
  assert.equal(flags.mode, "all-users");
  assert.equal(flags.allowsUid(profileOwner.uid), true);

  const restrictedCategories = [
    { input: { classification: "Restricted", archiveCategory: "Administrative Documents", documentType: "Administrative" }, code: "CATEGORY_RESTRICTED" },
    { input: { classification: "Internal", archiveCategory: "Administrator Documents", documentType: "Administrator" }, code: "CATEGORY_ADMINISTRATOR" },
    { input: { classification: "Internal", archiveCategory: "Finance Documents", documentType: "Finance" }, code: "CATEGORY_FINANCE" },
    { input: { classification: "Internal", archiveCategory: "Procurement Documents", documentType: "Procurement" }, code: "CATEGORY_PROCUREMENT" },
    { input: { classification: "Confidential", archiveCategory: "Research Documents", documentType: "Research Archive" }, code: "CATEGORY_RESEARCH" }
  ];
  for (const item of restrictedCategories) {
    const result = authorizeSharedDocumentCategory(profileOwner, item.input);
    assert.equal(result.allowed, false, JSON.stringify(item.input));
    assert.equal(result.code, item.code, JSON.stringify(item.input));
  }
});
