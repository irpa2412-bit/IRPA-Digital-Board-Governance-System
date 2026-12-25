import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { createPaymentSheetService, validateImageOnlyPaymentCopy, sha256Hex } from "../src/paymentSheet.mjs";
import { handlePaymentSheetRoute } from "../src/paymentSheetRouter.mjs";
import { dispatchFeatureModule } from "../src/featureModuleDispatcher.mjs";
import {
  encryptPaymentParticulars,decryptPaymentParticulars,validatePaymentSheetConfiguration,
  assertPayerControlledTermsUnchanged,assertPaymentCanBeMarkedPaid,updatePaymentParticulars,
  verifyMobileNumber,markPaymentRowPaid,createIrreversibleSignerCopy,assertSignerCannotAccessOriginal
} from "../src/paymentSheet.mjs";

const secret=Buffer.alloc(32,7).toString("base64url");
const rect=(x,y,width,height)=>({page:1,x,y,width,height});
const config=()=>validatePaymentSheetConfiguration({
  documentType:"PAYMENT_SHEET",title:"Synthetic field payments",period:"Dec 2026",
  sharedRegions:[rect(0,0,100,10),rect(0,10,100,8)],
  signers:[{signerId:"synthetic-1",rowRegion:rect(0,30,100,20),signatureField:rect(70,35,20,10),amount:125000,currency:"TZS",paymentMethod:"mobile_money",signerFillsOwnParticulars:true}]
});

test("particulars are AES-256-GCM encrypted and bound to envelope and signer",async()=>{
 const payload={mobileNumber:"+255700000001",registeredName:"Synthetic One"};
 const encrypted=await encryptPaymentParticulars(payload,{secret,envelopeId:"env-1",signerId:"s-1"});
 assert.equal(encrypted.algorithm,"AES-256-GCM");
 assert.deepEqual(await decryptPaymentParticulars(encrypted,{secret,envelopeId:"env-1",signerId:"s-1"}),payload);
 await assert.rejects(()=>decryptPaymentParticulars(encrypted,{secret,envelopeId:"env-2",signerId:"s-1"}));
});

test("missing encryption key fails closed",async()=>{
 await assert.rejects(()=>encryptPaymentParticulars({account:"x"},{secret:"",envelopeId:"e",signerId:"s"}),e=>e.code==="PAYMENT_SHEET_ENCRYPTION_UNAVAILABLE");
});

test("payment configuration requires shared masks and per-signer row and signature masks",()=>{
 assert.equal(config().signingMode,"PARALLEL");
 assert.equal(config().signers[0].amount,125000);
 assert.throws(()=>validatePaymentSheetConfiguration({documentType:"PAYMENT_SHEET",signers:[]}),e=>e.code==="PAYMENT_SHEET_MASKING_REQUIRED"||e.status===400);
});

test("payer-controlled amount, currency and method cannot be changed by signer",()=>{
 const row=config().signers[0];
 assert.throws(()=>assertPayerControlledTermsUnchanged(row,{amount:1}),e=>e.code==="PAYMENT_TERMS_LOCKED");
 assert.throws(()=>assertPayerControlledTermsUnchanged(row,{paymentMethod:"bank_account"}),e=>e.code==="PAYMENT_TERMS_LOCKED");
 assert.equal(assertPayerControlledTermsUnchanged(row,{particulars:{mobileNumber:"x"}}),true);
});

test("mobile rows require manual number and registered-name verification before payment",()=>{
 const row={...config().signers[0],status:"SIGNED",confirmed:true};
 assert.throws(()=>assertPaymentCanBeMarkedPaid(row),e=>e.code==="MOBILE_NUMBER_NOT_VERIFIED");
 const verified=verifyMobileNumber(row,{actorUid:"payer-1",numberMatched:true,registeredNameMatched:true,now:new Date("2026-12-25T08:00:00Z")});
 assert.equal(verified.mobileNumberVerified,true);
 assert.equal(verified.mobileVerifiedByUid,"payer-1");
 assert.equal(verified.mobileVerifiedAt,"2026-12-25T08:00:00.000Z");
});

test("changed particulars clear verification and require re-signing after signature",()=>{
 const row={...config().signers[0],particulars:{mobileNumber:"+255700000001"},mobileNumberVerified:true,status:"SIGNED",confirmed:true};
 const next=updatePaymentParticulars(row,{particulars:{mobileNumber:"+255700000002"},actorUid:"payer-1",afterSignature:true});
 assert.equal(next.mobileNumberVerified,false);
 assert.equal(next.status,"RESIGN_REQUIRED");
 assert.equal(next.audit.at(-1).requiresResigning,true);
});

test("paid rows are idempotent and only signed confirmed unflagged rows can be paid",()=>{
 const base={...config().signers[0],status:"SIGNED",confirmed:true,paymentMethod:"bank_account"};
 const paid=markPaymentRowPaid(base,{actorUid:"finance-1",idempotencyKey:"payment-1"});
 assert.equal(paid.status,"PAID");
 assert.throws(()=>markPaymentRowPaid(paid,{actorUid:"finance-1",idempotencyKey:"payment-2"}),e=>e.code==="PAYMENT_ROW_NOT_PAYABLE"||e.code==="PAYMENT_DUPLICATE_BLOCKED");
 assert.throws(()=>assertPaymentCanBeMarkedPaid({...base,flagged:true}),e=>e.code==="PAYMENT_ROW_NOT_PAYABLE");
 assert.throws(()=>assertPaymentCanBeMarkedPaid({...base,status:"PENDING"}),e=>e.code==="PAYMENT_ROW_NOT_PAYABLE");
});

test("signer cannot access the original source under any asset alias",()=>{
 const record={signers:[{signerId:"synthetic-1",copyStorageId:"copy-1"}]};
 for(const requestedAsset of ["original","source","requester-full"]) assert.throws(()=>assertSignerCannotAccessOriginal({requestedAsset,signerId:"synthetic-1",record}),e=>e.code==="PAYMENT_SHEET_ORIGINAL_FORBIDDEN");
 assert.equal(assertSignerCannotAccessOriginal({requestedAsset:"signer-copy",signerId:"synthetic-1",record}).copyStorageId,"copy-1");
});

test("masking failure blocks dispatch; no source-PDF fallback",async()=>{
 const source=Buffer.from("%PDF-synthetic");
 await assert.rejects(()=>createIrreversibleSignerCopy({sourceBytes:source,originalHash:"a".repeat(64),signer:config().signers[0],sharedRegions:config().sharedRegions}),e=>e.code==="PAYMENT_SHEET_MASKING_ENGINE_UNAVAILABLE");
 await assert.rejects(()=>createIrreversibleSignerCopy({sourceBytes:source,originalHash:"a".repeat(64),signer:config().signers[0],sharedRegions:config().sharedRegions,renderMaskedPdf:async()=>({bytes:source,irreversible:false,sourceContentRemoved:false,maskedAllUnmarked:false})}),e=>e.code==="PAYMENT_SHEET_MASKING_NOT_VERIFIED");
});

const onePixelPng=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==","base64");
async function imageOnlyPdf(png=onePixelPng){
 const pdf=await PDFDocument.create();const image=await pdf.embedPng(png);const page=pdf.addPage([100,100]);
 page.drawImage(image,{x:0,y:0,width:100,height:100});pdf.context.trailerInfo.Info=undefined;
 return new Uint8Array(await pdf.save({useObjectStreams:false}));
}
async function sourcePdf(){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),page=pdf.addPage([300,300]);
 page.drawText("Synthetic confidential source",{x:20,y:250,font,size:12});
 return new Uint8Array(await pdf.save({useObjectStreams:false}));
}
const region=(category,x=0,y=0)=>({category,page:1,x,y,width:10,height:8});
function preparedManifest(requesterUid="owner-1"){
 return {
  documentType:"PAYMENT_SHEET",title:"Synthetic payment sheet",period:"December 2026",
  requesterUid,documentOwnerUid:requesterUid,
  sharedRegions:["title","period","currency","headings","declaration"].map((category,index)=>region(category,index*10,0)),
  signers:[
   {signerId:"preview-one",signerName:"Synthetic One",email:"one@example.org",rowRegion:region("row",10,30),signatureField:region("signature",10,45)},
   {signerId:"preview-two",signerName:"Synthetic Two",email:"two@example.org",rowRegion:region("row",50,30),signatureField:region("signature",50,45)}
  ]
 };
}
test("Gateway accepts only image-only masked PDFs without text, metadata, attachments or font resources",async()=>{
 const safe=await imageOnlyPdf();
 const checked=await validateImageOnlyPaymentCopy(safe,{expectedPages:1,allowedRegions:[]});
 assert.equal(checked.pageCount,1);assert.match(checked.copyHash,/^[a-f0-9]{64}$/);
 const red=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==","base64");
 const redPdf=await imageOnlyPdf(red);
 await assert.rejects(()=>validateImageOnlyPaymentCopy(redPdf,{expectedPages:1,allowedRegions:[]}),error=>error.code==="PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
 const explicitlyRevealed=await validateImageOnlyPaymentCopy(redPdf,{expectedPages:1,allowedRegions:[rect(0,0,100,100)]});
 assert.equal(explicitlyRevealed.pageCount,1);
 const textPdf=await PDFDocument.create(),font=await textPdf.embedFont(StandardFonts.Helvetica),page=textPdf.addPage([100,100]);
 page.drawText("hidden source text",{x:5,y:50,font,size:10});
 const textBytes=await textPdf.save({useObjectStreams:false});
 await assert.rejects(()=>validateImageOnlyPaymentCopy(textBytes),error=>["PAYMENT_SHEET_COPY_TEXT_LAYER","PAYMENT_SHEET_COPY_NOT_IMAGE_ONLY"].includes(error.code));
});
test("Gateway prepares, stores and hash-binds every signer copy; verified signers retrieve only their own copy",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{},now:()=>new Date("2026-12-25T09:00:00Z")});
 const source=await sourcePdf(),copy=await imageOnlyPdf(),hash=await sha256Hex(copy),input=preparedManifest();
 const result=await service.prepareFromRequesterCopies({input,sourceBytes:source,requester:{uid:"owner-1"},preparedCopies:input.signers.map(signer=>({signerId:signer.signerId,copyHash:hash,bytes:copy}))});
 assert.equal(result.status,"PREPARED");assert.equal(result.signers.length,2);
 const record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signerCopies.length,2);assert.equal(record.originalHash,await sha256Hex(source));
 assert.notEqual(record.signerCopies[0].copyHash,record.originalHash);
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 record.signers[0].invitationStatus="SENT";record.signers[1].invitationStatus="SENT";
 await meta.update("paymentSheets",result.id,record);
 const first=await service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}});
 assert.equal(await sha256Hex(first.bytes),hash);
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-two",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 const after=await meta.get("paymentSheets",result.id);
 assert.equal(after.signers[0].uid,"one-uid");assert.equal(after.signers[1].uid,null);
});
test("real Gateway prepare route accepts synthetic multipart data and stores it privately",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest();
 const ctx={
  authenticate:async request=>{const uid=request.headers.get("x-test-user")||"owner-1";return uid==="owner-1"?{uid,email:"owner@example.org",emailVerified:true}:uid==="one-uid"?{uid,email:"one@example.org",emailVerified:true}:{uid,email:"two@example.org",emailVerified:true};},
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const source=await sourcePdf(),copy=await imageOnlyPdf(),hash=await sha256Hex(copy),form=new FormData();
 form.append("manifest",JSON.stringify(input));form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
 for(const signer of input.signers){form.append("copy:"+signer.signerId,new Blob([copy],{type:"application/pdf"}),signer.signerId+".pdf");form.append("hash:"+signer.signerId,hash);}
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),ctx);
 assert.equal(response.status,201);
 const result=await response.json();assert.equal(result.ok,true);assert.equal(result.status,"PREPARED");
 assert.equal(storage.objs.size,3);
});

test("real Gateway dispatcher mounts the authenticated payment-sheet prepare route behind the existing e-sign module gate",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest();
 const ctx={
  authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const source=await sourcePdf(),copy=await imageOnlyPdf(),hash=await sha256Hex(copy),form=new FormData();
 form.append("manifest",JSON.stringify(input));form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
 for(const signer of input.signers){form.append("copy:"+signer.signerId,new Blob([copy],{type:"application/pdf"}),signer.signerId+".pdf");form.append("hash:"+signer.signerId,hash);}
 const request=new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form});
 const disabled=await dispatchFeatureModule(request,{ESIGN_MODULE_ENABLED:"false"},undefined,async()=>ctx);
 assert.equal(disabled.status,404);
 const response=await dispatchFeatureModule(request,{ESIGN_MODULE_ENABLED:"true"},undefined,async moduleName=>{assert.equal(moduleName,"payment-sheet");return ctx;});
 assert.equal(response.status,201);
 const result=await response.json();assert.equal(result.ok,true);assert.equal(result.status,"PREPARED");
 assert.equal(storage.objs.size,3);
 const record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signerCopies.length,2);
 assert.equal(record.signers.every(signer=>signer.invitationStatus==="NOT_SENT"),true);
});

test("real Gateway signer-copy route serves only the invited signer's own hash-bound PDF",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest();
 const ctx={
  authenticate:async request=>{const uid=request.headers.get("x-test-user")||"";return uid==="owner-1"?{uid,email:"owner@example.org",emailVerified:true}:uid==="one-uid"?{uid,email:"one@example.org",emailVerified:true}:{uid,email:"two@example.org",emailVerified:true};},
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const source=await sourcePdf(),copy=await imageOnlyPdf(),hash=await sha256Hex(copy),form=new FormData();
 form.append("manifest",JSON.stringify(input));form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
 for(const signer of input.signers){form.append("copy:"+signer.signerId,new Blob([copy],{type:"application/pdf"}),signer.signerId+".pdf");form.append("hash:"+signer.signerId,hash);}
 const prepared=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(prepared.status,201);const result=await prepared.json();
 const record=await meta.get("paymentSheets",result.id);record.signers.forEach(signer=>signer.invitationStatus="SENT");await meta.update("paymentSheets",result.id,record);
 const own=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/signer-copy/preview-one.pdf",{headers:{"x-test-user":"one-uid"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(own.status,200);assert.equal(own.headers.get("content-type"),"application/pdf");assert.equal(own.headers.get("x-document-sha256"),hash);
 const other=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/signer-copy/preview-one.pdf",{headers:{"x-test-user":"two-uid"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(other.status,403);
});
