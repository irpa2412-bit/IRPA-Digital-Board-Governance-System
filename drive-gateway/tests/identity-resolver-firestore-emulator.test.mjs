import test, { after } from "node:test";
import assert from "node:assert/strict";
import { resolveActivatedIdentity } from "../src/identityResolver.mjs";
import { resolveIdentity } from "../src/documentPolicy.mjs";

const host=process.env.FIRESTORE_EMULATOR_HOST;
const project=process.env.GCLOUD_PROJECT||"demo-irpa-docs-identity";
const base=host?`http://${host}/v1/projects/${project}/databases/(default)/documents`:"";
const prefix="pr1-identity-emulator-"+Date.now();
const paths=["adminProfiles","members","employees","signatureProfiles"].flatMap(collection=>["profile","admin","member","employee","inactive","unknown"].map(id=>collection+"/"+prefix+"-"+id));
async function request(path,method="GET",body){
  const response=await fetch(base+"/"+path,{method,headers:{"content-type":"application/json","authorization":"Bearer owner"},...(body?{body:JSON.stringify(body)}:{})});
  return response;
}
async function put(path,fields){
  const response=await request(path,"PATCH",{fields});
  if(!response.ok)throw new Error("Firestore emulator seed failed: "+response.status);
}
async function get(path){
  const response=await request(path);
  if(response.status===404)return null;
  if(!response.ok)throw new Error("Firestore emulator read failed: "+response.status);
  return response.json();
}
const active={status:{stringValue:"Active"}};
const activated={status:{stringValue:"Activated"}};

test("Firestore emulator: shared resolver resolves personal, admin, member and employee profiles; rejects inactive and unknown", {skip:!host}, async()=>{
  await put("signatureProfiles/"+prefix+"-profile",active);
  await put("adminProfiles/"+prefix+"-admin",{active:{booleanValue:true}});
  await put("members/"+prefix+"-member",activated);
  await put("employees/"+prefix+"-employee",active);
  await put("signatureProfiles/"+prefix+"-inactive",{status:{stringValue:"Inactive"}});
  const getFirestoreDocument=async(_env,path)=>get(path);
  const getInstitutionalProfileForUser=async(_env,claims)=>({
    memberRecord:await get("members/"+claims.user_id),
    employeeRecord:await get("employees/"+claims.user_id)
  });
  const getFirestoreDocumentsByEmail=async()=>[];
  const resolve=uid=>resolveActivatedIdentity({
    env:{},claims:{user_id:uid},
    getFirestoreAdminAccessToken:async()=>"emulator-only",
    getFirestoreDocument,getInstitutionalProfileForUser,getFirestoreDocumentsByEmail
  });
  assert.throws(()=>resolveIdentity({uid:prefix+"-profile"}),/An active IRPA member, employee, personal signature, or administrator profile is required/);
  assert.equal((await resolve(prefix+"-profile")).personalActive,true);
  assert.equal((await resolve(prefix+"-admin")).adminActive,true);
  assert.equal((await resolve(prefix+"-member")).memberActivated,true);
  assert.equal((await resolve(prefix+"-employee")).employeeActive,true);
  assert.equal((await resolve(prefix+"-inactive")).activated,false);
  assert.equal((await resolve(prefix+"-unknown")).activated,false);
});

test("email-only personal signature profiles are not resolved as the authenticated owner's profile", async()=>{
  let emailLookupCalls=0;
  const result=await resolveActivatedIdentity({
    env:{},claims:{user_id:"owner-uid",email:"shared@example.test"},
    getFirestoreAdminAccessToken:async()=>"test-token",
    getFirestoreDocument:async(_env,path)=>path==="signatureProfiles/owner-uid"?null:null,
    getInstitutionalProfileForUser:async()=>({memberRecord:null,employeeRecord:null}),
    getFirestoreDocumentsByEmail:async()=>{emailLookupCalls++;return[{fields:{status:{stringValue:"Active"}}}];}
  });
  assert.equal(result.personalProfile,null);
  assert.equal(result.personalActive,false);
  assert.equal(result.activated,false);
  assert.equal(emailLookupCalls,0);
});

after(async()=>{
  if(!host)return;
  await Promise.all(paths.map(async path=>{
    try{await request(path,"DELETE");}catch{}
  }));
});
