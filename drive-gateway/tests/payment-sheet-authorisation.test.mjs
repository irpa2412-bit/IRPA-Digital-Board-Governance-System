import test from "node:test";
import assert from "node:assert/strict";
import {createPaymentSheetAuthoriserResolver,createPaymentSheetAuthoriserEmailResolver,createPaymentSheetAuthoriserUidResolver} from "../src/paymentSheetAuthorisation.mjs";

const NOW=new Date("2026-12-27T10:00:00.000Z");
const ED_POSITION_UID="IRPA-PCU-POS-ED-TEST";
const ED_POSITION={id:"jd-executive-director",positionId:"executive-director",title:"Executive Director",positionUid:ED_POSITION_UID,positionIdentityKey:"PCU_POSITION_UID",uidLifecycle:"PERMANENT",identityPurpose:"ORGANISATION_SYSTEM_OWNER",ownerIdentityDesignation:"EXECUTIVE_DIRECTOR"};
const verifiedUser=uid=>({uid,email:uid==="ed-1"?"ed@example.org":uid+"@example.org",emailVerified:true});
const employee=(uid,title,extra={})=>({
 uid,fullName:uid,status:"Active",
 currentAppointment:{title,effectiveFrom:"2025-01-01",effectiveTo:"2027-12-31",current:true,...(title==="Executive Director"?{positionUid:ED_POSITION_UID}:{})},...(title==="Executive Director"?{authUid:uid}:{}),
 ...extra
});
function makeResolver({employees=[],delegations=[],edVerified=true,clock=()=>NOW}={}){
 const queries=[];
 const resolve=createPaymentSheetAuthoriserResolver({
  getFirestoreAdminAccessToken:async()=>"token",
  getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value,token,limit)=>{
   queries.push({collection,field,value,token,limit});
   const rows=collection==="employees"?employees:collection==="approverDelegations"?delegations:collection==="pcuTenants/irpa/jobDescriptions"?[ED_POSITION]:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+(data.id||data.uid||data.employeeUid)}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,
  verifyExecutiveDirector:async user=>({verified:edVerified&&user?.uid==="ed-1",authorityRole:"Executive Director"}),
  now:clock
 });
 return {resolve,queries};
}
const delegated=(extra={})=>({
 id:"grant-1",employeeUid:"alternate-1",edUid:"ed-1",grantType:"APPROVER",
 status:"ACTIVE",portal:"FINANCE",docTypes:["*"],
 effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01",...extra
});

test("the current Executive Director resolves as the default AUTHORISER",async()=>{
 const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director")]});
 const result=await resolve(verifiedUser("ed-1"));
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.capacity,"OFFICE_HOLDER");
 assert.equal(result.edUid,"ed-1");
 assert.equal(result.delegationId,null);
});

test("legacy delegation records without grantType retain the existing APPROVER default",async()=>{
 const legacy={...delegated()};delete legacy.grantType;
 const {resolve}=makeResolver({
  employees:[employee("ed-1","Executive Director"),employee("alternate-1","Programme Officer")],
  delegations:[legacy]
 });
 const result=await resolve(verifiedUser("alternate-1"));
 assert.equal(result.authorityRole,"ED Delegate");
});

test("delegation tied to an old appointment fails immediately after the current appointment changes",async()=>{
 const {resolve}=makeResolver({
  employees:[
   employee("ed-1","Executive Director"),
   employee("alternate-1","Programme Officer")
  ],
  delegations:[delegated({appointmentTitle:"Director Finance & Administration"})]
 });
 await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
});

test("Board Secretary-only appointment cannot exercise an operational ED delegate grant",async()=>{
 const {resolve}=makeResolver({
  employees:[employee("ed-1","Executive Director"),employee("alternate-1","Board Secretary")],
  delegations:[delegated({appointmentTitle:"Board Secretary"})]
 });
 await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
});

test("an active ED-issued delegation authorises an appointed employee without a coded job-title qualification",async()=>{
 const {resolve}=makeResolver({
  employees:[employee("ed-1","Executive Director"),employee("alternate-1","Programme Officer")],
  delegations:[delegated()]
 });
 const result=await resolve(verifiedUser("alternate-1"));
 assert.equal(result.authorityRole,"ED Delegate");
 assert.equal(result.capacity,"DELEGATE");
 assert.equal(result.delegationId,"grant-1");
 assert.equal(result.edUid,"ed-1");
});

test("an expired ED delegation is refused",async()=>{
 const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director"),employee("alternate-1","Programme Officer")],delegations:[delegated({effectiveTo:"2026-12-01"})]});
 await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
});

test("a revoked ED delegation is refused",async()=>{
 for(const grant of [delegated({revoked:true}),delegated({status:"REVOKED"}),delegated({revokedAt:"2026-12-01T00:00:00.000Z"}),delegated({endedAt:"2026-12-01T00:00:00.000Z"})]){
  const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director"),employee("alternate-1","Programme Officer")],delegations:[grant]});
  await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 }
});

test("wrong-ED and out-of-scope delegations fail closed",async()=>{
 for(const grant of [delegated({edUid:"other-ed"}),delegated({portal:"DOCUMENTS"}),delegated({docTypes:["PAYMENT_VOUCHER"]})]){
  const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director"),employee("alternate-1","Programme Officer")],delegations:[grant]});
  await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 }
});

test("an inactive or appointment-expired delegate cannot act even with an active ED grant",async()=>{
 const {resolve}=makeResolver({
  employees:[
   employee("ed-1","Executive Director"),
   employee("alternate-1","Programme Officer",{status:"Inactive"})
  ],
  delegations:[delegated()]
 });
 await assert.rejects(()=>resolve(verifiedUser("alternate-1")),error=>error.code==="PAYMENT_SHEET_AUTHORISER_APPOINTMENT_REQUIRED");
});

test("the ED authority session is independently revalidated",async()=>{
 const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director")],edVerified:false});
 await assert.rejects(()=>resolve(verifiedUser("ed-1")),error=>error.code==="PAYMENT_SHEET_ED_AUTHORITY_REQUIRED");
});

test("resolution fails closed when the Employee Register has no unique current ED",async()=>{
 const {resolve}=makeResolver({employees:[employee("staff-1","Programme Officer")]});
 await assert.rejects(()=>resolve(verifiedUser("staff-1")),error=>error.code==="PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS");
});

test("a verified authenticated identity is required",async()=>{
 const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director")]});
 await assert.rejects(()=>resolve({uid:"ed-1",email:"ed@example.org",emailVerified:false}),error=>error.code==="PAYMENT_SHEET_AUTHORISER_IDENTITY_REQUIRED");
});

test("requester email lookup recognises the current ED and only an active ED-issued Payment Sheet delegate",async()=>{
 const employees=[
  employee("ed-1","Executive Director",{email:"ed@example.org"}),
  employee("alternate-1","Programme Officer",{email:"alternate@example.org"}),
  employee("other-1","Programme Officer",{email:"other@example.org"})
 ];
 const delegations=[delegated()];
 const resolveEmail=createPaymentSheetAuthoriserEmailResolver({
  getFirestoreAdminAccessToken:async()=>"token",
  getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   const rows=collection==="employees"?employees:collection==="approverDelegations"?delegations:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+(data.id||data.uid||data.employeeUid)}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,
  now:()=>NOW
 });
 const ed=await resolveEmail("ED@example.org");
 assert.equal(ed.authorised,true);assert.equal(ed.status,"ASSIGNED");assert.equal(ed.authorityRole,"Executive Director");assert.equal(ed.uid,"ed-1");
 const alternate=await resolveEmail("alternate@example.org");
 assert.equal(alternate.authorised,true);assert.equal(alternate.status,"ASSIGNED");assert.equal(alternate.authorityRole,"ED Delegate");assert.equal(alternate.delegationId,"grant-1");
 const unassigned=await resolveEmail("other@example.org");
 assert.equal(unassigned.authorised,false);assert.equal(unassigned.status,"NO_AUTHORISER");assert.equal(unassigned.reasonCode,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 const unknown=await resolveEmail("unknown@example.org");
 assert.equal(unknown.authorised,false);assert.equal(unknown.reasonCode,"PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED");
});
test("requester email lookup fails closed for ambiguous register email and invalid syntax",async()=>{
 const employees=[
  employee("ed-1","Executive Director",{email:"ed@example.org"}),
  employee("alt-1","Programme Officer",{email:"shared@example.org"}),
  employee("alt-2","Programme Officer",{email:"shared@example.org"})
 ];
 const resolveEmail=createPaymentSheetAuthoriserEmailResolver({
  getFirestoreAdminAccessToken:async()=>"token",
   getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   const rows=collection==="employees"?employees:collection==="pcuTenants/irpa/jobDescriptions"?[ED_POSITION]:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+(data.id||data.uid)}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,now:()=>NOW
 });
 const ambiguous=await resolveEmail("shared@example.org");
 assert.equal(ambiguous.authorised,false);assert.equal(ambiguous.reasonCode,"PAYMENT_SHEET_AUTHORISER_EMAIL_AMBIGUOUS");
 const invalid=await resolveEmail("not-an-email");
 assert.equal(invalid.authorised,false);assert.equal(invalid.status,"NO_AUTHORISER");
});


test("the ED resolves through Employee Register authUid without confusing register UID with Firebase UID",async()=>{
 const {resolve}=makeResolver({employees:[employee("PCU-ED-0001","Executive Director",{authUid:"ed-1"})]});
 const result=await resolve(verifiedUser("ed-1"));
 assert.equal(result.uid,"ed-1");
 assert.equal(result.edUid,"PCU-ED-0001");
 assert.equal(result.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(result.authorityRole,"Executive Director");
});

test("the ED resolves through an explicit Administrator-to-Employee link",async()=>{
 const {resolve}=makeResolver({employees:[employee("PCU-ED-0001","Executive Director",{administratorUid:"ed-1"})]});
 const result=await resolve(verifiedUser("ed-1"));
 assert.equal(result.uid,"ed-1");
 assert.equal(result.edUid,"PCU-ED-0001");
 assert.equal(result.capacity,"OFFICE_HOLDER");
});

test("delegated authoriser uses the Firebase UID while delegation remains bound to Employee Register UID",async()=>{
 const {resolve}=makeResolver({
  employees:[
   employee("PCU-ED-0001","Executive Director"),
   employee("PCU-DIO-0002","Programme Officer",{authUid:"alternate-1"})
  ],
  delegations:[delegated({employeeUid:"PCU-DIO-0002",edUid:"PCU-ED-0001"})]
 });
 const result=await resolve(verifiedUser("alternate-1"));
 assert.equal(result.uid,"alternate-1");
 assert.equal(result.edUid,"PCU-ED-0001");
 assert.equal(result.employeeRegisterUid,"PCU-DIO-0002");
 assert.equal(result.authorityRole,"ED Delegate");
});

test("authoriser email assignment returns the linked Firebase UID, not the Employee Register identifier",async()=>{
 const employees=[
  employee("PCU-ED-0001","Executive Director",{authUid:"",administratorUid:"ed-1",email:"ed@example.org"}),
  employee("PCU-DIO-0002","Programme Officer",{authUid:"alternate-1",email:"alternate@example.org"})
 ];
 const delegations=[delegated({employeeUid:"PCU-DIO-0002",edUid:"PCU-ED-0001"})];
 const resolveEmail=createPaymentSheetAuthoriserEmailResolver({
  getFirestoreAdminAccessToken:async()=>"token",
   getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   const rows=collection==="employees"?employees:collection==="approverDelegations"?delegations:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+data.uid}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,now:()=>NOW
 });
 const ed=await resolveEmail("ed@example.org");
 assert.equal(ed.authorised,true);assert.equal(ed.uid,"ed-1");assert.equal(ed.edUid,"PCU-ED-0001");
 const delegate=await resolveEmail("alternate@example.org");
 assert.equal(delegate.authorised,true);assert.equal(delegate.uid,"alternate-1");assert.equal(delegate.edUid,"PCU-ED-0001");
});


test("explicit linked ED office-holder takes precedence over a direct Finance Manager employee record", async () => {
 const {resolve}=makeResolver({
  employees:[
   employee("PCU-FIN-0002","Finance Manager",{authUid:"ed-1"}),
   employee("PCU-ED-0001","Executive Director",{administratorUid:"ed-1"})
  ]
 });
 const result=await resolve(verifiedUser("ed-1"));
 assert.equal(result.uid,"ed-1");
 assert.equal(result.edUid,"PCU-ED-0001");
 assert.equal(result.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.capacity,"OFFICE_HOLDER");
 assert.equal(result.delegationId,null);
});


test("a linked ED account remains OFFICE_HOLDER when another employee profile shares its Firebase UID",async()=>{
 for(const linkField of ["authUid","userUid","firebaseUid","administratorUid"]){
  const {resolve}=makeResolver({employees:[
   employee("PCU-FIN-0002","Finance Manager",{authUid:"ed-1"}),
   employee("PCU-ED-0001","Executive Director",{[linkField]:"ed-1"})
  ]});
  const result=await resolve(verifiedUser("ed-1"));
  assert.equal(result.authorityRole,"Executive Director",linkField);
  assert.equal(result.capacity,"OFFICE_HOLDER",linkField);
  assert.equal(result.employeeRegisterUid,"PCU-ED-0001",linkField);
  assert.equal(result.delegationId,null,linkField);
 }
});

test("ED email nomination takes precedence over a duplicate employee-profile email and returns the linked account",async()=>{
 const employees=[
  employee("PCU-FIN-0002","Finance Manager",{authUid:"ed-1",email:"ed@example.org"}),
  employee("PCU-ED-0001","Executive Director",{authUid:"ed-1",email:"ed@example.org"})
 ];
 const resolveEmail=createPaymentSheetAuthoriserEmailResolver({
  getFirestoreAdminAccessToken:async()=>"token",
   getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   const rows=collection==="employees"?employees:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+data.uid}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,now:()=>NOW
 });
 const result=await resolveEmail("ed@example.org");
 assert.equal(result.authorised,true);
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.capacity,"OFFICE_HOLDER");
 assert.equal(result.uid,"ed-1");
 assert.equal(result.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(result.delegationId,null);
});

test("assigned UID resolver preserves linked ED office-holder precedence over a second employee profile",async()=>{
 const resolveUid=createPaymentSheetAuthoriserUidResolver({
  getFirestoreAdminAccessToken:async()=>"token",
   getFirestoreDocument:async(path)=>path==="pcuTenants/irpa/jobDescriptions/jd-executive-director"?{data:ED_POSITION}:null,
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   const rows=collection==="employees"?[
    employee("PCU-FIN-0002","Finance Manager",{authUid:"ed-1"}),
    employee("PCU-ED-0001","Executive Director",{authUid:"ed-1"})
   ]:[];
   return rows.filter(row=>String(row[field]??"")===String(value??"")).map(data=>({data,name:"projects/test/databases/(default)/documents/"+collection+"/"+data.uid}));
  },
  firestoreDocumentToPlain:raw=>raw?.data||raw,now:()=>NOW
 });
 const result=await resolveUid("ed-1");
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.capacity,"OFFICE_HOLDER");
 assert.equal(result.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(result.delegationId,null);
});


test("ED is recognised from the permanent PCU system-owner position without an appointment letter or delegation",async()=>{
 const {resolve}=makeResolver({employees:[employee("ed-1","Executive Director")]});
 const result=await resolve(verifiedUser("ed-1"));
 assert.equal(result.authorityRole,"Executive Director");
 assert.equal(result.capacity,"OFFICE_HOLDER");
 assert.equal(result.delegationId,null);
});
