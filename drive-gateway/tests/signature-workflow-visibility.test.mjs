import assert from "node:assert/strict";
import test from "node:test";
import { filterSignatureEnvelopeForCaller } from "../src/signatureWorkflowVisibility.mjs";

const actor=()=>crypto.randomUUID();
const opaque=()=>crypto.randomUUID().replace(/-/g,"");
function fixture(){
 const owner=actor(),earlier=actor(),current=actor(),later=actor(),after=actor();
 return {
  id:opaque(),ownerUid:owner,senderUid:owner,participantUids:[owner,earlier,current,later,after],actionUids:[owner,earlier,current,later,after],
  recipients:[{uid:owner,status:"Signed"},{uid:earlier,role:"Level 2",status:"Signed"},{uid:current,role:"Level 3",status:"Pending"},{uid:later,role:"Level 4",status:"Pending"},{uid:after,role:"Level 5",status:"Pending"}],
  fields:[{fieldId:"owner-sign",signerUid:owner,type:"Signature",signatureApplied:true,x:1},{fieldId:"earlier-sign",signerUid:earlier,type:"Signature",signatureApplied:true,x:2},{fieldId:"current-sign",signerUid:current,type:"Signature",signatureData:"fixture-signature",value:"fixture-value",x:3},{fieldId:"later-sign",signerUid:later,type:"Signature",x:4},{fieldId:"after-sign",signerUid:after,type:"Signature",x:5}],
  workflowHistory:[{uid:owner,action:"Signed"},{uid:earlier,action:"Signed"}],signerHierarchy:[{uid:after}]
 };
}

test("legacy owner, sender and Administrator visibility remains unchanged when no office profile is present",()=>{
 const envelope=fixture();
 for(const args of [{authenticatedUid:envelope.ownerUid},{authenticatedUid:envelope.ownerUid,isAdmin:false},{authenticatedUid:actor(),isAdmin:true}]){
  const result=filterSignatureEnvelopeForCaller(envelope,args);
  assert.equal(result.allowed,true);assert.equal(result.scope,"full");assert.equal(result.view.fields.length,5);assert.equal(result.view.recipients.length,5);
 }
});

test("office profile owner and a bridged account resolving to the same profile receive the full office view",()=>{
 const envelope={...fixture(),ownerProfileId:opaque(),confidentialityLevel:"L2"};
 const holder=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actor(),activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1","L2"]});
 const bridgedAdministrator=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actor(),isAdmin:true,activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1","L2"]});
 assert.equal(holder.allowed,true);assert.equal(holder.scope,"office");
 assert.equal(bridgedAdministrator.allowed,true);assert.equal(bridgedAdministrator.scope,"office");
 assert.equal(holder.view.fields.length,5);assert.equal(bridgedAdministrator.view.recipients.length,5);
});

test("Administrator status and creator UID alone do not grant full access to another office profile",()=>{
 const envelope={...fixture(),ownerProfileId:opaque(),confidentialityLevel:"L2"};
 const result=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actor(),isAdmin:true,activeProfileId:opaque(),activeProfileActive:true,readableConfidentialityLevels:["L1","L2"]});
 assert.equal(result.allowed,false);
});

test("L2 and L3 remain profile-scoped and L3 requires explicit designation",()=>{
 const envelope={...fixture(),ownerProfileId:opaque(),confidentialityLevel:"L2"};
 const noL2=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actor(),activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1"]});
 assert.equal(noL2.allowed,false);
 const l2=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:actor(),activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1","L2"]});
 assert.equal(l2.allowed,true);
 const l3Envelope={...envelope,confidentialityLevel:"L3"};
 const noL3=filterSignatureEnvelopeForCaller(l3Envelope,{authenticatedUid:actor(),activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1","L2","L3"],designatedL3:false});
 assert.equal(noL3.allowed,false);
 const designatedL3=filterSignatureEnvelopeForCaller(l3Envelope,{authenticatedUid:actor(),activeProfileId:envelope.ownerProfileId,activeProfileActive:true,readableConfidentialityLevels:["L1","L2","L3"],designatedL3:true});
 assert.equal(designatedL3.allowed,true);
});

test("earlier signer sees own assignments but not later signers",()=>{
 const envelope=fixture(),result=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:envelope.recipients[1].uid});
 assert.equal(result.allowed,true);
 assert.deepEqual(result.view.fields.map(field=>field.fieldId).sort(),["earlier-sign","owner-sign"]);
 assert.deepEqual(result.view.recipients.map(item=>item.uid),envelope.recipients.slice(0,2).map(item=>item.uid));
});

test("current signer sees own fields and already-applied earlier signatures only",()=>{
 const envelope=fixture(),result=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:envelope.recipients[2].uid});
 assert.equal(result.allowed,true);
 assert.deepEqual(result.view.fields.map(field=>field.fieldId).sort(),["current-sign","earlier-sign","owner-sign"]);
 assert.deepEqual(result.view.recipients.map(item=>item.uid),envelope.recipients.slice(0,3).map(item=>item.uid));
 const serialised=JSON.stringify(result.view);
 assert.equal(serialised.includes("later-sign"),false);assert.equal(serialised.includes("after-sign"),false);
 assert.equal(serialised.includes("fixture-signature"),false);assert.equal(serialised.includes("fixture-value"),false);
});

test("later signer receives only their own assignment and prior applied fields",()=>{
 const envelope=fixture(),result=filterSignatureEnvelopeForCaller(envelope,{authenticatedUid:envelope.recipients[3].uid});
 assert.equal(result.allowed,true);
 const serialised=JSON.stringify(result.view);
 assert.equal(serialised.includes("later-sign"),true);assert.equal(serialised.includes("after-sign"),false);
});

test("a stranger receives no envelope data",()=>{
 const result=filterSignatureEnvelopeForCaller(fixture(),{authenticatedUid:actor()});
 assert.equal(result.allowed,false);assert.equal(result.view,undefined);
});
