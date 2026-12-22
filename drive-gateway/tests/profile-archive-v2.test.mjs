import test from "node:test";
import assert from "node:assert/strict";
import {createProfileArchiveRouter,buildProfileArchiveMigrationDryRun,classifyProfileArchiveMigrationItem,buildProfileFolderName} from "../src/profileArchiveRouter.mjs";

const PROFILE_ID="PROFILE_0000000000001";
const ROOT_ID="archive-root-fixture";
function harness(overrides={}){
  const mappings=new Map(),folders=new Map(),audits=[],readAudits=[],creates=[],restores=[],queries=[];
  let provisionLocks=new Map();
  const deps={
    authenticateFirebaseRequest:async()=>({user_id:"fixture-auth-principal",email:"fixture@example.invalid"}),
    readAccessAuthoritySession:async()=>({authorityRole:"Employee"}),
    resolveAccessProfile:async()=>({active:true,profileId:PROFILE_ID,recordId:"register-profile-fixture",sourceCollection:"employees",displayName:"Fixture Profile",readableConfidentialityLevels:["L1","L2"],designatedL3:false,identityReads:3}),
    withProfileFolderLock:async(_env,key,work)=>{
      const prior=provisionLocks.get(key)||Promise.resolve();
      let release;const gate=new Promise(resolve=>release=resolve);
      provisionLocks.set(key,prior.then(()=>gate));
      await prior;try{return await work()}finally{release();if(provisionLocks.get(key)===gate)provisionLocks.delete(key);}
    },
    getProfileFolderMapping:async(_env,id)=>mappings.get(id)||null,
    saveProfileFolderMapping:async(_env,id,value)=>mappings.set(id,{...value}),
    getDriveFolderMetadata:async(_env,id)=>{
      const value=folders.get(id);
      if(!value)throw Object.assign(new Error("missing"),{status:404,code:"NOT_FOUND"});
      return {...value};
    },
    restoreDriveFolder:async(_env,id)=>{restores.push(id);const value=folders.get(id);if(value)value.trashed=false;},
    findProfileFolderByOpaqueProperty:async(_env,rootId,profileId)=>{
      return [...folders.values()].find(folder=>folder.profileId===profileId&&folder.parents?.length===1&&folder.parents[0]===rootId&&!folder.trashed)||null;
    },
    createProfileDriveFolder:async(_env,body)=>{
      creates.push(body);
      const folder={id:"drive-profile-"+creates.length,parents:[...body.parents],mimeType:body.mimeType,trashed:false,profileId:body.appProperties.irpaProfileId};
      folders.set(folder.id,folder);return {...folder};
    },
    writeProfileArchiveAudit:async(_env,_principal,action,details)=>audits.push({action,details}),
    queryProfileDocumentMetadata:async(_env,query)=>{queries.push(query);return {items:[],readCount:0,nextCursor:null};},
    writeProfileDocumentReadAudit:async(_env,_principal,event)=>readAudits.push(event),
    listProfileArchiveMigrationMetadata:async()=>[],
    json:(body,status=200)=>new Response(JSON.stringify(body),{status}),
    corsHeaders:()=>({"content-type":"application/json"}),
    ...overrides
  };
  const env={PROFILE_ARCHIVE_V2_ENABLED:"true",PROFILE_ARCHIVE_ROOT_ID:ROOT_ID};
  const route=createProfileArchiveRouter(deps);
  const call=async(path,body={},method="POST")=>{const response=await route(new Request("https://gateway.test"+path,{method,headers:{"content-type":"application/json","x-irpa-access-session":"fixture-session-id-00000001"},body:method==="GET"?undefined:JSON.stringify(body)}),env);return {status:response.status,data:await response.json()};};
  return {call,env,deps,mappings,folders,audits,readAudits,creates,restores,queries};
}

test("profile archive flag is OFF by default and disabled route performs no provisioning",async()=>{
 const h=harness();h.env.PROFILE_ARCHIVE_V2_ENABLED="false";
 const result=await h.call("/api/profile-archive/folder");
 assert.equal(result.status,404);assert.equal(result.data.error,"PROFILE_ARCHIVE_V2_DISABLED");assert.equal(h.creates.length,0);
});

test("same opaque access profile ID always resolves to the same mapped Drive folder",async()=>{
 const h=harness();
 const first=await h.call("/api/profile-archive/folder");
 const second=await h.call("/api/profile-archive/folder");
 assert.equal(first.status,200);assert.equal(second.status,200);
 assert.equal(first.data.folder.driveFolderId,second.data.folder.driveFolderId);
 assert.equal(h.creates.length,1);assert.equal(h.mappings.get(PROFILE_ID).folderDepth,1);
});

test("concurrent uploads for one profile create only one flat folder",async()=>{
 const h=harness();
 const results=await Promise.all(Array.from({length:12},()=>h.call("/api/profile-archive/folder")));
 assert.ok(results.every(result=>result.status===200));
 assert.equal(h.creates.length,1);
 assert.equal(new Set(results.map(result=>result.data.folder.driveFolderId)).size,1);
});

test("missing and empty opaque-property lookups never create a nested duplicate",async()=>{
 const h=harness({findProfileFolderByOpaqueProperty:async()=>null});
 const result=await h.call("/api/profile-archive/folder");
 assert.equal(result.status,200);assert.equal(h.creates.length,1);
 assert.deepEqual(h.creates[0].parents,[ROOT_ID]);
 assert.equal(h.creates[0].appProperties.irpaProfileId,PROFILE_ID);
});

test("failed opaque-property lookup fails closed without creating a folder",async()=>{
 const h=harness({findProfileFolderByOpaqueProperty:async()=>{throw new Error("metadata lookup failed");}});
 const result=await h.call("/api/profile-archive/folder");
 assert.equal(result.status,500);assert.equal(h.creates.length,0);assert.equal(h.mappings.size,0);
});

test("repeated retries never place a profile folder below another profile folder",async()=>{
 const h=harness();
 for(let attempt=0;attempt<5;attempt++)await h.call("/api/profile-archive/folder");
 for(const folder of h.folders.values()){
  assert.deepEqual(folder.parents,[ROOT_ID]);
 }
 assert.ok([...h.folders.values()].every(folder=>folder.parents.length===1));
});

test("a trashed mapped folder is restored in place and audit logged",async()=>{
 const h=harness();
 h.folders.set("drive-trashed",{id:"drive-trashed",parents:[ROOT_ID],mimeType:"application/vnd.google-apps.folder",trashed:true});
 h.mappings.set(PROFILE_ID,{profileId:PROFILE_ID,driveFolderId:"drive-trashed",folderDepth:1});
 const result=await h.call("/api/profile-archive/folder");
 assert.equal(result.status,200);assert.equal(result.data.folder.driveFolderId,"drive-trashed");
 assert.deepEqual(h.restores,["drive-trashed"]);assert.equal(h.creates.length,0);
 assert.equal(h.audits[0].action,"PROFILE_FOLDER_RESTORED");
});

test("UID, email and personal display name are refused as profile folder keys",async()=>{
 const h=harness({resolveAccessProfile:async()=>({active:true,profileId:"fixture-auth-principal",identityReads:1})});
 const result=await h.call("/api/profile-archive/folder");
 assert.equal(result.status,409);assert.equal(result.data.code,"ACCESS_PROFILE_ID_NOT_OPAQUE");
 const email=harness({resolveAccessProfile:async()=>({active:true,profileId:"fixture@example.invalid",identityReads:1})});
 assert.equal((await email.call("/api/profile-archive/folder")).status,409);
 const name=harness({resolveAccessProfile:async()=>({active:true,profileId:"Fixture Profile",identityReads:1})});
 assert.equal((await name.call("/api/profile-archive/folder")).status,409);
});

test("profile search is Firestore metadata-only, owner-scoped and hides L3 titles from non-designated viewers",async()=>{
 const rows=[
  {id:"doc-l1",profileId:PROFILE_ID,driveFolderId:"drive-p",title:"Visible L1",referenceNumber:"REF-1",documentType:"INVOICE",status:"completed",confidentialityLevel:"L1",recordOrigin:"TRIAL"},
  {id:"doc-l2",profileId:PROFILE_ID,driveFolderId:"drive-p",title:"Visible L2",referenceNumber:"REF-2",documentType:"INVOICE",status:"signed",confidentialityLevel:"L2",recordOrigin:"ACTUAL"},
  {id:"secret-l3",profileId:PROFILE_ID,driveFolderId:"drive-p",title:"SECRET L3 TITLE",confidentialityLevel:"L3"},
  {id:"other-profile",profileId:"OTHER_PROFILE_000000001",driveFolderId:"other",title:"Foreign Title",confidentialityLevel:"L1"}
 ];
 const h=harness({
  getProfileFolderMapping:async()=>({profileId:PROFILE_ID,driveFolderId:"drive-p"}),
  queryProfileDocumentMetadata:async(_env,query)=>{harnessQuery=query;return {items:rows,readCount:4,nextCursor:"next"};}
 });
 let harnessQuery;
 const result=await h.call("/api/profile-archive/search",{title:"Visible",status:"completed",environment:"TRIAL"});
 assert.equal(result.status,200);
 assert.deepEqual(result.data.results.map(row=>row.id),["doc-l1","doc-l2"]);
 assert.equal(JSON.stringify(result.data).includes("SECRET L3 TITLE"),false);
 assert.equal(JSON.stringify(result.data).includes("Foreign Title"),false);
 assert.deepEqual(harnessQuery.allowedConfidentialityLevels,["L1","L2"]);
 assert.equal(h.readAudits.length,1);assert.equal(h.readAudits[0].documentId,"doc-l2");
 assert.equal(result.data.visibleResultsOnPage,2);
});

test("profile search requests exactly 20 plus one look-ahead row and reports bounded read cost",async()=>{
 const items=Array.from({length:21},(_,i)=>({id:"doc-"+i,profileId:PROFILE_ID,driveFolderId:"drive-p",title:"Document "+i,confidentialityLevel:"L1",recordOrigin:"TRIAL"}));
 const h=harness({
  getProfileFolderMapping:async()=>({profileId:PROFILE_ID,driveFolderId:"drive-p"}),
  queryProfileDocumentMetadata:async(_env,query)=>({items,readCount:21,nextCursor:"cursor-20"})
 });
 const result=await h.call("/api/profile-archive/search",{documentType:"INVOICE"});
 assert.equal(result.status,200);assert.equal(result.data.results.length,20);
 assert.equal(result.data.nextCursor,"cursor-20");
 assert.equal(result.data.readMetrics.identityReads,3);
 assert.equal(result.data.readMetrics.folderMappingReads,1);
 assert.equal(result.data.readMetrics.metadataReads,21);
 assert.equal(result.data.readMetrics.totalReads,25);
 assert.equal(h.queries.length,1);
});

test("L3 records are returned and read-logged only for a designated viewer",async()=>{
 const rows=[{id:"restricted",profileId:PROFILE_ID,driveFolderId:"drive-p",title:"Restricted",confidentialityLevel:"L3"}];
 const h=harness({
  resolveAccessProfile:async()=>({active:true,profileId:PROFILE_ID,readableConfidentialityLevels:["L1","L2","L3"],designatedL3:true,identityReads:3}),
  getProfileFolderMapping:async()=>({driveFolderId:"drive-p"}),
  queryProfileDocumentMetadata:async()=>({items:rows,readCount:1})
 });
 const result=await h.call("/api/profile-archive/search",{});
 assert.equal(result.data.results[0].id,"restricted");assert.equal(h.readAudits[0].confidentialityLevel,"L3");
});

test("migration dry-run classifies cautiously and never mutates records or Drive",async()=>{
 const h=harness({resolveAccessProfile:async()=>({active:true,profileId:PROFILE_ID,readableConfidentialityLevels:["L1","L2"],designatedL3:false,identityReads:3,canReviewArchiveMigration:true}),listProfileArchiveMigrationMetadata:async()=>[
  {id:"trial-1",name:"Trial PDF",type:"document",recordOrigin:"TRIAL"},
  {id:"actual-1",name:"Actual PDF",type:"document",recordOrigin:"ACTUAL"},
  {id:"signed-trial",name:"Signed Trial",type:"signed copy",recordOrigin:"TRIAL",signed:true},
  {id:"uncertain",name:"Uncertain",type:"document"},
  {id:"register-entry",name:"Register Entry",type:"register entry",recordOrigin:"TRIAL"}
 ]});
 const result=await h.call("/api/profile-archive/migration/dry-run",{});
 assert.equal(result.status,200);assert.equal(result.data.dryRun,true);assert.equal(result.data.mutationPerformed,false);
 assert.deepEqual(result.data.items.map(x=>x.safetyClass),["SAFE-TO-DELETE","PROTECTED","PROTECTED","REVIEW","REVIEW"]);
 assert.equal(result.data.items[4].action,"RETAIN_REGISTER_ENTRY_AND_ADD_DELETION_NOTE");
 assert.equal(h.creates.length,0);assert.equal(h.mappings.size,0);
});

test("a folder is not SAFE-TO-DELETE unless every child is proven TRIAL",()=>{
 const uncertain=classifyProfileArchiveMigrationItem({type:"folder",recordOrigin:"TRIAL"},[{type:"document",recordOrigin:"TRIAL"},{type:"document"}]);
 assert.equal(uncertain.safetyClass,"REVIEW");
 const safe=classifyProfileArchiveMigrationItem({type:"folder",recordOrigin:"TRIAL"},[{type:"document",recordOrigin:"TRIAL"}]);
 assert.equal(safe.safetyClass,"SAFE-TO-DELETE");
});

test("migration list records exact metadata fields and preserves register entries",()=>{
 const plan=buildProfileArchiveMigrationDryRun([{id:"trial-a",name:"A",type:"document",recordOrigin:"TRIAL",folderDepth:4,currentFolderPath:"root/a/b/c",profileId:PROFILE_ID,hasActualReference:false}],{profileFolderIdByProfile:{[PROFILE_ID]:"drive-p"}});
 assert.equal(plan[0].folderDepth,4);assert.equal(plan[0].currentFolderPath,"root/a/b/c");assert.equal(plan[0].targetProfileFolderId,"drive-p");
});

test("profile folder name is derived from opaque profile key, not personal identity fields",()=>{
 assert.equal(buildProfileFolderName(PROFILE_ID),"Profile-"+PROFILE_ID);
});
