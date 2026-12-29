import test from "node:test";
import assert from "node:assert/strict";
import { resolveActivatedIdentity, isFirestoreCapacityFailure } from "../src/identityResolver.mjs";
import { resolveIdentity, canUpload } from "../src/documentPolicy.mjs";

function firestore(fields) {
  return { fields: Object.fromEntries(Object.entries(fields).map(([key,value]) => [key, typeof value === "boolean" ? {booleanValue:value} : {stringValue:String(value)}])) };
}

function dependencies({admin=null,member=null,employee=null,personal=null}={}) {
  const reads=[];
  return {
    reads,
    async getFirestoreAdminAccessToken(){return "admin-token";},
    async getFirestoreDocument(_env,path,token){
      assert.equal(token,"admin-token");
      reads.push(path);
      if(path==="adminProfiles/u1")return admin;
      if(path==="members/u1")return member;
      if(path==="employees/u1")return employee;
      if(path==="signatureProfiles/u1")return personal;
      return null;
    },
    async getInstitutionalProfileForUser(){return {memberRecord:member,employeeRecord:employee};},
    async getFirestoreDocumentsByEmail(){return [];},
  };
}

test("shared resolver accepts only active personal signature profile and ignores its client-style role arrays",async()=>{
  const deps=dependencies({personal:{fields:{status:{stringValue:"Active"},roles:{arrayValue:{values:[{stringValue:"Administrator"}]}}}}});
  assert.throws(()=>resolveIdentity({uid:"u1"}),/An active IRPA member, employee, personal signature, or administrator profile is required/);
  const resolved=await resolveActivatedIdentity({env:{},claims:{user_id:"u1"},...deps});
  assert.equal(resolved.activated,true);
  assert.equal(resolved.personalActive,true);
  const identity=resolveIdentity({uid:"u1",signatureProfile:{status:"Active",roles:["Administrator"],assignedRoles:["Finance Officer"]}});
  assert.equal(identity.actorType,"PERSONAL_PROFILE");
  assert.deepEqual(identity.roles,[]);
  assert.equal(canUpload(identity,{documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal",contentType:"application/pdf"}).allowed,true);
  for(const item of [
    {documentType:"Other",archiveCategory:"Administrative Documents",classification:"Restricted"},
    {documentType:"Administrator",archiveCategory:"Administrator Documents",classification:"Internal"},
    {documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal"},
    {documentType:"Procurement",archiveCategory:"Procurement Documents",classification:"Internal"},
    {documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Confidential"}
  ]) assert.equal(canUpload(identity,item).allowed,false);
});

test("document upload roles are trimmed, lowercased and matched exactly without department or substring grants",()=>{
  const employee=(role="",department="")=>resolveIdentity({uid:"u1",employee:{status:"Active",role,department}});
  const allowed=(identity,input)=>canUpload(identity,input).allowed;
  const finance={documentType:"Finance",archiveCategory:"Finance Documents",classification:"Internal"};
  const procurement={documentType:"Procurement",archiveCategory:"Procurement Documents",classification:"Internal"};
  const research={documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Confidential"};
  const administrator={documentType:"Administrator",archiveCategory:"Administrator Documents",classification:"Internal"};
  assert.equal(allowed(employee("  fInAnCe  "),finance),true);
  assert.equal(allowed(employee(" Finance Officer "),finance),false);
  assert.equal(allowed(employee(""),finance),false);
  assert.equal(allowed(employee("Finance", "Finance"),procurement),false);
  assert.equal(allowed(employee("  PROCUREMENT  "),procurement),true);
  assert.equal(allowed(employee("Procurement Officer"),procurement),false);
  assert.equal(allowed(employee("", "Procurement"),procurement),false);
  assert.equal(allowed(employee("  rEsEaRcH  "),research),true);
  assert.equal(allowed(employee("Researcher"),research),false);
  assert.equal(allowed(employee("", "Research"),research),false);
  assert.equal(allowed(employee("  aDmInIsTrAtOr  "),administrator),true);
  assert.equal(allowed(employee("Administrator Assistant"),administrator),false);
  assert.equal(allowed(employee("ADMINISTRATOR_DOCUMENT_UPLOAD"),administrator),true);
  assert.equal(allowed(resolveIdentity({uid:"u1",admin:{active:true}}),finance),true);
});

test("shared resolver rejects inactive and unknown personal identities",async()=>{
  for(const personal of [null,firestore({status:"Inactive"})]){
    const deps=dependencies({personal});
    const resolved=await resolveActivatedIdentity({env:{},claims:{user_id:"u1"},...deps});
    assert.equal(resolved.activated,false);
  }
});

test("shared resolver preserves legacy case-insensitive admin, member and employee activation paths",async()=>{
  const cases=[
    {admin:firestore({active:true})},
    {member:firestore({status:"Activated"})},
    {member:firestore({registrationStatus:"active"})},
    {member:firestore({status:"activated"})},
    {employee:firestore({status:"Active"})},
    {employee:firestore({employmentStatus:"activated"})},
    {employee:firestore({registrationStatus:"active"})}
  ];
  for(const value of cases){
    const deps=dependencies(value);
    const resolved=await resolveActivatedIdentity({env:{},claims:{user_id:"u1"},...deps});
    assert.equal(resolved.activated,true);
  }
});

test("identity profile cache reuses raw verified records but recomputes activation on every request",async()=>{
  const admin=firestore({active:true});
  const deps=dependencies({admin});
  const originalGet=deps.getFirestoreDocument;
  let firestoreReads=0;
  deps.getFirestoreDocument=async(...args)=>{firestoreReads+=1;return originalGet(...args);};
  const context={FIREBASE_PROJECT_ID:"identity-cache-regression"};
  const claims={user_id:"u1",email:"cache-user@example.invalid"};
  const first=await resolveActivatedIdentity({env:context,claims,...deps});
  assert.equal(first.activated,true);
  assert.equal(firestoreReads,2);
  admin.fields.active.booleanValue=false;
  const second=await resolveActivatedIdentity({env:context,claims,...deps});
  assert.equal(firestoreReads,2,"cached profile records avoid repeated Firestore reads");
  assert.equal(second.activated,false,"activation is recalculated from the cached profile, not cached as a decision");
});

test("Firestore quota and RESOURCE_EXHAUSTED causes are classified as temporary capacity failures",()=>{
  assert.equal(isFirestoreCapacityFailure(
    Object.assign(new Error("Firestore returned RESOURCE_EXHAUSTED: Quota exceeded."),{status:429})
  ),true);
  assert.equal(isFirestoreCapacityFailure(
    Object.assign(new Error("profile document is missing"),{status:404})
  ),false);
});

test("missing identity profiles are not cached as successful profile data",async()=>{
  const deps=dependencies();
  const context={FIREBASE_PROJECT_ID:"identity-cache-negative-regression"};
  const claims={user_id:"cache-user-missing",email:"missing@example.invalid"};
  await resolveActivatedIdentity({env:context,claims,...deps});
  const firstReads=deps.reads.length;
  await resolveActivatedIdentity({env:context,claims,...deps});
  assert.equal(deps.reads.length,firstReads*2);
});

test("identity profile lookup retries transient Firestore capacity and then resolves the same verified identity",async()=>{
  const deps=dependencies({admin:firestore({active:true})});
  const original=deps.getFirestoreDocument;
  let attempts=0;
  const delays=[];
  deps.getFirestoreDocument=async(...args)=>{
    if(args[1]==="adminProfiles/u1" && attempts++===0){
      throw Object.assign(new Error("RESOURCE_EXHAUSTED"),{code:8});
    }
    return original(...args);
  };
  const resolved=await resolveActivatedIdentity({
    env:{FIREBASE_PROJECT_ID:"identity-capacity-retry-success"},
    claims:{user_id:"u1"},
    ...deps,
    sleep:async delay=>delays.push(delay),
    random:()=>0.5
  });
  assert.equal(resolved.activated,true);
  assert.equal(attempts,2);
  assert.deepEqual(delays,[100]);
});

test("identity profile lookup stops after bounded capacity retries and does not cache failure",async()=>{
  const deps=dependencies();
  let attempts=0;
  const delays=[];
  deps.getFirestoreDocument=async(_env,path)=>{
    if(path==="adminProfiles/u1"){
      attempts+=1;
      throw Object.assign(new Error("Firestore RESOURCE_EXHAUSTED"),{status:429});
    }
    return null;
  };
  const input={
    env:{FIREBASE_PROJECT_ID:"identity-capacity-retry-exhausted"},
    claims:{user_id:"u1"},
    ...deps,
    sleep:async delay=>delays.push(delay),
    random:()=>0.5
  };
  await assert.rejects(resolveActivatedIdentity(input),/RESOURCE_EXHAUSTED/);
  assert.equal(attempts,3);
  assert.deepEqual(delays,[100,200]);
  assert.ok(delays.reduce((sum,value)=>sum+value,0)<=400);
  await assert.rejects(resolveActivatedIdentity(input),/RESOURCE_EXHAUSTED/);
  assert.equal(attempts,6,"a failed capacity lookup is not cached as an identity result");
});

test("hard Firestore quota stops immediately and returns the real redacted reason",async()=>{
  const deps=dependencies();
  let attempts=0,sleeps=0;
  deps.getFirestoreDocument=async(_env,path)=>{
    if(path==="adminProfiles/u1"){
      attempts+=1;
      throw Object.assign(new Error("8 RESOURCE_EXHAUSTED: Quota exceeded. Bearer super-secret-token-value"),{code:8,status:429});
    }
    return null;
  };
  await assert.rejects(resolveActivatedIdentity({
    env:{FIREBASE_PROJECT_ID:"identity-hard-quota-no-retry"},
    claims:{user_id:"u1"},
    ...deps,
    sleep:async()=>{sleeps+=1;}
  }),error=>{
    assert.equal(attempts,1);
    assert.equal(sleeps,0);
    assert.equal(error.code,8);
    assert.equal(error.status,429);
    assert.match(error.message,/RESOURCE_EXHAUSTED: Quota exceeded/);
    assert.match(error.message,/Bearer \[REDACTED\]/);
    assert.doesNotMatch(error.message,/super-secret-token-value/);
    return true;
  });
});

test("transient RESOURCE_EXHAUSTED uses exponential backoff with bounded jitter",async()=>{
  const deps=dependencies({admin:firestore({active:true})});
  const original=deps.getFirestoreDocument;
  let attempts=0;
  const delays=[];
  deps.getFirestoreDocument=async(...args)=>{
    if(args[1]==="adminProfiles/u1"&&attempts++<2){
      throw Object.assign(new Error("RESOURCE_EXHAUSTED: temporarily at capacity"),{code:8});
    }
    return original(...args);
  };
  const resolved=await resolveActivatedIdentity({
    env:{FIREBASE_PROJECT_ID:"identity-jittered-capacity-retry"},
    claims:{user_id:"u1"},
    ...deps,
    sleep:async delay=>delays.push(delay),
    random:()=>1
  });
  assert.equal(resolved.activated,true);
  assert.equal(attempts,3);
  assert.deepEqual(delays,[150,250]);
  assert.equal(delays.reduce((sum,value)=>sum+value,0),400);
});

test("identity profile lookup does not retry non-capacity errors or activate an inactive profile",async()=>{
  const failed=dependencies();
  let attempts=0;
  failed.getFirestoreDocument=async()=>{attempts+=1;throw Object.assign(new Error("permission denied"),{status:403});};
  await assert.rejects(resolveActivatedIdentity({
    env:{FIREBASE_PROJECT_ID:"identity-noncapacity-no-retry"},
    claims:{user_id:"u-no-retry"},
    ...failed,
    sleep:async()=>{throw new Error("must not sleep");}
  }),/permission denied/);
  assert.equal(attempts,1);

  const inactive=dependencies();
  const original=inactive.getFirestoreDocument;
  let capacityOnce=true;
  inactive.getFirestoreDocument=async(...args)=>{
    if(args[1]==="adminProfiles/u1"&&capacityOnce){
      capacityOnce=false;
      throw Object.assign(new Error("RESOURCE_EXHAUSTED"),{status:429});
    }
    return original(...args);
  };
  const resolved=await resolveActivatedIdentity({
    env:{FIREBASE_PROJECT_ID:"identity-inactive-after-retry"},
    claims:{user_id:"u1"},
    ...inactive,
    sleep:async()=>{}
  });
  assert.equal(resolved.activated,false,"retry does not create or grant an identity");
});
