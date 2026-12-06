import test from "node:test";
import assert from "node:assert/strict";
import { authorizeSharedDocumentCategory, createSharedDocumentPathway } from "../src/sharedDocumentPathway.mjs";

const identity=(actorType="PERSONAL_PROFILE",roles=[])=>({uid:"u1",email:"u@example.invalid",actorType,roles,department:"",unit:""});
test("role x category matrix: profile owners can upload ordinary categories only",()=>{
  const cases=[
    [identity(),{classification:"Internal",archiveCategory:"Administrative Documents",documentType:"Administrative"},true],
    [identity(),{classification:"Restricted",archiveCategory:"Administrative Documents",documentType:"Administrative"},false],
    [identity(),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},false],
    [identity("EMPLOYEE",["Finance"]),{classification:"Internal",archiveCategory:"Finance Documents",documentType:"Finance"},true],
    [identity("EMPLOYEE",["Procurement"]),{classification:"Internal",archiveCategory:"Procurement Documents",documentType:"Procurement"},true],
    [identity("EMPLOYEE",["Research"]),{classification:"Confidential",archiveCategory:"Research Documents",documentType:"Research Archive"},true],
    [identity("MEMBER",["Administrator"]),{classification:"Restricted",archiveCategory:"Administrator Documents",documentType:"Administrator"},true],
    [identity("ADMINISTRATOR"),{classification:"Restricted",archiveCategory:"Administrator Documents",documentType:"Administrator"},true]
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
  const response=await route(req,{},new URL(req.url).pathname);
  const body=await response.json();
  assert.equal(response.status,502);
  assert.equal(calls.driveWritten,true);
  assert.equal(calls.deletes,0);
  assert.equal(body.code,"DRIVE_HASH_MISMATCH");
  assert.equal(body.driveObjectRetained,true);
  assert.ok(calls.updates.some(x=>x.fs.status?.stringValue==="uploadFailed"));
});
