import test from "node:test";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import { createExternalFormsRouter } from "../src/externalForms/index.mjs";
import { ExternalFormDeliveryDurableObject } from "../src/externalForms/durableObject.mjs";
import { renderExternalSignerPage } from "../src/externalForms/signerPage.mjs";
import { PDFDocument } from "pdf-lib";

function makeBinding(){
 const values=new Map();
 const storage={
  async transaction(fn){return fn({get:async key=>structuredClone(values.get(key)),put:async(key,value)=>values.set(key,structuredClone(value)),list:async({prefix=""}={})=>new Map([...values].filter(([key])=>key.startsWith(prefix)).map(([key,value])=>[key,structuredClone(value)]))})}
 };
 const object=new ExternalFormDeliveryDurableObject({storage},{});
 return {idFromName:name=>name,get:()=>({fetch:(input,init)=>object.fetch(input instanceof Request?input:new Request(input,init))}),values};
}
function setup({type="INVOICE",owner="initiator-1",closingDate=null}={}){
 const binding=makeBinding(),sent=[],archived=[],notified=[];
 const sourcePdfPromise=PDFDocument.create().then(async pdf=>{pdf.addPage([300,400]);return new Uint8Array(await pdf.save())});
 const env={EXTERNAL_FORM_DELIVERY_ENABLED:"true",EXTERNAL_FORM_PUBLIC_URL:"https://gateway.test",EXTERNAL_FORM_DO:binding};
 const router=createExternalFormsRouter({
  authenticateFirebaseRequest:async request=>({user_id:request.headers.get("x-uid")||"initiator-1",email:"initiator@irpa.or.tz",token:"verified"}),
  verifyExecutiveDirector:async(request)=>{if(request.headers.get("x-irpa-access-session")!=="ed-session")throw Object.assign(Error("Executive Director authority required."),{status:403})},
  getDocument:async(_env,id)=>id==="doc-001"?{documentType:type,initiatorUid:owner,fileId:"source-drive-file",sha256:"a".repeat(64)}:null,
  loadDocumentPdf:async()=>new Uint8Array(await sourcePdfPromise),
  smtpSend:async(_env,message)=>{sent.push(message)},
  archiveSignedPdf:async(_env,record)=>{archived.push(record);return{fileId:"signed-drive-file"}},
  getArchivedSignedPdf:async(_env,record)=>Uint8Array.from(atob(archived.find(item=>item.id===record.id).signedPdfBase64),char=>char.charCodeAt(0)),
  notifyInitiator:async(_env,record)=>{notified.push(record)}
 });
 const call=async(path,{method="GET",body,uid="initiator-1",session="",headers={}}={})=>{
  const response=await router(new Request("https://gateway.test"+path,{method,headers:{"content-type":"application/json","x-uid":uid,...(session?{"x-irpa-access-session":session}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)}),env,path);
  const copy=response.clone();return {status:response.status,body:copy.headers.get("content-type")?.includes("application/json")?await copy.json():await copy.text(),response};
 };
 return {env,binding,call,sent,archived,notified};
}
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=";

test("delivery flag is independently OFF by default and disabled routes fail closed",async()=>{
 const x=setup();x.env.EXTERNAL_FORM_DELIVERY_ENABLED="false";
 const r=await x.call("/external-forms/deliveries",{method:"POST",body:{}});
 assert.equal(r.status,404);assert.equal(r.body.ok,false);assert.equal(x.sent.length,0);
});
test("Tier 2 INVOICE waits for ED authorisation and is not openable before send",async()=>{
 const x=setup();
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"INVOICE",assigneeName:"External Signer",assigneeEmail:"signer@example.org"}});
 assert.equal(created.status,201);assert.equal(created.body.delivery.status,"Pending authorisation");assert.equal(created.body.requiresAuthorisation,true);assert.equal(x.sent.length,0);
 assert.equal(created.body.shareUrl,undefined,"Tier 2 bearer links remain hidden until ED authorisation");
 const denied=await x.call("/external-forms/deliveries/"+created.body.delivery.id+"/authorise",{method:"POST",uid:"initiator-1"});
 assert.equal(denied.status,403);
 const authorised=await x.call("/external-forms/deliveries/"+created.body.delivery.id+"/authorise",{method:"POST",uid:"initiator-1",session:"ed-session"});
 assert.equal(authorised.status,200);assert.equal(authorised.body.delivery.status,"Sent");assert.ok(authorised.body.shareUrl);assert.equal(x.sent.length,1);assert.equal(x.sent[0].to,"signer@example.org");assert.equal(x.sent[0].attachments?.length||0,0);
});
test("signer opens, draws, submits once, receives signed PDF and audit page, and initiator is notified",async()=>{
 const x=setup();
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"INVOICE",assigneeName:"External Signer",assigneeEmail:"signer@example.org"}});
 const id=created.body.delivery.id;
 const authorised=await x.call("/external-forms/deliveries/"+id+"/authorise",{method:"POST",session:"ed-session"});
 const sentLink=x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0],parts=new URL(sentLink).pathname.split("/");
 const open=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4]);assert.equal(open.status,200);assert.equal(open.body.delivery.documentType,"INVOICE");
 const page=await x.call("/external-forms/sign/"+parts[3]+"/"+parts[4]);assert.equal(page.status,200);assert.match(page.body,/canvas/);assert.match(page.body,/Undo/);assert.match(page.body,/Clear/);assert.match(page.body,/viewport/);assert.match(page.body,/id="declaration" type="checkbox" required/);
 const submit=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"External Signer",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(submit.status,200);assert.equal(submit.body.status,"Signed");assert.equal(x.archived.length,1);assert.equal(x.notified.length,1);const stored=[...x.binding.values.entries()].find(([key])=>key.startsWith("delivery:"))?.[1];assert.equal(stored.signedPdfFileId,"signed-drive-file");assert.equal(Object.hasOwn(stored,"signedPdfBase64"),false,"large PDF bytes must remain in Drive, not the Durable Object record");assert.deepEqual(stored.auditEvents.map(event=>event.action),["CREATED","ED_AUTHORISED","SENT","OPENED","SIGNED"]);assert.equal(stored.auditEvents.at(-1).previousHash,stored.auditEvents.at(-2).hash);assert.equal(stored.auditEvents.at(-1).signedPdfHash,stored.signedPdfHash);
 const invitationAfterCompletion=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4]);assert.equal(invitationAfterCompletion.status,410,"signing bearer token expires as soon as signature completion commits");
 const storedAfterCompletion=[...x.binding.values.entries()].find(([key])=>key.startsWith("delivery:"))?.[1];assert.equal(storedAfterCompletion.tokenHash,"");assert.match(storedAfterCompletion.signedDownloadTokenHash,/^[a-f0-9]{64}$/);
 const download=await x.call(submit.body.downloadUrl.replace("https://gateway.test",""),{headers:{}});
 assert.equal(download.status,200);assert.equal(download.response.headers.get("content-type"),"application/pdf");
 const bytes=new Uint8Array(await download.response.arrayBuffer());assert.equal(new TextDecoder().decode(bytes.slice(0,5)),"%PDF-");const signedPdf=await PDFDocument.load(bytes);assert.equal(signedPdf.getPageCount(),3,"source page plus signature and audit pages");
 const second=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"External Signer",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(second.status,410);
});
test("valid email and exact document ownership are required; another document cannot be delivered",async()=>{
 const x=setup();
 const badEmail=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"INVOICE",assigneeName:"Signer",assigneeEmail:"not-an-email"}});
 assert.equal(badEmail.status,400);
 const wrongOwner=await x.call("/external-forms/deliveries",{method:"POST",uid:"someone-else",body:{documentId:"doc-001",documentType:"INVOICE",assigneeName:"Signer",assigneeEmail:"signer@example.org"}});
 assert.equal(wrongOwner.status,403);
 const wrongType=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"PURCHASE_ORDER",assigneeName:"Signer",assigneeEmail:"signer@example.org"}});
 assert.equal(wrongType.status,409);
});
test("Tier 3 Delivery Note follows its direct route and can be revoked",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Receiver",assigneeEmail:"receiver@example.org"}});
 assert.equal(created.status,201);assert.equal(created.body.delivery.status,"Sent");assert.equal(x.sent.length,1);
 const id=created.body.delivery.id;
 const revoked=await x.call("/external-forms/deliveries/"+id+"/revoke",{method:"POST"});
 assert.equal(revoked.status,200);assert.equal(revoked.body.delivery.status,"Revoked");
});
test("resend rotates the token and invalidates the previous tracked link",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Receiver",assigneeEmail:"receiver@example.org"}});
 const first=new URL(x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0]);
 const id=created.body.delivery.id;
 const resent=await x.call("/external-forms/deliveries/"+id+"/resend",{method:"POST"});
 assert.equal(resent.status,200);assert.equal(x.sent.length,2);
 const old=await x.call(first.pathname);assert.equal(old.status,401);
 const latest=new URL(x.sent[1].text.match(/https:\/\/gateway\.test[^\s]+/)[0]);
 const open=await x.call(latest.pathname);assert.equal(open.status,200);
});
test("token attempts are rate limited",async()=>{
 const x=setup();
 let last;
 for(let i=0;i<31;i++)last=await x.call("/external-forms/open/"+"a".repeat(32)+"/"+"b".repeat(64));
 assert.equal(last.status,429);
});
test("reminders are killed by default and perform no storage lookup",async()=>{
 const x=setup();x.env.EXTERNAL_FORM_REMINDERS_ENABLED="false";
 const {runExternalFormReminders}=await import("../src/externalForms/index.mjs");
 assert.deepEqual(await runExternalFormReminders(x.env,async()=>{}),{checked:0,sent:0});
});
test("signer page has mobile viewport and desktop breakpoint",()=>{
 const page=renderExternalSignerPage("a".repeat(32),"b".repeat(64));
 assert.match(page,/name="viewport"/);assert.match(page,/@media\(min-width:700px\)/);assert.match(page,/canvas/);
});

test("forwarded bearer link is rejected for a different signer and remains usable by the assigned signer",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Assigned Receiver",assigneeEmail:"receiver@example.org"}});
 assert.equal(created.status,201);
 const sentLink=new URL(x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0]);
 const parts=sentLink.pathname.split("/");
 const opened=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4],{headers:{"CF-Connecting-IP":"198.51.100.44"}});
 assert.equal(opened.status,200);
 const forwarded=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",headers:{"CF-Connecting-IP":"198.51.100.44"},body:{fullName:"Forwarded Recipient",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(forwarded.status,400);assert.equal(x.archived.length,0);
 const assigned=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"Assigned Receiver",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(assigned.status,200);assert.equal(x.archived.length,1);
});

test("expired signer link is rejected and expiry is appended to the audit trail",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Assigned Receiver",assigneeEmail:"receiver@example.org"}});
 assert.equal(created.status,201);
 const sentLink=new URL(x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0]),parts=sentLink.pathname.split("/");
 const entry=[...x.binding.values.entries()].find(([key])=>key.startsWith("delivery:"));
 x.binding.values.set(entry[0],{...entry[1],closingDate:"2020-01-01"});
 const open=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4]);
 assert.equal(open.status,410);
 const stored=x.binding.values.get(entry[0]);
 assert.equal(stored.status,"Expired");assert.equal(stored.auditEvents.at(-1).action,"EXPIRED");
});

test("a delivery is a single document and single named signer contract and rejects recipient arrays",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const multiple=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",signers:[{name:"Signer One",email:"one@example.org"},{name:"Signer Two",email:"two@example.org"}]}});
 assert.equal(multiple.status,400);
 assert.equal([...x.binding.values.keys()].filter(key=>key.startsWith("delivery:")).length,0);
 const one=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Signer One",assigneeEmail:"one@example.org"}});
 assert.equal(one.status,201);
 const record=[...x.binding.values.entries()].find(([key])=>key.startsWith("delivery:"))[1];
 assert.equal(record.documentId,"doc-001");assert.equal(record.assigneeName,"Signer One");assert.equal(record.assigneeEmail,"one@example.org");assert.equal(Object.hasOwn(record,"signers"),false);
});

test("external signature module is isolated from the existing internal signing implementation",async()=>{
 const source=await readFile(new URL("../src/externalForms/index.mjs",import.meta.url),"utf8");
 const signer=await readFile(new URL("../src/externalForms/signerPage.mjs",import.meta.url),"utf8");
 assert.match(source,/from "\.\/signerPage\.mjs"/);
 assert.doesNotMatch(source,/from ["'][^"']*(?:internal)?sign(?:ature|ing)[^"']*["']/i);
 assert.match(signer,/canvas/);assert.match(signer,/pointerdown/);
});

test("completed invitations cannot be replayed while the separately issued signed-copy link remains usable",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Assigned Receiver",assigneeEmail:"receiver@example.org"}});
 assert.equal(created.status,201);
 const sentLink=new URL(x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0]);
 const parts=sentLink.pathname.split("/");
 const opened=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4]);
 assert.equal(opened.status,200);
 const completed=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"Assigned Receiver",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(completed.status,200);
 for(const path of [
  "/external-forms/open/"+parts[3]+"/"+parts[4],
  "/external-forms/sign/"+parts[3]+"/"+parts[4],
 ]) {
  const replay=await x.call(path);
  assert.equal(replay.status,410);
 }
 const repeatSubmit=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"Assigned Receiver",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(repeatSubmit.status,410);
 const wrongDownload=await x.call("/external-forms/download/"+parts[3]+"/"+parts[4]);
 assert.equal(wrongDownload.status,410);
 const validDownload=await x.call(completed.body.downloadUrl,{headers:{}});
 assert.equal(validDownload.status,200);
 assert.equal(validDownload.response.headers.get("content-type"),"application/pdf");
 assert.equal(x.archived.length,1);
 assert.equal(x.notified.length,1);
});
 d53/l2-external-signature-contracts

 fix/external-form-sign-token-validation-20261222


test("external signer must accept the declaration before a signature can be archived",async()=>{
 const x=setup({type:"DELIVERY_NOTE"});
 const created=await x.call("/external-forms/deliveries",{method:"POST",body:{documentId:"doc-001",documentType:"DELIVERY_NOTE",assigneeName:"Assigned Receiver",assigneeEmail:"receiver@example.org"}});
 assert.equal(created.status,201);
 const link=new URL(x.sent[0].text.match(/https:\/\/gateway\.test[^\s]+/)[0]),parts=link.pathname.split("/");
 const opened=await x.call("/external-forms/open/"+parts[3]+"/"+parts[4]);
 assert.equal(opened.status,200);
 const declined=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"Assigned Receiver",declarationAccepted:false,signatureDataUrl:png}});
 assert.equal(declined.status,400);
 assert.equal(declined.body.error,"Assigned full name, declaration and drawn signature are required.");
 assert.equal(x.archived.length,0);
 assert.equal(x.notified.length,0);
 const accepted=await x.call("/external-forms/submit/"+parts[3]+"/"+parts[4],{method:"POST",body:{fullName:"Assigned Receiver",declarationAccepted:true,signatureDataUrl:png}});
 assert.equal(accepted.status,200);
 assert.equal(x.archived.length,1);
});
 feat/external-form-delivery-20261221
 feat/external-form-delivery-20261221
