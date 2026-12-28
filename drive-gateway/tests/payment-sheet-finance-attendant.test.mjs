import test from "node:test";
import assert from "node:assert/strict";
import {
 createPaymentSheetFinanceAttendantResolver,
 createPaymentSheetFinanceAttendantLister,
 getPaymentSheetFinanceRole,
 isActivePaymentSheetFinanceRegisterRecord
} from "../src/paymentSheetFinanceAttendant.mjs";

const NOW=new Date("2026-12-28T00:00:00.000Z");
const employee=(uid,role,extra={})=>({uid,displayName:uid.toUpperCase(),email:uid+"@example.org",status:"Active",role,...extra});
const raw=(collection,record)=>({name:"projects/test/databases/(default)/documents/"+collection+"/"+record.uid,fields:{},plain:record});
const makeReaders=records=>({
 getFirestoreAdminAccessToken:async()=> "token",
 getFirestoreDocument:async(_env,path)=>{const [,collection,id]=path.match(/^(employees|members)\/(.+)$/)||[];const record=(records[collection]||[]).find(item=>item.uid===id);return record?raw(collection,record):null;},
 getFirestoreDocumentsByField:async(_env,collection,field,value)=> (records[collection]||[]).filter(item=>item[field]===value).map(item=>raw(collection,item)),
 firestoreDocumentToPlain:document=>document?.plain||null
});

test("Finance attendant role is taken from the current register appointment and excludes non-Finance roles",()=>{
 assert.equal(getPaymentSheetFinanceRole(employee("f1","Finance Officer"),NOW.getTime()),"Finance Officer");
 assert.equal(getPaymentSheetFinanceRole(employee("f2","Accountant"),NOW.getTime()),"Accountant");
 assert.equal(getPaymentSheetFinanceRole(employee("f3","Programme Officer"),NOW.getTime()),null);
 assert.equal(getPaymentSheetFinanceRole(employee("f4","Programme Officer",{currentAppointment:{title:"Finance Manager",effectiveFrom:"2026-01-01",effectiveTo:"2026-12-27"}}),NOW.getTime()),null);
 assert.equal(getPaymentSheetFinanceRole(employee("f5","Programme Officer",{currentAppointment:{title:"Finance Manager",effectiveFrom:"2026-01-01",effectiveTo:"2027-01-01"}}),NOW.getTime()),"Finance Manager");
 assert.equal(getPaymentSheetFinanceRole(employee("f6","Programme Officer",{currentAppointment:{title:"Finance Manager",current:false}}),NOW.getTime()),null);
});

test("only active Finance Employee Register and Member Register UIDs can be assigned",async()=>{
 const records={
  employees:[
   employee("finance-1","Finance Officer"),
   employee("programme-1","Programme Officer"),
   employee("inactive-finance","Finance Manager",{status:"Inactive"}),
   employee("expired-finance","Programme Officer",{currentAppointment:{title:"Finance Officer",effectiveFrom:"2026-01-01",effectiveTo:"2026-12-27"}})
  ],
  members:[employee("member-finance","Accountant",{accountActivated:true})]
 };
 const readers=makeReaders(records),env={FIREBASE_PROJECT_ID:"test"};
 const resolve=createPaymentSheetFinanceAttendantResolver({...readers,env,now:()=>NOW});
 const list=createPaymentSheetFinanceAttendantLister({...readers,env,now:()=>NOW});
 const selected=await resolve("finance-1");
 assert.equal(selected.uid,"finance-1");
 assert.equal(selected.role,"Finance Officer");
 assert.equal(selected.sourceCollection,"employees");
 assert.equal(await resolve("programme-1"),null);
 assert.equal(await resolve("inactive-finance"),null);
 assert.equal(await resolve("expired-finance"),null);
 const member=await resolve("member-finance");
 assert.equal(member.sourceCollection,"members");
 assert.equal(member.role,"Accountant");
 const attendants=await list();
 assert.deepEqual(attendants.map(item=>item.uid).sort(),["finance-1","member-finance"]);
 assert.ok(attendants.every(item=>item.role));
});

test("active status alone is insufficient without a current Finance register role",()=>{
 assert.equal(isActivePaymentSheetFinanceRegisterRecord(employee("p1","Programme Officer"),"employees",NOW.getTime()),false);
 assert.equal(isActivePaymentSheetFinanceRegisterRecord(employee("f1","Finance Officer"),"employees",NOW.getTime()),true);
});
