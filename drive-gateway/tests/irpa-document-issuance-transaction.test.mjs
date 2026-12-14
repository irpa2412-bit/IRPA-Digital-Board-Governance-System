import test from "node:test";
import assert from "node:assert/strict";
import {issueIrpaDocumentTransaction} from "../src/index.js";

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
