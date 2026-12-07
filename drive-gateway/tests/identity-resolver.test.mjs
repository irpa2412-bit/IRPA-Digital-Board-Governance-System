import test from "node:test";
import assert from "node:assert/strict";
import { resolveActivatedIdentity } from "../src/identityResolver.mjs";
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
