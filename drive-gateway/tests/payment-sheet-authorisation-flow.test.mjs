import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {createPaymentSheetService,createPaymentSheetSelectedAuthorityVerifier,assertPaymentSheetAuthoriserMatchesSelectedAuthority,sha256Hex,createFinancePaymentPdf,encryptPaymentParticulars,PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT} from "../src/paymentSheet.mjs";
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";
import {PDFDocument} from "pdf-lib";

const REQUESTER_CHECK_DECLARATION={accepted:true,version:"IRPA-PAYMENT-SHEET-REQUESTER-CHECK-1.0",text:"I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation."};
const REQUESTER_CHECKED_BY="IRPA Executive Director";



test("Payment Sheet ED authority follows the selected UID-bound Employee authority, not a co-held Board Member profile",async()=>{
 const user={uid:"dual-role-uid",email:"dual@example.test",emailVerified:true};
 const requestFor=sessionId=>new Request("https://gateway.test/api/payment-sheets/authorisation-tasks",{headers:{"x-irpa-access-session":sessionId}});
 const employeeAuthority={verified:true,current:true,authorityRole:"Executive Director",authoritySourceCollection:"employees",authoritySourceRecordId:"employee-record-1"};
 const memberAuthority={verified:true,current:true,authorityRole:"Board Member",authoritySourceCollection:"members",authoritySourceRecordId:"member-record-1"};
 const readSession=async(uid,sessionId)=>({uid,sessionId,authorityRole:sessionId==="board-session"?"Board Member":"Executive Director"});
 const verifier=createPaymentSheetSelectedAuthorityVerifier({readSession,verifyAuthority:async(_actor,role)=>role==="Board Member"?memberAuthority:employeeAuthority});
 await assert.rejects(()=>verifier({user,request:requestFor("board-session")}),error=>error.code==="PAYMENT_SHEET_SELECTED_EMPLOYEE_AUTHORITY_REQUIRED","the selected Board Member capacity must not be upgraded to the co-held ED Employee appointment");
 const selected=await verifier({user,request:requestFor("executive-session")});
 assert.equal(selected.session.uid,user.uid);
 assert.equal(selected.session.authorityRole,"Executive Director");
 assert.equal(selected.authority.authoritySourceCollection,"employees");
 assert.equal(selected.authority.authoritySourceRecordId,"employee-record-1");
});



test("selected Employee capacity must be the exact ED office-holder or delegated appointment resolved for payment",()=>{
 assert.throws(()=>assertPaymentSheetAuthoriserMatchesSelectedAuthority({authorityRole:"Finance Manager"},{capacity:"OFFICE_HOLDER",authorityRole:"Executive Director"}),error=>error.code==="ACCESS_AUTHORITY_MISMATCH","an ED who also holds a Finance appointment cannot use ED payment access while Finance Manager is selected");
 assert.equal(assertPaymentSheetAuthoriserMatchesSelectedAuthority({authorityRole:"Executive Director"},{capacity:"OFFICE_HOLDER",authorityRole:"Executive Director"}).capacity,"OFFICE_HOLDER");
 const delegate={capacity:"DELEGATE",authorityRole:"ED Delegate",appointmentTitle:"Programme Officer"};
 assert.equal(assertPaymentSheetAuthoriserMatchesSelectedAuthority({authorityRole:"Programme Officer"},delegate),delegate);
 assert.throws(()=>assertPaymentSheetAuthoriserMatchesSelectedAuthority({authorityRole:"Finance Manager"},delegate),error=>error.code==="ACCESS_AUTHORITY_MISMATCH","a delegate must select the exact Employee appointment covered by the current ED grant");
});

test("Payment Sheet selected authority fails closed for missing, wrong-UID and disallowed sessions",async()=>{
 const user={uid:"ed-uid",email:"ed@example.test",emailVerified:true};
 const employeeAuthority={verified:true,current:true,authorityRole:"Executive Director",authoritySourceCollection:"employees",authoritySourceRecordId:"ed-record"};
 const verifier=createPaymentSheetSelectedAuthorityVerifier({
  readSession:async(uid,id)=>id==="valid"?{uid,sessionId:id,authorityRole:"Executive Director"}:id==="wrong-owner"?{uid:"other-uid",sessionId:id,authorityRole:"Executive Director"}:null,
  verifyAuthority:async()=>employeeAuthority
 });
 await assert.rejects(()=>verifier({user,request:new Request("https://gateway.test/")}),error=>error.code==="ACCESS_AUTHORITY_REQUIRED");
 await assert.rejects(()=>verifier({user,request:new Request("https://gateway.test/",{headers:{"x-irpa-access-session":"missing"}})}),error=>error.code==="ACCESS_AUTHORITY_REQUIRED");
 await assert.rejects(()=>verifier({user,request:new Request("https://gateway.test/",{headers:{"x-irpa-access-session":"wrong-owner"}})}),error=>error.code==="ACCESS_AUTHORITY_REQUIRED");
 await assert.rejects(()=>verifier({user,request:new Request("https://gateway.test/",{headers:{"x-irpa-access-session":"valid"}}),allowedRoles:["Director Internal Oversight"]}),error=>error.code==="ACCESS_AUTHORITY_MISMATCH");
 assert.equal((await verifier({user,request:new Request("https://gateway.test/",{headers:{"x-irpa-access-session":"valid"}})})).authority.authoritySourceRecordId,"ed-record");
});

test("Payment Sheet authorisation and oversight clients forward the selected authority session",()=>{
 const authoriser=readFileSync(new URL("../../src/pages/PaymentSheetAuthorisationInbox.jsx",import.meta.url),"utf8");
 const oversight=readFileSync(new URL("../../src/pages/PaymentSheetOversightPage.jsx",import.meta.url),"utf8");
 assert.ok(authoriser.includes("irpaAccessAuthoritySessionId")&&authoriser.includes("x-irpa-access-session"),"authoriser list, PDF and decision requests carry the selected session");
 assert.ok(oversight.includes("irpaAccessAuthoritySessionId")&&oversight.includes("x-irpa-access-session"),"oversight, source/compiled PDF and comment requests carry the selected session");
});


test("an ED delegate must select their own Employee Register appointment before the ED delegation is considered",async()=>{
 const user={uid:"delegate-uid",email:"delegate@example.test",emailVerified:true};
 const request=new Request("https://gateway.test/api/payment-sheets/authorisation-tasks",{headers:{"x-irpa-access-session":"delegate-session"}});
 const authority={verified:true,current:true,authorityRole:"Programme Officer",authoritySourceCollection:"employees",authoritySourceRecordId:"employee-programme-officer-1"};
 const verifier=createPaymentSheetSelectedAuthorityVerifier({
  readSession:async(uid,sessionId)=>({uid,sessionId,authorityRole:"Programme Officer"}),
  verifyAuthority:async(_actor,role)=>role==="Programme Officer"?authority:null
 });
 const selected=await verifier({user,request});
 assert.equal(selected.session.authorityRole,"Programme Officer");
 assert.equal(selected.authority.authoritySourceRecordId,"employee-programme-officer-1");
 await assert.rejects(()=>verifier({user,request,allowedRoles:["Executive Director","Director Internal Oversight"]}),error=>error.code==="ACCESS_AUTHORITY_MISMATCH");
});

test("Payment Sheet Gateway forwards the request-bound selected authority session to every ED/DIO resolver",()=>{
 const router=readFileSync(new URL("../src/paymentSheetRouter.mjs",import.meta.url),"utf8");
 assert.ok(router.includes("ctx.resolvePaymentSheetAuthoriser(user,request)"),"authorisation task, open, PDF and decision routes provide the original request to the resolver");
 assert.ok(router.includes("requesterDeclaration:body?.requesterDeclaration")&&router.includes("checkedBy:body?.checkedBy"),"the send route forwards the mandatory requester review and checked-by attestations to the Gateway service");
 assert.ok(router.includes("ctx.resolvePaymentOversightAuthority(user,request)"),"oversight summary, source PDF and compiled PDF routes provide the original request to the resolver");
});

test("authoriser selection does not send; only the explicit requester send action delivers the link",async()=>{
 const {meta,service}=await setup();let sends=0;
 const resolution={authorised:true,uid:"ed-1",email:"ed@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-1"};
 await service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:"ed@example.org",reason:"Select the current ED",authoriserResolution:resolution,requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY,sendLink:async()=>{sends++;return{accepted:true};},appUrl:"https://irpa.example.org"});
 assert.equal(sends,0);assert.equal((await meta.get("paymentSheets",ID)).authoriserLinkDeliveryStatus,"NOT_SENT");
 const sent=await service.sendAuthoriserForAuthorization({id:ID,actor:{uid:"requester-1"},signerIds:["row-1"],authoriserResolution:resolution,requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY,sendLink:async message=>{sends++;assert.equal(message.email,"ed@example.org");return{accepted:true};},appUrl:"https://irpa.example.org"});
 assert.equal(sends,1);assert.equal(sent.authoriserLinkDeliveryStatus,"SENT");assert.equal(sent.resend,false);assert.deepEqual((await meta.get("paymentSheets",ID)).authoriserSubmittedSignerIds,["row-1"]);assert.equal((await meta.get("paymentSheets",ID)).signers[1].authoriserNotice.status,"NOT_SENT","unselected signed rows stay with the requester");
 const resent=await service.sendAuthoriserForAuthorization({id:ID,actor:{uid:"requester-1"},signerIds:["row-1"],authoriserResolution:resolution,requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY,sendLink:async message=>{sends++;assert.equal(message.email,"ed@example.org");assert.ok(message.link.includes("emailSignToken=irpa-payment-authoriser."));return{accepted:true};},appUrl:"https://irpa.example.org"});
 assert.equal(sends,2,"the requester may resend the existing authoriser link while the decision is pending");
 assert.equal(resent.resend,true);assert.equal(resent.sendAttempt,2);
 const saved=await meta.get("paymentSheets",ID);assert.equal(saved.authoriserLinkDeliveryStatus,"SENT");assert.equal(saved.authoriserLinkSendAttempts,2);
 assert.ok(saved.audit.some(item=>item.event==="PAYMENT_SHEET_AUTHORISATION_EMAIL_RESENT"));
 await assert.rejects(()=>service.sendAuthoriserForAuthorization({id:ID,actor:{uid:"requester-1"},signerIds:["row-1"],authoriserResolution:resolution,requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY,sendLink:async()=>{throw Object.assign(new Error("SMTP unavailable"),{code:"SMTP_TEMPORARY_FAILURE"});},appUrl:"https://irpa.example.org"}),error=>error.code==="PAYMENT_SHEET_AUTHORISER_DELIVERY_FAILED");
 const afterFailedResend=await meta.get("paymentSheets",ID);
 assert.equal(afterFailedResend.authoriserLinkDeliveryStatus,"SENT","a failed reminder must not invalidate the previously delivered authoriser link");
 assert.equal(afterFailedResend.authoriserLinkFailureCode,"SMTP_TEMPORARY_FAILURE");
 assert.ok(afterFailedResend.audit.some(item=>item.event==="PAYMENT_SHEET_AUTHORISATION_EMAIL_RESEND_FAILED"));
});
test("requester review declaration and checked-by particulars are mandatory before authorisation dispatch",async()=>{
 const {meta,service}=await setup();let sends=0;
 const resolution={authorised:true,uid:"ed-1",email:"ed@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-1"};
 await service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:"ed@example.org",reason:"Select the current ED",authoriserResolution:resolution,sendLink:async()=>({accepted:true}),appUrl:"https://irpa.example.org"});
 const send=overrides=>service.sendAuthoriserForAuthorization({id:ID,actor:{uid:"requester-1"},signerIds:["row-1"],authoriserResolution:resolution,sendLink:async()=>{sends++;return{accepted:true};},appUrl:"https://irpa.example.org",...overrides});
 await assert.rejects(()=>send(),error=>error.code==="PAYMENT_SHEET_REQUESTER_CHECK_REQUIRED");
 await assert.rejects(()=>send({requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:"AB"}),error=>error.code==="PAYMENT_SHEET_CHECKED_BY_REQUIRED");
 assert.equal(sends,0,"no authoriser email is sent before a complete requester review declaration");
 const sent=await send({requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY});
 assert.equal(sent.authoriserLinkDeliveryStatus,"SENT");
 const saved=await meta.get("paymentSheets",ID);
 assert.deepEqual(saved.requesterCheckDeclaration.signerIds,["row-1"]);
 assert.equal(saved.requesterCheckDeclaration.actorUid,"requester-1");
 assert.equal(saved.requesterCheckDeclaration.checkedBy,REQUESTER_CHECKED_BY);
 assert.ok(saved.audit.some(event=>event.event==="PAYMENT_SHEET_REQUESTER_CHECK_DECLARATION_ACCEPTED"&&event.actorUid==="requester-1"&&event.checkedBy===REQUESTER_CHECKED_BY));
});

test("authoriser receives complete signed payment documents and payment particulars after declaration",async()=>{
 const {service}=await setup(),result=await service.authorisationDocumentPdf({id:ID,actor:{uid:"ed-1",email:"ed@example.org"},authority});
 assert.match(await sha256Hex(result.bytes),/^[a-f0-9]{64}$/);
 const pdf=await PDFDocument.load(result.bytes);assert.equal(pdf.getPageCount(),7,"requester identity and pending authoriser signature placement appendices follow the signed payee documents");
 const {service:undeclared}=await setup(record({authoriserAccessDeclaration:null}));
 await assert.rejects(()=>undeclared.authorisationDocumentPdf({id:ID,actor:{uid:"ed-1",email:"ed@example.org"},authority}),error=>error.code==="PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
});

test("per-row authoriser notice resend service is retired; explicit sheet send is the only delivery action",async()=>{
 const {service}=await setup();
 assert.equal(typeof service.retryAuthoriserNotice,"undefined");
});

test("Gateway authoriser PDF endpoint requires the authenticated current authority",async()=>{
 const {meta,storage}=await setup(),ctx={firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,corsHeaders:()=>({})};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/document.pdf",{headers:{Authorization:"Bearer signed-in"}}),ctx);
 assert.equal(response.status,200);assert.equal(response.headers.get("content-type"),"application/pdf");assert.match(response.headers.get("access-control-expose-headers")||"",/x-document-sha256/i);
 const pdf=await PDFDocument.load(new Uint8Array(await response.arrayBuffer()));assert.equal(pdf.getPageCount(),7,"requester and pending authoriser reference pages are appended after the signed payee pages");
});

test("legacy per-row authoriser notice resend route is retired",async()=>{
 const {meta,storage}=await setup();
 const ctx={firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"requester-1",email:"requester@example.org",emailVerified:true}),verifyFreshEmail:async user=>user,corsHeaders:()=>({})};
 const url="https://gateway.test/api/payment-sheets/"+ID+"/authoriser/notices/row-1/resend";
 const response=await handlePaymentSheetRoute(new Request(url,{method:"POST",headers:{Authorization:"Bearer requester","content-type":"application/json"},body:"{}"}),ctx);
 assert.equal(response,null,"the legacy per-row notice route is no longer registered; only explicit requester SEND FOR AUTHORIZATION can deliver the link");
});


const ID="PAY-AUTH-TEST-12345678";
const HASH="a".repeat(64);
const DRAWN_SIGNATURE_DATA_URL="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const DRAWN_SIGNATURE={type:"drawn",value:DRAWN_SIGNATURE_DATA_URL};
const authority={uid:"ed-1",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-1",delegationId:null,displayName:"Test Executive Director",appointmentTitle:"Executive Director"};
async function installRequesterSignatureProfile(meta,uid,email){
 const bytes=Uint8Array.from(atob(DRAWN_SIGNATURE_DATA_URL.slice("data:image/png;base64,".length)),character=>character.charCodeAt(0));
 await meta.create("signatureProfiles",uid,{uid,email,status:"Active",signatureUrl:DRAWN_SIGNATURE_DATA_URL,signatureSha256:await sha256Hex(bytes)});
}
function record(overrides={}){
 return {
  id:ID,documentType:"PAYMENT_SHEET",requesterUid:"requester-1",documentOwnerUid:"requester-1",authoriserEmail:"ed@example.org",authoriserStatus:"ASSIGNED",authoriserRoutingVersion:2,authoriserSubmittedSignerIds:["row-1","row-2"],authoriserLinkDeliveryStatus:"SENT",authoriserUid:"ed-1",authoriserAccessDeclaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:"ed-1",acceptedAt:"2026-12-27T08:30:00.000Z"},
  title:"Field activity allowance",period:"December 2026",status:"IN_PROGRESS",designatedFinanceOffice:"Finance",confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0"},audit:[],
  signers:[
   {signerId:"row-1",signerName:"Signer One",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,signedStorageId:"signed-one",signedHash:HASH,signedAt:"2026-12-27T08:00:00.000Z",authoriserNotice:{status:"SENT",attempts:1,authoriserUid:"ed-1",authoriserEmail:"ed@example.org"}},
   {signerId:"row-2",signerName:"Signer Two",email:"two@example.org",status:"SIGNED",confirmed:true,flagged:false,signedStorageId:"signed-two",signedHash:"b".repeat(64),signedAt:"2026-12-27T08:05:00.000Z",authoriserNotice:{status:"SENT",attempts:1,authoriserUid:"ed-1",authoriserEmail:"ed@example.org"}}
  ],
  ...overrides
 };
}
async function setup(data=record(),options={}){
 const meta=memoryMeta(),storage=memoryStorage();
 const signatureBytes=Uint8Array.from(atob(DRAWN_SIGNATURE_DATA_URL.slice("data:image/png;base64,".length)),character=>character.charCodeAt(0));
 await meta.create("signatureProfiles","ed-1",{uid:"ed-1",email:"ed@example.org",status:"Active",signatureUrl:DRAWN_SIGNATURE_DATA_URL,signatureSha256:await sha256Hex(signatureBytes)});
 await meta.create("signatureProfiles","alternate-1",{uid:"alternate-1",email:"alternate@example.org",status:"Active",signatureUrl:DRAWN_SIGNATURE_DATA_URL,signatureSha256:await sha256Hex(signatureBytes)});
 const requesterSignatureBytes=Uint8Array.from(atob(DRAWN_SIGNATURE_DATA_URL.slice("data:image/png;base64,".length)),character=>character.charCodeAt(0));
 const requesterSignature=await storage.put({path:"payment-sheets/"+ID+"/requester/requester-signature.png",bytes:requesterSignatureBytes,contentType:"image/png"});
 data.requesterIdentity={uid:String(data.requesterUid||"requester-1"),email:String(data.requesterEmail||"requester@example.org"),name:"Test Payment Requester",title:"Finance Personnel",sourceCollection:"employees",signatureProfileUid:String(data.requesterUid||"requester-1"),signatureStorageId:requesterSignature.id,signatureHash:await sha256Hex(requesterSignatureBytes),signatureType:"SAVED_PROFILE",recordedAt:"2026-12-27T07:30:00.000Z"};
 const sourcePdf=await PDFDocument.create({updateMetadata:false});sourcePdf.addPage([612,792]);
 const sourceBytes=new Uint8Array(await sourcePdf.save({useObjectStreams:false,updateMetadata:false}));
 const original=await storage.put({path:"payment-sheets/"+ID+"/requester-original.pdf",bytes:sourceBytes,contentType:"application/pdf"});
 data.originalStorageId=original.id;data.originalHash=await sha256Hex(sourceBytes);
 if(Number(data.authoriserRoutingVersion)===2&&data.authoriserLinkDeliveryStatus==="SENT"){
  const submitted=new Set((Array.isArray(data.authoriserSubmittedSignerIds)?data.authoriserSubmittedSignerIds:(data.signers||[]).filter(row=>row.status==="SIGNED").map(row=>row.signerId)).map(String));
  data.authoriserSubmittedSignerIds=[...submitted];
  for(const row of data.signers||[])if(submitted.has(String(row.signerId))&&!row.authoriserNotice){
   row.authoriserNotice={status:"SENT",attempts:1,authoriserUid:String(data.authoriserUid||"ed-1"),authoriserEmail:String(data.authoriserEmail||"ed@example.org")};
  }
 }
 for(const row of data.signers||[]){
  const priorStorageId=row.signedStorageId,priorHash=row.signedHash;
  const signedPdf=await PDFDocument.create({updateMetadata:false});
  signedPdf.addPage([612,792]).drawText("Synthetic signed PDF for "+row.signerId,{x:40,y:740,size:12});
  const bytes=new Uint8Array(await signedPdf.save({useObjectStreams:false,updateMetadata:false}));
  const asset=await storage.put({path:"payment-sheets/"+ID+"/signed-"+row.signerId+".pdf",bytes,contentType:"application/pdf"});
  if(priorStorageId)row.signedStorageId=asset.id;
  if(priorHash===HASH||priorHash==="b".repeat(64))row.signedHash=await sha256Hex(bytes);
  const particularsPdf=await PDFDocument.create({updateMetadata:false});
  particularsPdf.addPage([612,792]).drawText("Synthetic Gateway payment particulars for "+row.signerId,{x:40,y:740,size:12});
  const particularsBytes=new Uint8Array(await particularsPdf.save({useObjectStreams:false,updateMetadata:false}));
  const particularsAsset=await storage.put({path:"payment-sheets/"+ID+"/particulars-"+row.signerId+".pdf",bytes:particularsBytes,contentType:"application/pdf"});
  row.requesterPaymentDetailsStorageId=particularsAsset.id;
  row.requesterPaymentDetailsHash=await sha256Hex(particularsBytes);
  row.signatureField={page:1,x:10,y:20,width:30,height:8};row.nameField={page:1,x:10,y:30,width:30,height:5};row.dateField={page:1,x:45,y:30,width:20,height:5};
  const payload=new TextEncoder().encode(JSON.stringify({type:"typed",value:"Synthetic signature",signerName:row.signerName||"Signer",signedDate:"2026-12-27"}));
  const signature=await storage.put({path:"payment-sheets/"+ID+"/signers/"+row.signerId+"/signature.json",bytes:payload,contentType:"application/json"});
  row.signatureStorageId=signature.id;
 }
 await meta.create("paymentSheets",ID,data);
 const service=createPaymentSheetService({meta,storage,env:options.env||{},resolvePaymentFinanceAuthority:async()=>true,now:options.now||(()=>new Date("2026-12-27T09:00:00.000Z"))});
 return {meta,storage,service};

}
async function freshAuthoriserBearer(meta,tokenSecret="8".repeat(64)){
 const stored=await meta.get("paymentSheets",ID);
 stored.authoriserTokenHash=await sha256Hex(new TextEncoder().encode(tokenSecret));
 stored.authoriserTokenStatus="issued";
 stored.authoriserTokenExpiresAt="2027-01-02T10:00:00.000Z";
 await meta.update("paymentSheets",ID,stored);
 return ID+"."+tokenSecret;
}

test("authoriser decisions are refused until the selected signed-in UID accepts the access-category declaration",async()=>{
 const {service}=await setup(record({authoriserAccessDeclaration:null}));
 await assert.rejects(()=>service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]}),error=>error.code==="PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
});

test("ED office-holder with a PCU Employee Register UID and explicit Firebase UID link can read and authorise",async()=>{
 const data=record({
  authoriserUid:"ed-auth-uid",
  authoriserEmail:"ed@example.org",
  authoriserAccessDeclaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:"ed-auth-uid",acceptedAt:"2026-12-27T08:30:00.000Z"},
  signers:record().signers.map(row=>({...row,authoriserNotice:{status:"SENT",attempts:1,authoriserUid:"ed-auth-uid",authoriserEmail:"ed@example.org"}}))
 });
 const {meta,service}=await setup(data);
 await installRequesterSignatureProfile(meta,"ed-auth-uid","ed@example.org");
 const actor={uid:"ed-auth-uid",email:"ed@example.org",emailVerified:true};
 const officeHolder={...authority,uid:"ed-auth-uid",edUid:"PCU-ED-0001",employeeRegisterUid:"PCU-ED-0001"};
 const pdf=await service.authorisationDocumentPdf({id:ID,actor,authority:officeHolder});
 assert.ok(pdf.bytes.length>0,"the authenticated ED office-holder can retrieve the authorised Payment Sheet copy");
 const result=await service.authoriseRows({id:ID,actor,authority:officeHolder,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-auth-uid",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 assert.equal(result.ok,true);
 const saved=await meta.get("paymentSheets",ID);
 assert.equal(saved.signers[0].authorisation.actorUid,"ed-auth-uid");
 assert.equal(saved.signers[0].authorisation.edUid,"PCU-ED-0001");
 assert.equal(saved.signers[0].authorisation.capacity,"OFFICE_HOLDER");
});

test("ED office-holder fails closed when Employee Register identity does not match the current ED appointment",async()=>{
 const data=record({authoriserUid:"ed-auth-uid",authoriserEmail:"ed@example.org",authoriserAccessDeclaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:"ed-auth-uid",acceptedAt:"2026-12-27T08:30:00.000Z"}});
 const {service}=await setup(data);
 const actor={uid:"ed-auth-uid",email:"ed@example.org",emailVerified:true};
 const wrongOfficeHolder={...authority,uid:"ed-auth-uid",edUid:"PCU-ED-0001",employeeRegisterUid:"PCU-OTHER-0002"};
 await assert.rejects(()=>service.authoriseRows({id:ID,actor,authority:wrongOfficeHolder,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-auth-uid",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]}),error=>error.code==="PAYMENT_SHEET_ED_IDENTITY_MISMATCH");
});

test("authoriser can decide only complete signed rows and records the authority evidence",async()=>{
 const {meta,service}=await setup();
 const result=await service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},
  authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
 });
 assert.equal(result.ok,true);
 assert.equal(result.allDecided,false);
 assert.equal(result.status,"AWAITING_AUTHORISATION");
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.signers[0].status,"AUTHORISED");
 assert.equal(stored.signers[0].authorisation.actorUid,"ed-1");
 assert.equal(stored.signers[0].authorisation.authorityRole,"Executive Director");
 assert.equal(stored.signers[0].authorisation.edUid,"ed-1");
 assert.equal(stored.signers[1].status,"SIGNED");
 assert.equal(stored.audit.at(-1).event,"PAYMENT_SIGNER_AUTHORISED");
});

test("Finance handoff blocks authorised rows without verified requester and authoriser signature references",async()=>{
 for(const missing of ["requester","authoriser"]){
  const {meta,service}=await setup();
  await service.acceptAuthoriserAccessDeclaration({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,declaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT}});
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
  const stored=await meta.get("paymentSheets",ID);
  if(missing==="requester")stored.requesterIdentity=null;
  else stored.signers[0].authorisation.authoriserSignatureStorageId="missing-private-signature-asset";
  await meta.update("paymentSheets",ID,stored);
  const tasks=await service.financeTasks({actor:{uid:"finance-1"}});
  assert.equal(tasks.length,1,missing+" incomplete audit evidence remains visible to Finance as a blocked task");
  assert.equal(tasks[0].readyRows,0,missing+" signature reference must block Finance queue eligibility");
  assert.equal(tasks[0].blockedIdentityReferenceRows,1);
  assert.equal(tasks[0].identityReferenceComplete,false);
  assert.equal(tasks[0].financeHandoffStatus,"BLOCKED_IDENTITY_REFERENCE");
  await assert.rejects(()=>service.financePdf({id:ID,actor:{uid:"finance-1"}}),error=>error.code==="PAYMENT_FINANCE_IDENTITY_REFERENCE_REQUIRED",missing+" signature reference must block Finance PDF/payment handoff");
 }
});

test("Finance payment rows exclude rejected signers while audit appendices retain their decisions",async()=>{
 const {meta,service}=await setup(record({
  signers:[
   {signerId:"row-1",signerName:"Authorised Signer",status:"SIGNED",confirmed:true,flagged:false,signedStorageId:"signed-one",signedHash:HASH,amount:100000,currency:"TZS",paymentMethod:"bank_account"},
   {signerId:"row-2",signerName:"Rejected Signer",status:"SIGNED",confirmed:true,flagged:false,signedStorageId:"signed-two",signedHash:"b".repeat(64),amount:200000,currency:"TZS",paymentMethod:"bank_account"}
  ]
 }));
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[
  {signerId:"row-1",decision:"AUTHORISED"}
 ]});
 const longRejectionReason="Audit reference detail "+Array(85).fill("verified support").join(" ");
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[
  {signerId:"row-2",decision:"REJECTED",reason:longRejectionReason}
 ]});
 const bytes=await service.financePdf({id:ID,actor:{uid:"finance-1"}});
 const stored=await meta.get("paymentSheets",ID);
 const expected=await createFinancePaymentPdf({record:stored,rows:[{...stored.signers[0],particulars:{}}]});
 const expectedPdf=await PDFDocument.load(expected),financePdf=await PDFDocument.load(bytes);
 assert.equal(financePdf.getPageCount(),expectedPdf.getPageCount()+4,"Finance output appends requester, two authoriser decision pages and a continuation for the full comment.");
 assert.equal(stored.signers[0].status,"AUTHORISED");
 assert.equal(stored.signers[1].status,"REJECTED");
 assert.equal(stored.signers[1].authorisation.reason,longRejectionReason,"the complete authoriser comment is retained in decision evidence.");
 assert.equal(stored.signers[1].authorisation.authoriserName,authority.displayName);
 assert.equal(stored.signers[1].authorisation.authoriserTitle,authority.appointmentTitle);
 assert.ok(stored.audit.some(event=>event.event==="PAYMENT_SIGNER_REJECTED"),"the rejected decision remains in the permanent Payment Sheet audit history.");
 assert.equal(stored.signers[1].paymentArchive,undefined,"rejected payee rows never enter Finance payment implementation.");
 assert.notEqual(await sha256Hex(bytes),await sha256Hex(expected),"the Finance artifact contains the identity/signature appendices as separate pages.");
});

test("rejection requires a reason and keeps the other signer row independent",async()=>{
 const {meta,service}=await setup();
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"REJECTED",reason:"  "}]
 }),error=>error.code==="PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
 await service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"REJECTED",reason:"Signature does not match the required declaration."}]
 });
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.signers[0].status,"REJECTED");
 assert.equal(stored.signers[0].rejectionReason,"Signature does not match the required declaration.");
 assert.equal(stored.signers[1].status,"SIGNED");
});

test("a delegate may authorise on a current ED-issued delegation without a hard-coded job-title list",async()=>{
 const {meta,service}=await setup(record({authoriserEmail:"alternate@example.org",authoriserUid:"alternate-1",authoriserSubmittedSignerIds:["row-1","row-2"],authoriserAuthorityRole:"ED Delegate",authoriserDelegationId:"grant-1",authoriserAccessDeclaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:"alternate-1",acceptedAt:"2026-12-27T08:30:00.000Z"},signers:record().signers.map(row=>({...row,authoriserNotice:{...row.authoriserNotice,authoriserUid:"alternate-1",authoriserEmail:"alternate@example.org"}}))}));
 const delegatedAuthority={uid:"alternate-1",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-1",delegationId:"grant-1",displayName:"Test Payment Delegate",appointmentTitle:"Programme Officer"};
 await service.authoriseRows({id:ID,actor:{uid:"alternate-1",email:"alternate@example.org",emailVerified:true},authority:delegatedAuthority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"alternate-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
 });
 const result=await service.authoriseRows({id:ID,actor:{uid:"alternate-1",email:"alternate@example.org",emailVerified:true},authority:delegatedAuthority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"alternate-1",decisions:[{signerId:"row-2",decision:"REJECTED",reason:"Supporting particulars are inconsistent."}]
 });
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(result.status,"PARTIALLY_AUTHORISED");
 assert.equal(stored.signers[0].authorisation.delegationId,"grant-1");
 assert.equal(stored.signers[1].authorisation.authorityRole,"ED Delegate");
 assert.equal(stored.signers[1].rejectionReason,"Supporting particulars are inconsistent.");
});

test("requester self-authorisation is rejected even when the requester claims the ED authority",async()=>{
 const {service}=await setup(record({authoriserUid:"requester-1",authoriserEmail:"requester@example.org"}));
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"requester-1",email:"requester@example.org",emailVerified:true},
  authority:{...authority,uid:"requester-1",edUid:"requester-1"},signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
 }),error=>error.code==="PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");

 const {service:requesterService,authoriserToken}=await setup(record({authoriserUid:"requester-1",authoriserEmail:"requester@example.org"}),{skipAuthoriserOpen:true});
 await assert.rejects(()=>requesterService.openAuthoriser({id:ID,token:authoriserToken,actorUid:"requester-1"}),
  error=>error.code==="PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
});

test("unsigned, flagged, unconfirmed and hashless rows cannot be authorised",async()=>{
 for(const changes of [
  {status:"SENT"},
  {flagged:true},
  {confirmed:false},
  {signedStorageId:null},
  {signedHash:"invalid"}
 ]){
  const rows=record();rows.signers[0]={...rows.signers[0],...changes};
  const {service}=await setup(rows);
  await assert.rejects(()=>service.authoriseRows({   id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
   signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
   decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
  }),error=>error.code==="PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
 }
});

test("authorisation fails closed when a stored signer PDF hash no longer matches",async()=>{
 const {service,storage,meta}=await setup();
 const current=await meta.get("paymentSheets",ID);
 const stored=current.signers[0].signedStorageId;
 const original=storage.objs.get(stored);
 original.bytes=new TextEncoder().encode("%PDF-1.4\\nTAMPERED\\n%%EOF");
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
 }),error=>error.code==="PAYMENT_SHEET_SIGNED_DOCUMENT_HASH_MISMATCH");
 const after=await meta.get("paymentSheets",ID);
 assert.equal(after.signers[0].status,"SIGNED");
});

test("structured Payment Sheets cannot be marked PAID or interpreted as payment execution",async()=>{
 const {service}=await setup();
 await assert.rejects(()=>service.markPaid({
  id:ID,signerId:"row-1",actor:{uid:"requester-1",email:"requester@example.org",emailVerified:true},idempotencyKey:"paid-key"
 }),error=>error.code==="PAYMENT_SHEET_NO_PAYMENT_EXECUTION");
});

test("the new authorisation operation rejects pre-Stage-2 PDF/masking records",async()=>{
 const legacy=record();delete legacy.confidentialityDeclaration;
 const {service}=await setup(legacy);
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]
 }),error=>error.code==="PAYMENT_SHEET_STAGE2_RECORD_REQUIRED");
});

test("duplicate rows and already-decided rows cannot be processed twice",async()=>{
 const {service}=await setup();
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"AUTHORISED"},{signerId:"row-1",decision:"REJECTED",reason:"duplicate"}]
 }),error=>error.code==="PAYMENT_SHEET_ONE_ROW_AT_A_TIME");
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 await assert.rejects(()=>service.authoriseRows({  id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,
  signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",
  decisions:[{signerId:"row-1",decision:"REJECTED",reason:"second decision"}]
 }),error=>error.code==="PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
});

test("Gateway authorisation uses only the authenticated UID's active saved Signature Profile",async()=>{
 const {meta,storage}=await setup();
 await meta.update("signatureProfiles","ed-1",{uid:"other-user",email:"ed@example.org",status:"Active"});
 const ctx={firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),verifyFreshEmail:async user=>user,resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,corsHeaders:()=>({})};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})}),ctx);
 assert.equal(response.status,403);assert.equal((await response.json()).code,"PAYMENT_SHEET_SIGNATURE_PROFILE_REQUIRED");assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"SIGNED");
});
test("the Gateway exposes pending per-row authorisation tasks only to a current resolved authoriser",async()=>{
 const {meta,storage}=await setup();
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user.uid==="ed-1"?authority:null,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks"),ctx);
 assert.equal(response.status,200);
 const payload=await response.json();
 assert.equal(payload.ok,true);
 assert.equal(payload.tasks.length,1);
 assert.equal(payload.tasks[0].id,ID,JSON.stringify({expected:ID,actual:payload.tasks[0],all:payload.tasks}));
 assert.deepEqual(payload.tasks[0].rows.map(row=>row.signerId),["row-1","row-2"]);
});

test("the signed-in selected UID is accepted from the live authority resolver without a hard-coded role label",async()=>{
 const {meta,storage}=await setup();
 const resolved={...authority,authorityRole:"Current authority record"};
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?resolved:null,
  corsHeaders:()=>({})
 };
 const inbox=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks"),ctx);
 assert.equal(inbox.status,200,"the live Employee Register/delegation resolver is authoritative; role labels are not hard-coded in the route");
 const decision=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},
  body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:{type:"drawn",value:"data:image/png;base64,not-trusted"}})
 }),ctx);
 assert.equal(decision.status,200);
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"AUTHORISED");
});

test("the authorisation inbox denies accounts with no resolved ED or delegated authority",async()=>{
 const {meta,storage}=await setup();
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"dio-1",email:"dio@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async()=>null,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks"),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
});

test("the Gateway authorisation route requires a signed-in selected current authoriser and rejects bearer access",async()=>{
 const {meta,storage}=await setup();
 const ctxFor=user=>({
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>user,
  verifyFreshEmail:async value=>value,
  resolvePaymentSheetAuthoriser:async value=>value?.uid==="ed-1"?authority:null,
  corsHeaders:()=>({})
 });
 const legacy=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:ID+"."+"9".repeat(64)})
 }),ctxFor(null));
 assert.equal(legacy.status,401,"the former bearer authoriser POST route is refused without sign-in");
  const legacySignedIn=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open",{
   method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},body:JSON.stringify({token:ID+"."+"9".repeat(64)})
  }),ctxFor({uid:"ed-1",email:"ed@example.org",emailVerified:true}));
  assert.equal(legacySignedIn.status,405,"a signed-in account still cannot use the former bearer authoriser POST route");
 const anonymous=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctxFor(null));
 assert.equal(anonymous.status,401);
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"SIGNED");
 const wrong=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctxFor({uid:"other-user",email:"other@example.org",emailVerified:true}));
 assert.equal(wrong.status,403);
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"SIGNED");
 const accepted=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctxFor({uid:"ed-1",email:"ed@example.org",emailVerified:true}));
 assert.equal(accepted.status,200);
 assert.equal((await accepted.json()).ok,true);
});

test("the Gateway requires sign-in before opening the complete signed document and deciding; forwarded links expose nothing",async()=>{
 const {meta,storage}=await setup();
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async request=>request.headers.get("x-test-uid")==="ed-1"?{uid:"ed-1",email:"ed@example.org",emailVerified:true}:null,
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,
  corsHeaders:()=>({})
 };
 const anonymousOpen=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open"),ctx);
 assert.equal(anonymousOpen.status,401,"a forwarded document link cannot expose the sheet before sign-in");
 const opened=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open",{headers:{"x-test-uid":"ed-1"}}),ctx);
 assert.equal(opened.status,200,"the authenticated assigned ED returns to the same document");
 const task=(await opened.json()).task;
 assert.equal(task.id,ID);
 assert.equal(task.rows.length,2);
 const anonymousPdf=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/document.pdf"),ctx);
 assert.equal(anonymousPdf.status,401,"the complete signed document remains private until login");
 const fullPdf=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/document.pdf",{headers:{"x-test-uid":"ed-1"}}),ctx);
 assert.equal(fullPdf.status,200);
 assert.equal(fullPdf.headers.get("content-type"),"application/pdf");
 const pdf=await PDFDocument.load(new Uint8Array(await fullPdf.arrayBuffer()));
 assert.equal(pdf.getPageCount(),7,"structured Payment Sheet review PDF includes the requester and pending authoriser reference pages");
 const anonymousDecision=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctx);
 assert.equal(anonymousDecision.status,401,"the document link alone cannot authorise a payment row");
 const decision=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","x-test-uid":"ed-1"},
  body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctx);
 assert.equal(decision.status,200);
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"AUTHORISED");
 assert.equal((await meta.get("paymentSheets",ID)).signers[1].status,"SIGNED");
});

test("the Gateway rejects signed-in requester self-authorisation even if the requester resolves as ED",async()=>{
 const {meta,storage}=await setup(record({requesterUid:"ed-1",documentOwnerUid:"ed-1",authoriserUid:"ed-1"}));
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async()=>({...authority,uid:"ed-1"}),
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","Authorization":"Bearer synthetic-id-token"},
  body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"SIGNED");
});

test("the Gateway rejects requester self-authorisation even with a valid authenticated ED session",async()=>{
 const {meta,storage}=await setup(record({requesterUid:"ed-1",documentOwnerUid:"ed-1",authoriserUid:"ed-1"}));
 const ctx={
  firestore:meta,storage,
  authenticate:async request=>request.headers.get("x-test-uid")==="ed-1"?{uid:"ed-1",email:"ed@example.org",emailVerified:true}:null,
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{
  method:"POST",headers:{"content-type":"application/json","x-test-uid":"ed-1"},
  body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1"})
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
 assert.equal((await meta.get("paymentSheets",ID)).signers[0].status,"SIGNED");
});

test("active registered Executive Director and Internal Oversight roles may create structured Payment Sheets",async()=>{
 const declarationText="I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.";
 for(const role of [
  "Executive Director",
  "Directorate of Internal Oversight",
  "Internal Oversight Personnel",
  "Director of Internal Oversight"
 ]){
  const meta=memoryMeta(),storage=memoryStorage();
  const ctx={
   firestore:meta,storage,
   authenticate:async()=>({uid:"oversight-user",email:"oversight@example.org",emailVerified:true}),
   verifyFreshEmail:async user=>user,
   resolvePaymentSheetRequester:async()=>({active:true,role,sourceCollection:"employees",displayName:"Synthetic Oversight Requester",appointmentTitle:role}),
   resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").toLowerCase()==="delegate@example.org"?{authorised:true,status:"ASSIGNED",uid:"delegate-uid",email:"delegate@example.org",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
   paymentSheetActualDataGate:async()=>false,
   corsHeaders:()=>({})
  };
  await installRequesterSignatureProfile(meta,"oversight-user","oversight@example.org");
  const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({
    documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"oversight-user",authoriserEmail:"delegate@example.org",
    title:"Field allowance",period:"December 2026",
    ownerCollectionEmail:"oversight@example.org",ownerCollectionEmailConfirmation:"oversight@example.org",
    paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:declarationText,acceptedAt:"2026-12-28T00:00:00.000Z",actorUid:"oversight-user"},
    signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]
   })
  }),ctx);
  assert.equal(response.status,201,role);
  const created=await response.json();
  assert.equal(created.ok,true,role);
  const stored=await meta.get("paymentSheets",created.id);
  assert.equal(stored.requesterUid,"oversight-user",role);
  assert.equal(stored.requesterRole,role,role);
  assert.equal(stored.requesterRegisterCollection,"employees",role);
  assert.equal(stored.requesterIdentity.name,"Synthetic Oversight Requester",role);
  assert.equal(stored.requesterIdentity.title,role,role);
  assert.equal(stored.status,"PREPARED",role);
 }
});

test("Executive Director and DIO aliases cannot use the legacy PDF preparation endpoint",async()=>{
 for(const role of ["Executive Director","Directorate of Internal Oversight","Internal Oversight Personnel","Director of Internal Oversight"]){
  const ctx={
   authenticate:async()=>({uid:"oversight-user",email:"oversight@example.org",emailVerified:true}),
   resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees"}),
   resolvePaymentOversightAuthority:async()=>null,
   corsHeaders:()=>({})
  };
  const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:""}),ctx);
  assert.equal(response.status,410,role);
  assert.equal((await response.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED",role);
 }
});


test("requester and authoriser retain signed-sheet access indefinitely; authoriser is read-only after decisions",async()=>{
 let clock=new Date("2027-01-01T09:00:00.000Z");
 const {meta,storage,service}=await setup(record({
  signers:[{signerId:"row-1",signerName:"Temporary Access Signer",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:100000,currency:"TZS",paymentMethod:"bank_account",signedStorageId:"signed-one",signedHash:HASH}]
 }),{now:()=>new Date(clock)});
 const decision=await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 assert.equal(decision.allDecided,true);
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.requesterAccessExpiresAt,undefined,"new decisions do not set a requester access deadline");
 assert.equal(stored.authoriserAccessExpiresAt,undefined,"new decisions do not create an authoriser viewing deadline");
 assert.equal(stored.audit.some(event=>event.event==="PAYMENT_SHEET_AUTHORISER_ACCESS_EXPIRY_SET"),false,"no authoriser cutoff audit event is created");
 assert.ok(stored.signers[0].paymentArchive.storageId);
 const requester={uid:"requester-1"};
 const authoriser={uid:"ed-1",email:"ed@example.org"};
 await service.requesterOverview({id:ID,actor:requester});
 await service.requesterSignedDocument({id:ID,signerId:"row-1",actor:requester});
 await service.requesterPaymentDetailsDocument({id:ID,signerId:"row-1",actor:requester});
 const authoriserView=await service.authorisationDocument({id:ID,actor:authoriser,authority});
 assert.equal(authoriserView.task.readOnly,true);
 const routeContext={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async()=>authority,
  clock:()=>clock,
  corsHeaders:()=>({})
 };
 const authoriserTasksResponse=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks",{headers:{Authorization:"Bearer ed"}}),routeContext);
 assert.equal(authoriserTasksResponse.status,200);
 const authoriserTasks=await authoriserTasksResponse.json();
 assert.equal(authoriserTasks.tasks.length,1);
 assert.equal(authoriserTasks.tasks[0].rows[0].canDecide,false);
 assert.equal(authoriserTasks.tasks[0].temporaryAccessExpiresAt,null);
 assert.equal(authoriserView.task.rows[0].decision,"AUTHORISED");
 const authoriserPdf=await service.authorisationDocumentPdf({id:ID,actor:authoriser,authority});
 assert.ok(authoriserPdf.bytes.length>5);
 clock=new Date("2037-01-04T09:00:00.001Z");
 const retainedTaskResponse=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks",{headers:{Authorization:"Bearer ed"}}),routeContext);
 assert.equal(retainedTaskResponse.status,200);
 const retainedTasks=(await retainedTaskResponse.json()).tasks;
 assert.equal(retainedTasks.length,1,"decided authoriser records remain available indefinitely");
 assert.equal(retainedTasks[0].temporaryAccessExpiresAt,null);
 assert.equal(retainedTasks[0].rows[0].canDecide,false,"a recorded decision is read-only");
 const requesterTasksAfterWindow=await service.requesterTasks({actor:requester});
 assert.equal(requesterTasksAfterWindow.length,1,"the authenticated requester retains the signed row after the former cutoff");
 assert.equal(requesterTasksAfterWindow[0].requesterAccessExpiresAt,null);
 await service.requesterOverview({id:ID,actor:requester});
 await service.getFullSheetAsset({id:ID,user:{uid:"requester-1"},asset:"compiled"});
 await service.requesterSignedDocument({id:ID,signerId:"row-1",actor:requester});
 await service.requesterPaymentDetailsDocument({id:ID,signerId:"row-1",actor:requester});
 const authoriserViewAfterFormerCutoff=await service.authorisationDocument({id:ID,actor:authoriser,authority});
 assert.equal(authoriserViewAfterFormerCutoff.task.readOnly,true);
 assert.ok(authoriserViewAfterFormerCutoff.task.rows.every(row=>row.canDecide===false));
 const authoriserPdfAfterFormerCutoff=await service.authorisationDocumentPdf({id:ID,actor:authoriser,authority});
 assert.ok(authoriserPdfAfterFormerCutoff.bytes.length>5);
 await assert.rejects(()=>service.authoriseRows({id:ID,actor:authoriser,authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"REJECTED",reason:"Second decision must be refused."}]}),error=>error.code==="PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
 const financeTasks=await service.financeTasks({actor:{uid:"finance-1"}});
 assert.equal(financeTasks.length,1);
 assert.equal(financeTasks[0].readyRows,1);
 const financePdf=await service.financePdf({id:ID,actor:{uid:"finance-1"}});
 assert.ok(financePdf.length>5);
 const retained=await meta.get("paymentSheets",ID);
 assert.ok(await storage.get(retained.signers[0].paymentArchive.storageId));
 assert.ok(retained.audit.some(event=>event.event==="PAYMENT_SHEET_FINANCE_ARCHIVE_ROUTED"));
 assert.equal(retained.audit.some(event=>event.event==="PAYMENT_SHEET_AUTHORISER_ACCESS_EXPIRY_SET"),false);
});

test("Finance inbox tracks only Gateway-authorised archived rows and does not reveal payee particulars",async()=>{
 const {meta,service}=await setup(record({
  signers:[
   {signerId:"row-1",signerName:"Authorised Signer",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:100000,currency:"TZS",paymentMethod:"bank_account",signedStorageId:"signed-one",signedHash:HASH},
   {signerId:"row-2",signerName:"Pending Signer",email:"two@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:200000,currency:"TZS",paymentMethod:"bank_account",signedStorageId:"signed-two",signedHash:"b".repeat(64)}
  ]
 }));
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const tasks=await service.financeTasks({actor:{uid:"finance-1"}});
 assert.equal(tasks.length,1);
 assert.equal(tasks[0].id,ID);
 assert.equal(tasks[0].authorisedRows,1);
 assert.equal(tasks[0].readyRows,1);
 assert.equal(tasks[0].awaitingMobileVerificationRows,0);
 assert.equal(tasks[0].totalAuthorisedAmount,100000);
 assert.equal(tasks[0].totalReadyAmount,100000);
 assert.equal(tasks[0].financeHandoffStatus,"READY_FOR_PAYMENT");
 assert.equal(tasks[0].destinationOffice,"Finance");
 assert.equal(tasks[0].destinationQueue,"AUTHORISED_PAYMENT_SHEETS");
 assert.equal(Object.hasOwn(tasks[0],"signers"),false);
 assert.equal(Object.hasOwn(tasks[0],"requesterEmail"),false);
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.signers[0].paymentArchive.destinationOffice,"Finance");
 assert.equal(stored.signers[0].paymentArchive.destinationQueue,"AUTHORISED_PAYMENT_SHEETS");
 assert.equal(stored.audit.some(event=>event.event==="PAYMENT_SHEET_FINANCE_ARCHIVE_ROUTED"&&event.signerId==="row-1"),true);
});

test("authorised mobile-money row is tracked but held until requester verifies name and number",async()=>{
 const encryptionSecret=Buffer.alloc(32,11).toString("base64url");
 const {meta,service}=await setup(record({
  signers:[{signerId:"row-1",signerName:"Mobile Payee",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:75000,currency:"TZS",paymentMethod:"mobile_money",mobileNumberVerified:false,signedStorageId:"signed-one",signedHash:HASH}]
 }),{env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:encryptionSecret}});
 const stored=await meta.get("paymentSheets",ID);
 stored.signers[0].particularsCiphertext=await encryptPaymentParticulars({paymentMethod:"mobile_money",provider:"Synthetic Mobile",mobileNumber:"255700000001",registeredName:"Mobile Payee"},{secret:encryptionSecret,envelopeId:ID,signerId:"row-1"});
 await meta.update("paymentSheets",ID,stored);
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 let tasks=await service.financeTasks({actor:{uid:"finance-1"}});
 assert.equal(tasks[0].authorisedRows,1);
 assert.equal(tasks[0].readyRows,0);
 assert.equal(tasks[0].awaitingMobileVerificationRows,1);
 assert.equal(tasks[0].financeHandoffStatus,"AWAITING_MOBILE_VERIFICATION");
 await assert.rejects(()=>service.financePdf({id:ID,actor:{uid:"finance-1"}}),error=>error.code==="PAYMENT_FINANCE_NO_READY_ROWS");
 const verified=await service.verifyMobile({id:ID,signerId:"row-1",actor:{uid:"requester-1"},numberMatched:true,registeredNameMatched:true});
 assert.equal(verified.financeHandoffStatus,"READY_FOR_PAYMENT");
 tasks=await service.financeTasks({actor:{uid:"finance-1"}});
 assert.equal(tasks[0].readyRows,1);
 assert.equal(tasks[0].financeHandoffStatus,"READY_FOR_PAYMENT");
 const pdf=await service.financePdf({id:ID,actor:{uid:"finance-1"}});
 assert.ok(pdf instanceof Uint8Array&&pdf.length>5);
});

test("Finance archive tampering is rejected before the row is listed or a PDF is generated",async()=>{
 const {meta,storage,service}=await setup(record({
  signers:[{signerId:"row-1",signerName:"Authorised Signer",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:100000,currency:"TZS",paymentMethod:"bank_account",signedStorageId:"signed-one",signedHash:HASH}]
 }));
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const stored=await meta.get("paymentSheets",ID),archiveId=stored.signers[0].paymentArchive.storageId;
 storage.objs.get(archiveId).bytes=new TextEncoder().encode("%PDF-1.4\nTAMPERED\n%%EOF");
 await assert.rejects(()=>service.financeTasks({actor:{uid:"finance-1"}}),error=>error.code==="PAYMENT_FINANCE_ARCHIVE_INTEGRITY_FAILED");
 await assert.rejects(()=>service.financePdf({id:ID,actor:{uid:"finance-1"}}),error=>error.code==="PAYMENT_FINANCE_ARCHIVE_INTEGRITY_FAILED");
});

test("Finance inbox rejects an actor who is not in the designated Finance office",async()=>{
 const {meta,storage}=await setup(record({designatedFinanceOffice:"Finance"}));
 const service=createPaymentSheetService({meta,storage,env:{},resolvePaymentFinanceAuthority:async()=>false});
 await assert.rejects(()=>service.financeTasks({actor:{uid:"unassigned-user"}}),error=>error.code==="PAYMENT_FINANCE_ACCESS_FORBIDDEN");
});

test("Gateway exposes only archive-verified authorised Finance rows after fresh identity verification",async()=>{
 const {meta,storage,service}=await setup(record({
  signers:[{signerId:"row-1",signerName:"Authorised Signer",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:100000,currency:"TZS",paymentMethod:"bank_account",signedStorageId:"signed-one",signedHash:HASH}]
 }));
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const listCalls=[];
 const ctx={
  firestore:{...meta,list:(collection,field,value,limit)=>{listCalls.push({collection,field,value,limit});return meta.list(collection,field,value,limit);}},storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"finance-1",email:"finance@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentFinanceAuthority:async()=>true,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/finance-tasks"),ctx);
 assert.equal(response.status,200);
 const payload=await response.json();
 assert.equal(payload.ok,true);
 assert.equal(payload.tasks.length,1);
 assert.equal(payload.tasks[0].id,ID);
 assert.equal(payload.tasks[0].readyRows,1);
 assert.deepEqual(listCalls[0],{collection:"paymentSheets",field:undefined,value:undefined,limit:5000},"Finance inbox must scan beyond the first 100 payment records.");
 const pdfResponse=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/finance.pdf"),ctx);
 assert.equal(pdfResponse.status,200);
 assert.equal(pdfResponse.headers.get("content-type"),"application/pdf");
 const financePdf=await PDFDocument.load(new Uint8Array(await pdfResponse.arrayBuffer()));
 assert.ok(financePdf.getPageCount()>0,"Finance receives a generated current authorised payment document");
});


test("authoriser link is not consumed by signed-out, wrong-account or temporarily undelegated opens",async()=>{
 const {meta,storage}=await setup();
 let user=null,authorityResult=null;
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>user,verifyFreshEmail:async value=>value,
  resolvePaymentSheetAuthoriser:async()=>authorityResult,corsHeaders:()=>({})
 };
 const url="https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open";
 const open=()=>handlePaymentSheetRoute(new Request(url,{headers:{"x-test-uid":user?.uid||""}}),ctx);
 let stored=await meta.get("paymentSheets",ID);
 stored.authoriserTokenExpiresAt="2020-01-01T00:00:00.000Z";
 await meta.update("paymentSheets",ID,stored);
 assert.equal((await open()).status,401,"signed-out access is refused");
 user={uid:"other-user",email:"other@example.org",emailVerified:true};
 authorityResult={uid:"other-user",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-1",delegationId:"grant-1"};
 assert.equal((await open()).status,403,"wrong signed-in account is refused");
 stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.authoriserUid,"ed-1");
 assert.equal(stored.authoriserTokenStatus,undefined);
 user={uid:"ed-1",email:"ed@example.org",emailVerified:true};authorityResult=null;
 assert.equal((await open()).status,403,"temporarily missing delegation is refused");
 stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.authoriserUid,"ed-1","temporary refusal does not cancel the assignment");
 authorityResult=authority;
 const valid=await open();
 assert.equal(valid.status,200,"the same link works when the assigned UID has current authority again");
 assert.equal((await valid.json()).task.id,ID);
});

test("authoriser signed-out page shows the exact login prompt and withholds document UI until login",()=>{
 const page=readFileSync(new URL("../../src/pages/PaymentSheetAuthoriserPage.jsx",import.meta.url),"utf8");
 assert.ok(page.includes("PLEASE LOGIN TO IRPA-DBGS BEFORE OPENING THIS LINK"));
 assert.ok(page.includes(">Login</button>"));
 assert.ok(page.includes("ACCESS REFUSED: This link belongs to a different assigned authoriser account."));
});


test("completed authoriser link remains read-only indefinitely and cannot change recorded decisions",async()=>{
 const decidedAt="2026-12-27T08:50:00.000Z";
 const completed=record({confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0"},signers:record().signers.map(row=>({...row,status:"AUTHORISED",authorisation:{decidedAt},decisionAt:decidedAt,authorisedAt:decidedAt}))});
 let clock=new Date("2026-12-27T09:00:00.000Z");
 const {service,meta,storage}=await setup(completed,{now:()=>new Date(clock)});
 const authoriserSignatureBytes=Uint8Array.from(atob(DRAWN_SIGNATURE_DATA_URL.slice("data:image/png;base64,".length)),character=>character.charCodeAt(0));
 const authoriserSignature=await storage.put({path:"payment-sheets/"+ID+"/authoriser/signature-read-only-fixture.png",bytes:authoriserSignatureBytes,contentType:"image/png"});
 const seeded=await meta.get("paymentSheets",ID);
 for(const row of seeded.signers){
  row.authorisation={decision:"AUTHORISED",actorUid:"ed-1",authorityRole:"Executive Director",authoriserName:authority.displayName,authoriserTitle:authority.appointmentTitle,capacity:"OFFICE_HOLDER",edUid:"ed-1",delegationId:null,authoriserSignatureStorageId:authoriserSignature.id,authoriserSignatureHash:await sha256Hex(authoriserSignatureBytes),signatureProfileUid:"ed-1",authoriserSignatureType:"SAVED_PROFILE",signedHash:String(row.signedHash),archiveHash:null,decidedAt};
 }
 await meta.update("paymentSheets",ID,seeded);
 const actor={uid:"ed-1",email:"ed@example.org"};
 const view=await service.authorisationDocument({id:ID,actor,authority});
 assert.equal(view.task.readOnly,true);
 assert.equal(view.task.rows.length,2);
 assert.ok(view.task.rows.every(row=>row.canDecide===false&&row.decision==="AUTHORISED"));
 const pdf=await service.authorisationDocumentPdf({id:ID,actor,authority});
 assert.ok(pdf.bytes.length>5);
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(view.task.temporaryAccessExpiresAt,null);
 assert.equal(stored.requesterAccessExpiresAt,undefined,"legacy records are not rewritten merely to derive a safe viewing expiry");
 clock=new Date("2037-12-30T08:50:00.001Z");
 const afterFormerCutoff=await service.authorisationDocument({id:ID,actor,authority});
 assert.equal(afterFormerCutoff.task.readOnly,true);
 assert.ok((await service.authorisationDocumentPdf({id:ID,actor,authority})).bytes.length>5);
 await assert.rejects(()=>service.authoriseRows({id:ID,actor,authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"REJECTED",reason:"A recorded decision cannot be changed."}]}),error=>error.code==="PAYMENT_SHEET_ROW_NOT_READY_FOR_AUTHORISATION");
});


test("requester can revoke an active authoriser link while signed rows remain pending",async()=>{
 const {meta,service}=await setup();
 const revoked=await service.revokeAuthoriserAssignment({id:ID,actor:{uid:"requester-1"}});
 assert.equal(revoked.revoked,true);
 const stored=await meta.get("paymentSheets",ID);
 assert.equal(stored.authoriserUid,null);
 assert.equal(stored.authoriserTokenStatus,"revoked");
 assert.ok(stored.audit.some(event=>event.event==="PAYMENT_SHEET_AUTHORISER_LINK_REVOKED_BY_REQUESTER"));
});

test("an assigned but unsent authoriser cannot see a dashboard task or open a direct URL",async()=>{
 const {meta,storage}=await setup();
 const unsent=await meta.get("paymentSheets",ID);
 unsent.authoriserLinkDeliveryStatus="NOT_SENT";
 unsent.authoriserSubmittedSignerIds=[];
 for(const row of unsent.signers)row.authoriserNotice={status:"NOT_SENT",attempts:0,authoriserUid:"ed-1",authoriserEmail:"ed@example.org"};
 await meta.update("paymentSheets",ID,unsent);
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,corsHeaders:()=>({})
 };
 const list=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks"),ctx);
 assert.equal(list.status,200);assert.deepEqual((await list.json()).tasks,[]);
 const open=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open"),ctx);
 assert.equal(open.status,403);assert.equal((await open.json()).code,"PAYMENT_SHEET_AUTHORISER_NOT_SENT");
});

test("legacy early-sent sheets list only historically sent rows as read-only",async()=>{
 const legacy=record({
  authoriserRoutingVersion:undefined,authoriserSubmittedSignerIds:undefined,authoriserAccessDeclaration:null,
  audit:[{event:"PAYMENT_SHEET_SENT_FOR_AUTHORIZATION",authoriserUid:"ed-1",authoriserEmail:"ed@example.org",signerIds:["row-1"],at:"2026-12-20T08:00:00.000Z"}],
  signers:[
   {signerId:"row-1",signerName:"Sent Signed Row",email:"one@example.org",status:"SIGNED",confirmed:true,flagged:false,signedStorageId:"signed-one",signedHash:HASH,signedAt:"2026-12-20T07:55:00.000Z",authoriserNotice:{status:"SENT",attempts:1,authoriserUid:"ed-1",authoriserEmail:"ed@example.org"}},
   {signerId:"row-2",signerName:"Unsigned Row",email:"two@example.org",status:"SENT",confirmed:false,flagged:false,signedStorageId:null,signedHash:null,authoriserNotice:{status:"NOT_SENT",attempts:0,authoriserUid:"ed-1",authoriserEmail:"ed@example.org"}}
  ]
 });
 const {meta,storage}=await setup(legacy);
 const before=await meta.get("paymentSheets",ID);
 const ctx={
  firestore:meta,storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"ed-1",email:"ed@example.org",emailVerified:true}),verifyFreshEmail:async user=>user,
  resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-1"?authority:null,corsHeaders:()=>({})
 };
 const listed=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/authorisation-tasks"),ctx);
 assert.equal(listed.status,200);
 const task=(await listed.json()).tasks[0];
 assert.equal(task.legacyReadOnly,true);assert.equal(task.readOnly,true);
 assert.deepEqual(task.rows.map(row=>row.signerId),["row-1"]);assert.equal(task.rows[0].canDecide,false);
 const opened=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authoriser/open"),ctx);
 assert.equal(opened.status,409);assert.equal((await opened.json()).code,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
 const decision=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/authorisation",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({decisions:[{signerId:"row-1",decision:"AUTHORISED"}],signature:DRAWN_SIGNATURE})}),ctx);
 assert.equal(decision.status,409);assert.equal((await decision.json()).code,"PAYMENT_SHEET_LEGACY_AUTHORISER_ROUTE_READ_ONLY");
 const after=await meta.get("paymentSheets",ID);
 assert.deepEqual(after.signers.map(row=>row.status),before.signers.map(row=>row.status));
 assert.equal(after.authoriserRoutingVersion,undefined,"legacy metadata is not migrated by listing or opening");
});

test("Finance can retrieve the exact authorised signed archive PDF with matching SHA-256 and permanent read audit",async()=>{
 const {meta,storage,service}=await setup();
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const stored=await meta.get("paymentSheets",ID),archiveId=stored.signers[0].paymentArchive.storageId;
 const expectedBytes=await storage.get(archiveId),expectedHash=await sha256Hex(expectedBytes);
 const result=await service.financeArchivePdf({id:ID,signerId:"row-1",actor:{uid:"finance-1"}});
 assert.deepEqual(result.bytes,expectedBytes,"Finance archive retrieval must return the exact signed PDF, not a regenerated summary");
 assert.equal(result.hash,expectedHash);
 assert.equal(result.signerId,"row-1");
 const events=await meta.list("paymentSheets_audit");
 assert.ok(events.some(event=>event.event==="PAYMENT_FINANCE_ARCHIVE_PDF_READ"&&event.signerId==="row-1"&&event.archiveHash===expectedHash));
 await assert.rejects(()=>service.financeArchivePdf({id:ID,signerId:"row-2",actor:{uid:"finance-1"}}),error=>error.code==="PAYMENT_FINANCE_ARCHIVE_NOT_ELIGIBLE");
});

test("Executive Director and Director of Internal Oversight can read the exact authorised archive without Finance workflow authority",async()=>{
 const {meta,storage,service}=await setup();
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const stored=await meta.get("paymentSheets",ID),archiveBytes=await storage.get(stored.signers[0].paymentArchive.storageId);
 const restricted=createPaymentSheetService({meta,storage,env:{},resolvePaymentFinanceAuthority:async actor=>actor?.uid==="finance-1"});
 for(const role of ["Executive Director","Director Internal Oversight"]){
  const result=await restricted.financeArchivePdf({id:ID,signerId:"row-1",actor:{uid:role==="Executive Director"?"ed-1":"dio-1"},oversightRole:role});
  assert.deepEqual(result.bytes,archiveBytes);
 }
 await assert.rejects(()=>restricted.financeArchivePdf({id:ID,signerId:"row-1",actor:{uid:"unrelated-1"}}),error=>error.code==="PAYMENT_FINANCE_ACCESS_FORBIDDEN");
 const events=await meta.list("paymentSheets_audit");
 assert.ok(events.some(event=>event.event==="PAYMENT_FINANCE_ARCHIVE_PDF_READ"&&event.actorOffice==="Executive Director"&&event.capacity==="Executive Director"));
 assert.ok(events.some(event=>event.event==="PAYMENT_FINANCE_ARCHIVE_PDF_READ"&&event.actorOffice==="Director Internal Oversight"&&event.capacity==="Director Internal Oversight"));
});

test("Finance archive PDF route requires Finance authority and returns the verified archive hash",async()=>{
 const {meta,storage,service}=await setup();
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"finance-1",email:"finance@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentFinanceAuthority:async actor=>actor?.uid==="finance-1",
  resolvePaymentOversightAuthority:async actor=>actor?.uid==="dio-1"?"Director Internal Oversight":null,
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/finance-archive/row-1.pdf",{headers:{Authorization:"Bearer finance"}}),ctx);
 assert.equal(response.status,200);
 assert.equal(response.headers.get("content-type"),"application/pdf");
 assert.match(response.headers.get("content-disposition")||"",/IRPA-authorised-signed-payment-row-row-1\.pdf/);
 const bytes=new Uint8Array(await response.arrayBuffer());
 assert.equal(response.headers.get("x-document-sha256"),await sha256Hex(bytes));
 const denied=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/finance-archive/row-1.pdf",{headers:{Authorization:"Bearer finance"}}),{...ctx,resolvePaymentFinanceAuthority:async()=>false,resolvePaymentOversightAuthority:async()=>null});
 assert.equal(denied.status,403);
 const dio=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+ID+"/finance-archive/row-1.pdf",{headers:{Authorization:"Bearer dio"}}),{...ctx,authenticate:async()=>({uid:"dio-1",email:"dio@example.org",emailVerified:true}),resolvePaymentFinanceAuthority:async()=>false});
 assert.equal(dio.status,200,"current DIO oversight authority grants read-only archive retrieval");
});


test("different TEST requester and ED accounts owned by the same person are flagged in the TRIAL audit trail",async()=>{
 const {meta,service}=await setup(record({dataMode:"TRIAL",recordOrigin:"TRIAL"}));
 const stored=await meta.get("paymentSheets",ID);
 stored.requesterIdentity={...stored.requesterIdentity,testAccount:true,testOwnerUid:"owner-firebase-uid"};
 await meta.update("paymentSheets",ID,stored);
 const nomination={authorised:true,uid:"ed-test-uid",email:"ed-test@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"PCU-ED-0001",employeeRegisterUid:"PCU-ED-0001",testAccount:true,testOwnerUid:"owner-firebase-uid"};
 await service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:"ed-test@example.org",authoriserResolution:nomination,reason:"TRIAL workflow verification"});
 const after=await meta.get("paymentSheets",ID);
 assert.equal(after.authoriserUid,"ed-test-uid");
 assert.ok(after.audit.some(event=>event.event==="PAYMENT_SHEET_TEST_ACCOUNTS_OWNER_COMPARISON"&&event.requesterUid==="requester-1"&&event.authoriserUid==="ed-test-uid"&&event.testAccountsSameOwner===true&&event.dataMode==="TRIAL"));
});

test("same-account requester authorisation attempt is rejected and written to the audit trail",async()=>{
 const {meta,service}=await setup(record({dataMode:"TRIAL",recordOrigin:"TRIAL"}));
 await assert.rejects(()=>service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:"requester@example.org",authoriserResolution:{authorised:true,uid:"requester-1",email:"requester@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"requester-1"}}),error=>error.code==="PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
 const after=await meta.get("paymentSheets",ID);
 assert.ok(after.audit.some(event=>event.event==="PAYMENT_SHEET_SELF_AUTHORISATION_BLOCKED"&&event.actorUid==="requester-1"));
});

test("TEST authoriser cannot be assigned to ACTUAL data and the block is audited",async()=>{
 const {meta,service}=await setup(record({dataMode:"ACTUAL",recordOrigin:"ACTUAL"}));
 await assert.rejects(()=>service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:"ed-test@example.org",authoriserResolution:{authorised:true,uid:"ed-test-uid",email:"ed-test@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"PCU-ED-0001",employeeRegisterUid:"PCU-ED-0001",testAccount:true,testOwnerUid:"owner-firebase-uid"}}),error=>error.code==="PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
 const after=await meta.get("paymentSheets",ID);
 assert.ok(after.audit.some(event=>event.event==="PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_BLOCKED"));
});

test("TEST Finance accounts see only TRIAL Payment Sheets and cannot open ACTUAL archives",async()=>{
 const {meta,storage,service}=await setup(record({dataMode:"TRIAL",recordOrigin:"TRIAL"}));
 await service.authoriseRows({id:ID,actor:{uid:"ed-1",email:"ed@example.org",emailVerified:true},authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const authorisedTrial=await meta.get("paymentSheets",ID);
 const actualId="PAY-AUTH-TEST-87654321";
 await meta.create("paymentSheets",actualId,{...authorisedTrial,id:actualId,dataMode:"ACTUAL",recordOrigin:"ACTUAL",environment:"ACTUAL",trialData:false,fixture:false});
 const testFinance=createPaymentSheetService({meta,storage,env:{},resolvePaymentFinanceAuthority:async()=>true,resolvePaymentFinanceAccount:async()=>({authorized:true,testAccount:true,testOwnerUid:"owner-firebase-uid"})});
 const tasks=await testFinance.financeTasks({actor:{uid:"finance-test-uid"}});
 assert.deepEqual(tasks.map(item=>item.id),[ID]);
 await assert.rejects(()=>testFinance.financeArchivePdf({id:actualId,signerId:"row-1",actor:{uid:"finance-test-uid"}}),error=>error.code==="PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
 await assert.rejects(()=>testFinance.financePdf({id:actualId,actor:{uid:"finance-test-uid"}}),error=>error.code==="PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
});


test("requester to ED authorisation to Finance dashboard completes as one TRIAL workflow",async()=>{
 const {meta,service}=await setup(record({dataMode:"TRIAL",recordOrigin:"TRIAL"}));
 const ed={authorised:true,uid:"ed-1",email:"ed@example.org",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-1",employeeRegisterUid:"ed-1"};
 await service.assignAuthoriser({id:ID,actor:{uid:"requester-1"},email:ed.email,reason:"Current ED office-holder",authoriserResolution:ed,sendLink:async()=>({accepted:true}),appUrl:"https://irpa.example.org"});
 await service.sendAuthoriserForAuthorization({id:ID,actor:{uid:"requester-1"},signerIds:["row-1"],authoriserResolution:ed,requesterDeclaration:REQUESTER_CHECK_DECLARATION,checkedBy:REQUESTER_CHECKED_BY,sendLink:async()=>({accepted:true}),appUrl:"https://irpa.example.org"});
 const beforeDecision=await meta.get("paymentSheets",ID);
 assert.equal(beforeDecision.authoriserLinkDeliveryStatus,"SENT");
 assert.equal(beforeDecision.signers[0].authoriserNotice.status,"SENT");
 assert.equal(beforeDecision.signers[1].authoriserNotice.status,"NOT_SENT");
 const edActor={uid:"ed-1",email:"ed@example.org",emailVerified:true};
 const declarationAccepted=await service.acceptAuthoriserAccessDeclaration({
  id:ID,actor:edActor,authority,
  declaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT}
 });
 assert.equal(declarationAccepted.accepted,true);
 await service.authoriseRows({id:ID,actor:edActor,authority,signature:DRAWN_SIGNATURE,signatureProfileUid:"ed-1",decisions:[{signerId:"row-1",decision:"AUTHORISED"}]});
 const tasks=await service.financeTasks({actor:{uid:"finance-1"}});
 assert.equal(tasks.length,1);
 assert.equal(tasks[0].id,ID);
 assert.equal(tasks[0].authorisedRows,1);
 assert.equal(tasks[0].destinationQueue,"AUTHORISED_PAYMENT_SHEETS");
 assert.equal(tasks[0].financeHandoffStatus,"READY_FOR_PAYMENT");
 const final=await meta.get("paymentSheets",ID);
 assert.equal(final.signers[0].status,"AUTHORISED");
 assert.equal(final.signers[1].status,"SIGNED","unselected payee row remains independent");
 assert.ok(final.audit.some(event=>event.event==="PAYMENT_SHEET_AUTHORISER_SELECTED"));
 assert.ok(final.audit.some(event=>event.event==="PAYMENT_SHEET_REQUESTER_CHECK_DECLARATION_ACCEPTED"));
 assert.ok(final.audit.some(event=>event.event==="PAYMENT_SIGNER_AUTHORISED"&&event.actorUid==="ed-1"));
});


test("TEST requester accounts cannot create ACTUAL Payment Sheets",async()=>{
 const {service}=await setup();
 const declarationText="I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.";
 await assert.rejects(()=>service.createStructured({
  input:{requesterUid:"requester-1",documentType:"PAYMENT_SHEET",dataMode:"ACTUAL",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:declarationText,actorUid:"requester-1",acceptedAt:"2027-01-02T00:00:00.000Z"}},
  requester:{uid:"requester-1"},
  requesterIdentity:{testAccount:true}
 }),error=>error.code==="PAYMENT_SHEET_TEST_ACCOUNT_ACTUAL_DATA_FORBIDDEN");
});
