import test from "node:test";
import assert from "node:assert/strict";
import {createGatewaySigningAuthorityVerifier} from "../src/signingAuthorityVerification.mjs";

function firestoreDocument(path,fields){
 return{name:"projects/irpa-production/databases/(default)/documents/"+path,fields};
}
const plain=document=>document?.fields||null;

function makeVerifier({adminProfile=null,linkedEmployees=[],directMembers=[],directEmployees=[]}={}){
 const calls=[];
 const documentByPath=new Map([
  ["adminProfiles/admin-uid",adminProfile],
  ["members/admin-uid",null],
  ["employees/admin-uid",null]
 ]);
 const getFirestoreDocument=async(_env,path,token)=>{
  assert.equal(token,"privileged-firestore-token");
  return documentByPath.get(path)||null;
 };
 const getFirestoreDocumentsByField=async(_env,collection,field,value,token,limit)=>{
  assert.equal(token,"privileged-firestore-token");
  calls.push({collection,field,value,limit});
  if(field==="uid"&&collection==="members")return directMembers;
  if(field==="uid"&&collection==="employees")return directEmployees;
  if(collection==="employees"&&field==="administratorUid"&&value==="admin-uid")return linkedEmployees;
  return[];
 };
 const verify=createGatewaySigningAuthorityVerifier({
  getFirestoreAdminAccessToken:async()=> "privileged-firestore-token",
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain:plain,
  logger:{error(){}}
 });
 return{verify,calls};
}

test("active Administrator profile resolves the ED appointment through its explicit Employee Register link",async()=>{
 const admin=firestoreDocument("adminProfiles/admin-uid",{active:true});
 const employee=firestoreDocument("employees/employee-17",{
  uid:"employee-17",administratorUid:"admin-uid",status:"Active",
  role:"Executive Director",department:"Executive Office",unit:"Executive Director's Office",
  authorityStatus:"Current"
 });
 const h=makeVerifier({adminProfile:admin,linkedEmployees:[employee]});
 const result=await h.verify({}, {uid:"admin-uid",email:"ed@example.test",token:"firebase-token"},"Executive Director");
 assert.equal(result.verified,true);
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.authoritySourceCollection,"employees");
 assert.equal(result.authoritySourceRecordId,"employee-17");
 assert.equal(result.verificationMethod,"Active Administrator-to-Employee Register Link");
 assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field==="administratorUid"&&call.value==="admin-uid"));
});

test("an Administrator profile alone cannot grant Executive Director authority",async()=>{
 const h=makeVerifier({adminProfile:firestoreDocument("adminProfiles/admin-uid",{active:true})});
 await assert.rejects(
  ()=>h.verify({}, {uid:"admin-uid",email:"ed@example.test",token:"firebase-token"},"Executive Director"),
  error=>error.status===403&&/role does not match|no register record/i.test(error.message)
 );
});

test("linked employee must itself carry the requested ED role and be active",async()=>{
 const admin=firestoreDocument("adminProfiles/admin-uid",{active:true});
 const wrongRole=firestoreDocument("employees/employee-17",{administratorUid:"admin-uid",status:"Active",role:"Board Secretary"});
 const inactive=firestoreDocument("employees/employee-18",{administratorUid:"admin-uid",status:"Suspended",role:"Executive Director"});
 for(const employee of [wrongRole,inactive]){
  const h=makeVerifier({adminProfile:admin,linkedEmployees:[employee]});
  await assert.rejects(
   ()=>h.verify({}, {uid:"admin-uid",email:"ed@example.test",token:"firebase-token"},"Executive Director"),
   error=>error.status===403
  );
 }
});

test("inactive Administrator profile cannot be used as an Employee Register lookup bridge",async()=>{
 const admin=firestoreDocument("adminProfiles/admin-uid",{active:false});
 const employee=firestoreDocument("employees/employee-17",{administratorUid:"admin-uid",status:"Active",role:"Executive Director"});
 const h=makeVerifier({adminProfile:admin,linkedEmployees:[employee]});
 await assert.rejects(
  ()=>h.verify({}, {uid:"admin-uid",email:"ed@example.test",token:"firebase-token"},"Executive Director"),
  error=>error.status===403
 );
 assert.equal(h.calls.some(call=>call.field==="administratorUid"),false);
});

test("ordinary UID-bound ED Employee Register verification remains unchanged",async()=>{
 const direct=firestoreDocument("employees/admin-uid",{uid:"admin-uid",status:"Active",role:"Executive Director"});
 const h=makeVerifier({directEmployees:[direct]});
 const result=await h.verify({}, {uid:"admin-uid",email:"ed@example.test",token:"firebase-token"},"Executive Director");
 assert.equal(result.verified,true);
 assert.equal(result.verificationMethod,"Authenticated Gateway Member/Employee Register Match");
});
