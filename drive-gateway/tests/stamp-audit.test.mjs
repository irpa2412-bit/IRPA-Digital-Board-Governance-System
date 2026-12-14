import test from "node:test";
import assert from "node:assert/strict";
import {authorizeStampUser,buildAuditEntry,requireStampCapability} from "../src/stampAudit.mjs";

const selectedEd={uid:"stamp-audit-user",role:"Executive Director",roles:["Executive Director"],capabilities:["institutional-stamp"],emailVerified:true};

test("selected authority passes only when its registry capability is present",()=>{
 assert.equal(requireStampCapability(selectedEd),selectedEd);
 assert.throws(()=>requireStampCapability({uid:selectedEd.uid,role:"Board Secretary",roles:["Executive Director","Board Secretary"],capabilities:[]}),error=>error.code==="ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
});

test("audit entry records only the selected authority title",()=>{
 const entry=buildAuditEntry({user:selectedEd,documentId:"DOC-123",action:"STAMP",sha256Before:"a".repeat(64),sha256After:"b".repeat(64)});
 assert.deepEqual(Object.keys(entry),["userUid","authorityRole","documentId","action","timestampEAT","sha256Before","sha256After"]);
 assert.equal(entry.authorityRole,"Executive Director");
 assert.equal(entry.userUid,selectedEd.uid);
 assert.match(entry.timestampEAT,/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} EAT$/);
});

test("Gateway capability verification returns a user projection containing only the selected authority",async()=>{
 const user={uid:"dual-duty-account",role:"Board Member",roles:["Board Member","Employee","Executive Director","Board Secretary"],assignedRoles:["Board Secretary","Executive Director"],emailVerified:true};
 const events=[];
 const authorized=await authorizeStampUser(user,{
  verifyStampCapability:async caller=>{
   assert.equal(caller.uid,user.uid);
   return {authorityRole:"Executive Director",capabilities:["institutional-stamp"],emailVerified:true,disabled:false};
  },
  meta:{create:async(collection,id,event)=>events.push({collection,id,event})}
 });
 assert.equal(authorized.role,"Executive Director");
 assert.deepEqual(authorized.roles,["Executive Director"]);
 assert.deepEqual(authorized.assignedRoles,["Executive Director"]);
 assert.deepEqual(authorized.capabilities,["institutional-stamp"]);
 assert.equal(events.length,0);
});

test("a non-capable selected authority is denied and produces a structured audit event",async()=>{
 const user={uid:"dual-duty-account",role:"Board Secretary",roles:["Executive Director","Board Secretary"],emailVerified:true};
 const events=[];
 await assert.rejects(authorizeStampUser(user,{
  verifyStampCapability:async()=>{throw Object.assign(new Error("capability mismatch"),{status:403,code:"ACCESS_AUTHORITY_CAPABILITY_REQUIRED"});},
  meta:{create:async(collection,id,event)=>events.push({collection,id,event})}
 }),error=>error.status===403&&error.code==="ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
 assert.equal(events.length,1);
 assert.equal(events[0].event.action,"STAMP_AUTHORIZATION_DENIED");
 assert.equal(events[0].event.reasonCode,"ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
 assert.equal(events[0].event.userUid,user.uid);
});
