import test from "node:test";
import assert from "node:assert/strict";
import {issueIrpaDocumentTransaction,verifyIrpaDocumentToken,findIrpaDocumentByReference} from "../src/index.js";
import {createHash} from "node:crypto";

const env={};
const fields={date:"2026-12-14",payer:"Donor",amount:1250.5,currency:"TZS",purpose:"Grant",receivedBy:"Finance Officer",amountInWords:"one thousand two hundred fifty Tanzanian shillings and fifty cents only",title:"Cash Receipt",classification:"Internal",archiveCategory:"Finance Documents"};

test("IRPA issuance retries an aborted counter transaction and atomically commits counter, document and audit",async()=>{
 let begins=0,reads=0,commits=0;
 const commitBodies=[];
 const fetchImpl=async(url,options={})=>{
  if(String(url).endsWith("documents:beginTransaction")){
   begins++;return new Response(JSON.stringify({transaction:"tx-"+begins}),{status:200});
  }
  if(String(url).endsWith("documents:batchGet")){
   reads++;
   const found=reads===1?{missing:{name:"counter"}}:{found:{name:"counter",updateTime:"2026-12-14T10:00:00.000Z",fields:{lastSequence:{integerValue:"1"}}}};
   return new Response(JSON.stringify([found]),{status:200});
  }
  if(String(url).endsWith("documents:commit")){
   commits++;const body=JSON.parse(options.body);commitBodies.push(body);
   if(commits===1)return new Response(JSON.stringify({error:{status:"ABORTED",message:"transaction conflict"}}),{status:409});
   return new Response(JSON.stringify({writeResults:[]}),{status:200});
  }
  throw new Error("Unexpected Firestore request: "+url);
 };
 const issued=await issueIrpaDocumentTransaction(env,{
  type:"CASH_RECEIPT",year:2026,fields,ownerUid:"owner-1",ownerEmail:"owner@example.invalid",department:"Finance",portal:"Finance Portfolio",registrationNumber:"00NGO/R/5491"
 },{getProjectId:()=> "demo-project",getAdminToken:async()=> "admin-token",fetchImpl});
 assert.equal(begins,2);assert.equal(reads,2);assert.equal(commits,2);
 assert.equal(issued.reference,"IRPA-CR-2026-000002");
 assert.equal(issued.sequence,2);
 assert.equal(issued.status,"WORKING");
 assert.equal(issued.issuanceStatus,"PENDING_PDF");
 assert.equal(issued.approvalStatus,"PENDING");
 assert.equal(issued.verificationToken.length,40);
 assert.notEqual(issued.verificationTokenHash,issued.verificationToken);
 const finalWrites=commitBodies[1].writes;
 assert.equal(finalWrites.length,3);
 assert.equal(finalWrites[0].currentDocument.updateTime,"2026-12-14T10:00:00.000Z");
 assert.equal(finalWrites[1].currentDocument.exists,false);
 assert.equal(finalWrites[2].currentDocument.exists,false);
 assert.equal(finalWrites[1].update.fields.reference.stringValue,"IRPA-CR-2026-000002");
 assert.equal(finalWrites[2].update.fields.action.stringValue,"IRPA_DOCUMENT_ISSUED");
 assert.ok(commitBodies[1].transaction==="tx-2");
});

test("IRPA issuance rejects unsupported document types before starting a Firestore transaction",async()=>{
 let calls=0;
 await assert.rejects(()=>issueIrpaDocumentTransaction(env,{type:"UNKNOWN",year:2026,fields:{},ownerUid:"owner-1"},{getProjectId:()=> "demo-project",getAdminToken:async()=> "admin-token",fetchImpl:async()=>{calls++;throw new Error("must not be called");}}),/Unsupported IRPA document type/);
 assert.equal(calls,0);
});


test("parallel issuance requests allocate distinct sequential references under a Firestore transaction conflict",async()=>{
 let begins=0,reads=0,aborted=0,committed=0,sequence=0,exists=false,updateTime=null;
 let releaseInitialReads;
 const bothInitialReads=new Promise(resolve=>{releaseInitialReads=resolve;});
 const fetchImpl=async(url,options={})=>{
  const target=String(url);
  if(target.endsWith("documents:beginTransaction")){
   begins++;
   return new Response(JSON.stringify({transaction:"parallel-tx-"+begins}),{status:200});
  }
  if(target.endsWith("documents:batchGet")){
   reads++;
   if(reads<=2){
    if(reads===2)releaseInitialReads();
    await bothInitialReads;
    return new Response(JSON.stringify([{missing:{name:"counter"}}]),{status:200});
   }
   return new Response(JSON.stringify([{found:{name:"counter",updateTime,fields:{lastSequence:{integerValue:String(sequence)}}}}]),{status:200});
  }
  if(target.endsWith("documents:commit")){
   const body=JSON.parse(options.body),counterWrite=body.writes[0],expected=counterWrite.currentDocument;
   const currentMatches=expected?.exists===false?!exists:exists&&expected?.updateTime===updateTime;
   if(!currentMatches){
    aborted++;
    return new Response(JSON.stringify({error:{status:"ABORTED",message:"parallel transaction conflict"}}),{status:409});
   }
   sequence=Number(counterWrite.update.fields.lastSequence.integerValue);
   exists=true;
   updateTime="2026-12-14T10:00:0"+sequence+".000Z";
   committed++;
   return new Response(JSON.stringify({writeResults:[]}),{status:200});
  }
  throw new Error("Unexpected Firestore request: "+target);
 };
 const input={type:"CASH_RECEIPT",year:2026,fields,ownerUid:"owner-1",ownerEmail:"owner@example.invalid",department:"Finance",portal:"Finance Portfolio",registrationNumber:"00NGO/R/5491"};
 const options={getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl};
 const issued=await Promise.all([
  issueIrpaDocumentTransaction(env,input,options),
  issueIrpaDocumentTransaction(env,input,options)
 ]);
 const references=issued.map(row=>row.reference).sort();
 assert.deepEqual(references,["IRPA-CR-2026-000001","IRPA-CR-2026-000002"]);
 assert.equal(new Set(references).size,2);
 assert.equal(new Set(issued.map(row=>row.sequence)).size,2);
 assert.equal(begins,3);
 assert.equal(reads,3);
 assert.equal(aborted,1);
 assert.equal(committed,2);
});

test("supplier and donor invoices share one atomic INV reference sequence",async()=>{
 let sequence=0,exists=false,updateTime=null,reads=0;
 const counterNames=[];
 const fetchImpl=async(url,options={})=>{
  const target=String(url);
  if(target.endsWith("documents:beginTransaction"))return new Response(JSON.stringify({transaction:"invoice-tx-"+(reads+1)}),{status:200});
  if(target.endsWith("documents:batchGet")){
   const body=JSON.parse(options.body),name=body.documents[0];
   counterNames.push(name);reads++;
   const row=exists
    ?{found:{name,updateTime,fields:{lastSequence:{integerValue:String(sequence)}}}}
    :{missing:{name}};
   return new Response(JSON.stringify([row]),{status:200});
  }
  if(target.endsWith("documents:commit")){
   const body=JSON.parse(options.body),write=body.writes[0];
   assert.equal(write.update.name,counterNames.at(-1));
   if(exists)assert.equal(write.currentDocument.updateTime,updateTime);
   else assert.equal(write.currentDocument.exists,false);
   sequence=Number(write.update.fields.lastSequence.integerValue);
   exists=true;updateTime="2026-12-16T11:00:0"+sequence+".000Z";
   assert.equal(write.update.fields.documentType.stringValue,"INVOICE_SEQUENCE");
   return new Response(JSON.stringify({writeResults:[]}),{status:200});
  }
  throw new Error("Unexpected Firestore request: "+target);
 };
 const options={getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl};
 const supplier=await issueIrpaDocumentTransaction(env,{
  type:"INVOICE",year:2026,fields:{title:"Supplier Invoice"},ownerUid:"supplier-1",portal:"Finance Portfolio"
 },options);
 const donor=await issueIrpaDocumentTransaction(env,{
  type:"DONOR_INVOICE",year:2026,fields:{title:"Donor Invoice"},ownerUid:"donor-1",portal:"Documents Portal"
 },options);
 assert.equal(supplier.reference,"IRPA-INV-2026-000001");
 assert.equal(donor.reference,"IRPA-INV-2026-000002");
 assert.equal(supplier.documentType,"INVOICE");
 assert.equal(donor.documentType,"DONOR_INVOICE");
 assert.equal(supplier.sequence,1);
 assert.equal(donor.sequence,2);
 assert.equal(counterNames.length,2);
 assert.equal(counterNames[0],counterNames[1]);
 assert.match(counterNames[0],/documentSequences\/IRPA-INVOICE-2026$/);
});
test("document issuance, linked-reference lookup and QR verification honour the configured Firestore collection prefix",async()=>{
 const prefixedEnv={FIRESTORE_COLLECTION_PREFIX:"staging_"};
 let commitBody=null,queryBodies=[];
 const token="B".repeat(40),tokenHash=createHash("sha256").update(token).digest("hex");
 const fetchImpl=async(url,options={})=>{
  const target=String(url);
  if(target.endsWith("documents:beginTransaction"))return new Response(JSON.stringify({transaction:"prefix-tx"}),{status:200});
  if(target.endsWith("documents:batchGet")){
   const body=JSON.parse(options.body);
   assert.match(body.documents[0],/\/documents\/staging_documentSequences\/IRPA-CASH_RECEIPT-2026$/);
   return new Response(JSON.stringify([{missing:{name:body.documents[0]}}]),{status:200});
  }
  if(target.endsWith("documents:commit")){
   commitBody=JSON.parse(options.body);
   assert.match(commitBody.writes[1].update.name,/\/documents\/staging_documents\//);
   assert.match(commitBody.writes[2].update.name,/\/documents\/staging_audit\//);
   return new Response(JSON.stringify({writeResults:[]}),{status:200});
  }
  if(target.endsWith("documents:runQuery")){
   const body=JSON.parse(options.body);queryBodies.push(body);
   if(body.structuredQuery.where.fieldFilter.field.fieldPath==="reference")return new Response(JSON.stringify([{document:{fields:{reference:{stringValue:"IRPA-CR-2026-000001"},documentType:{stringValue:"CASH_RECEIPT"}}}}]),{status:200});
   return new Response(JSON.stringify([{document:{fields:{reference:{stringValue:"IRPA-CR-2026-000001"},documentType:{stringValue:"CASH_RECEIPT"},verificationTokenHash:{stringValue:tokenHash},issuanceStatus:{stringValue:"ISSUED"},status:{stringValue:"WORKING"}}}}]),{status:200});
  }
  throw new Error("Unexpected Firestore request: "+target);
 };
 const issued=await issueIrpaDocumentTransaction(prefixedEnv,{type:"CASH_RECEIPT",year:2026,fields,ownerUid:"dio-1"},{getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl});
 assert.equal(issued.reference,"IRPA-CR-2026-000001");
 assert.ok(commitBody);
 const linked=await findIrpaDocumentByReference(prefixedEnv,issued.reference,{getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl});
 assert.equal(linked.reference,issued.reference);
 const verified=await verifyIrpaDocumentToken(prefixedEnv,token,{getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl});
 assert.equal(verified.valid,true);
 assert.equal(queryBodies.length,2);
 assert.ok(queryBodies.every(body=>body.structuredQuery.from[0].collectionId==="staging_documents"));
});

test("public QR verification returns IRPA identity, document reference/type and server-derived authenticity status",async()=>{
 const token="A".repeat(40);
 const tokenHash=createHash("sha256").update(token).digest("hex");
 const fields={
  reference:{stringValue:"IRPA-ETA-2026-000034"},
  documentType:{stringValue:"EXPENSE_CLAIM_TRAVEL_AUTHORISATION"},
  issuedAt:{timestampValue:"2026-12-14T10:00:00.000Z"},
  amount:{integerValue:"680000"},
  currency:{stringValue:"TZS"},
  status:{stringValue:"WORKING"},
  issuanceStatus:{stringValue:"ISSUED"},
  approvalStatus:{stringValue:"APPROVED"},
  approvedAt:{timestampValue:"2026-12-15T11:00:00.000Z"},
  approvedBy:{stringValue:"Executive Director"},
  claimant:{stringValue:"Test Claimant"},
  destination:{stringValue:"Longido"},
  purpose:{stringValue:"Official field travel"},
  travelDates:{stringValue:"17–19 December 2026"},
  verificationTokenHash:{stringValue:tokenHash},
  registrationNumber:{stringValue:"00NGO/R/5491"},
  donor:{stringValue:"Sensitive Donor"},
  ownerEmail:{stringValue:"private@example.invalid"}
 };
 const fetchImpl=async(url,options={})=>{
  assert.match(String(options.body),/verificationTokenHash/);
  return new Response(JSON.stringify([{document:{fields}}]),{status:200});
 };
 const result=await verifyIrpaDocumentToken(env,token,{getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl});
 assert.deepEqual(Object.keys(result).sort(),["valid","organizationName","authenticityStatus","reference","documentType","documentTypeLabel","issuedAt","amount","currency","status","approvalDetails","documentDetails"].sort());
 assert.equal(result.valid,true);
 assert.equal(result.organizationName,"Improvement of Rangeland in Pastoral Areas (IRPA)");
 assert.equal(result.authenticityStatus,"VALID");
 assert.equal(result.reference,"IRPA-ETA-2026-000034");
 assert.equal(result.documentTypeLabel,"Expense Claim / Travel Authorisation");
 assert.equal(result.amount,680000);
 assert.equal(result.currency,"TZS");
 assert.equal(result.status,"APPROVED");
 assert.deepEqual(result.approvalDetails,{status:"APPROVED",approvedAt:"2026-12-15T11:00:00.000Z",approvedBy:"Executive Director"});
 assert.deepEqual(result.documentDetails,{claimant:"Test Claimant",destination:"Longido",purpose:"Official field travel",amount:680000,currency:"TZS",travelDates:"17–19 December 2026",approvedBy:"Executive Director"});
 assert.equal(Object.hasOwn(result,"donor"),false);
 assert.equal(Object.hasOwn(result,"ownerEmail"),false);
 assert.equal(Object.hasOwn(result,"registrationNumber"),false);
});

test("all 15 document types issue with their canonical type code and fixture-only canary ID",async()=>{
 const {IRPA_DOCUMENT_TYPES}=await import("../../src/documents/irpaDocumentTypes.mjs");
 for(const [type,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){
  let committed=null;
  const fetchImpl=async(url,options={})=>{
   const target=String(url);
   if(target.endsWith("documents:beginTransaction"))return new Response(JSON.stringify({transaction:"type-tx"}),{status:200});
   if(target.endsWith("documents:batchGet"))return new Response(JSON.stringify([{missing:{name:"counter"}}]),{status:200});
   if(target.endsWith("documents:commit")){committed=JSON.parse(options.body);return new Response(JSON.stringify({writeResults:[]}),{status:200});}
   throw new Error("Unexpected Firestore request: "+target);
  };
  const fixtureDocumentId="DOC-TEST-CANARY-"+type;
  const issued=await issueIrpaDocumentTransaction(env,{
   type,year:2026,fields:{title:"Canary "+type},ownerUid:"owner-1",ownerEmail:"owner@example.invalid",
   department:spec.department,portal:spec.portal,registrationNumber:spec.registration? "00NGO/R/5491":null,
   fixtureDocumentId
  },{getProjectId:()=>"demo-project",getAdminToken:async()=>"admin-token",fetchImpl});
  assert.equal(issued.reference,"IRPA-"+spec.code+"-2026-000001",type);
  assert.equal(issued.documentId,fixtureDocumentId,type);
  assert.equal(committed.writes[1].update.name.endsWith("/"+fixtureDocumentId),true,type);
  assert.equal(committed.writes[1].update.fields.fixture.booleanValue,true,type);
 }
});


test("linked document reference lookup accepts generated IRPA references and queries Firestore exactly",async()=>{
 let requested=null;
 const reference="IRPA-PRQ-2026-000001";
 const fetchImpl=async(url,options={})=>{
  requested={url:String(url),body:JSON.parse(options.body)};
  return new Response(JSON.stringify([{document:{name:"projects/demo-project/databases/(default)/documents/documents/DOC-TEST-CANARY-PRQ",fields:{
   documentId:{stringValue:"DOC-TEST-CANARY-PRQ"},
   reference:{stringValue:reference},
   documentType:{stringValue:"PROCUREMENT_REQUEST"},
   issuanceStatus:{stringValue:"ISSUED"},
   ownerUid:{stringValue:"owner-1"}
  }}}]),{status:200});
 };
 const found=await findIrpaDocumentByReference(env,reference,{
  getProjectId:()=>"demo-project",
  getAdminToken:async()=>"admin-token",
  fetchImpl
 });
 assert.equal(found.documentId,"DOC-TEST-CANARY-PRQ");
 assert.equal(found.reference,reference);
 assert.equal(found.documentType,"PROCUREMENT_REQUEST");
 assert.equal(requested.body.structuredQuery.where.fieldFilter.field.fieldPath,"reference");
 assert.equal(requested.body.structuredQuery.where.fieldFilter.value.stringValue,reference);
});

test("linked document reference lookup rejects malformed references before Firestore access",async()=>{
 let calls=0;
 const found=await findIrpaDocumentByReference(env,"IRPA-PRQ-2026-ABC001",{
  getProjectId:()=>"demo-project",
  getAdminToken:async()=>"admin-token",
  fetchImpl:async()=>{calls++;throw new Error("Firestore must not be queried for malformed references");}
 });
 assert.equal(found,null);
 assert.equal(calls,0);
});
