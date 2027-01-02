import test from "node:test";
import assert from "node:assert/strict";
import { createPaymentSheetAuthoriserUidResolver } from "../src/paymentSheetAuthorisation.mjs";

const NOW=new Date("2026-12-28T08:00:00.000Z");
const employees=[
 {uid:"ed-uid",status:"Active",email:"ed@example.org",appointments:[{title:"Executive Director",current:true,effectiveFrom:"2024-01-01"}]},
 {uid:"delegate-uid",status:"Active",email:"delegate@example.org",appointments:[{title:"Programme Officer",current:true,effectiveFrom:"2025-01-01"}]}
];
const grants=[{id:"grant-1",employeeUid:"delegate-uid",edUid:"ed-uid",grantType:"APPROVER",status:"APPROVED",portal:"FINANCE",docTypes:["PAYMENT_SHEET"],effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"}];
function resolverFor({staff=employees,delegations=grants}={}){
 return createPaymentSheetAuthoriserUidResolver({
  getFirestoreAdminAccessToken:async()=>"test-token",
  getFirestoreDocumentsByField:async(collection,field,value)=>{
   if(collection==="employees")return staff.filter(row=>field==="status"?row.status==="Active":field==="employmentStatus"?row.employmentStatus==="Active":row.registrationStatus==="Activated");
   if(collection==="approverDelegations")return delegations.filter(row=>row.employeeUid===value);
   return [];
  },
  firestoreDocumentToPlain:raw=>raw,
  now:()=>NOW
 });
}

test("assigned authoriser UID resolves only against current Employee Register and active ED delegation",async()=>{
 const resolve=resolverFor();
 const authority=await resolve("delegate-uid");
 assert.equal(authority.uid,"delegate-uid");
 assert.equal(authority.authorityRole,"ED Delegate");
 assert.equal(authority.delegationId,"grant-1");
 assert.equal(authority.capacity,"DELEGATE");
});

test("current Executive Director UID resolves from the live appointment without a Firebase login",async()=>{
 const authority=await resolverFor()("ed-uid");
 assert.equal(authority.uid,"ed-uid");
 assert.equal(authority.authorityRole,"Executive Director");
 assert.equal(authority.capacity,"OFFICE_HOLDER");
});

test("top-level Executive Director designation without a current appointment cannot establish office-holder authority",async()=>{
 const staff=[{uid:"ed-uid",status:"Active",email:"ed@example.org",role:"Executive Director"}];
 await assert.rejects(()=>resolverFor({staff,delegations:[]})("ed-uid"),error=>error.code==="PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS");
});

test("assigned ED Firebase UID resolves to the ED appointment ahead of a co-held employee profile",async()=>{
 const staff=[
  {uid:"PCU-ED-0001",authUid:"ed-uid",status:"Active",email:"ed@example.org",appointments:[{title:"Executive Director",current:true,effectiveFrom:"2024-01-01"}]},
  {uid:"finance-record-1",authUid:"ed-uid",status:"Active",email:"ed@example.org",appointments:[{title:"Finance Manager",current:true,effectiveFrom:"2025-01-01"}]}
 ];
 const authority=await resolverFor({staff})( "ed-uid");
 assert.equal(authority.capacity,"OFFICE_HOLDER");
 assert.equal(authority.authorityRole,"Executive Director");
 assert.equal(authority.edUid,"PCU-ED-0001");
 assert.equal(authority.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(authority.delegationId,null);
});

test("assigned ED administrator UID resolves to the linked ED appointment ahead of a co-held employee profile",async()=>{
 const staff=[
  {uid:"PCU-ED-0001",administratorUid:"ed-uid",status:"Active",email:"ed@example.org",appointments:[{title:"Executive Director",current:true,effectiveFrom:"2024-01-01"}]},
  {uid:"finance-record-1",authUid:"ed-uid",status:"Active",email:"ed@example.org",appointments:[{title:"Finance Manager",current:true,effectiveFrom:"2025-01-01"}]}
 ];
 const authority=await resolverFor({staff})( "ed-uid");
 assert.equal(authority.capacity,"OFFICE_HOLDER");
 assert.equal(authority.authorityRole,"Executive Director");
 assert.equal(authority.edUid,"PCU-ED-0001");
 assert.equal(authority.employeeRegisterUid,"PCU-ED-0001");
 assert.equal(authority.delegationId,null);
});

test("removed or expired delegation is rejected at decision time",async()=>{
 const resolve=resolverFor({delegations:[{...grants[0],status:"REVOKED"}]});
 await assert.rejects(()=>resolve("delegate-uid"),error=>error.code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
});

test("UID absent from the active Employee Register cannot authorise",async()=>{
 await assert.rejects(()=>resolverFor()("former-uid"),error=>error.code==="PAYMENT_SHEET_AUTHORISER_APPOINTMENT_REQUIRED");
});
