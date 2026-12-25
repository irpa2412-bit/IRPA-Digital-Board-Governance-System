import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { createPaymentSheetService, decodeAndValidateMaskedPaymentPng, sha256Hex } from "../src/paymentSheet.mjs";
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

const PNG_CRC_TABLE=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let value=n;for(let k=0;k<8;k++)value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);table[n]=value>>>0;}return table;})();
function crc32(bytes){let crc=0xffffffff;for(const value of bytes)crc=PNG_CRC_TABLE[(crc^value)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function pngChunk(name,data){const type=Buffer.from(name),length=Buffer.alloc(4),checksum=Buffer.alloc(4);length.writeUInt32BE(data.length);checksum.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([length,type,data,checksum]);}
function makePng(width,height,pixelAt=()=>[0,0,0,255]){
 const raw=Buffer.alloc((width*4+1)*height);
 for(let y=0;y<height;y++){const row=y*(width*4+1);raw[row]=0;for(let x=0;x<width;x++){const color=pixelAt(x,y);for(let channel=0;channel<4;channel++)raw[row+1+x*4+channel]=color[channel];}}
 const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk("IHDR",header),pngChunk("IDAT",deflateSync(raw)),pngChunk("IEND",Buffer.alloc(0))]);
}
function region(category,x,y,page=1){return {category,page,x,y,width:10,height:8};}
function preparedManifest(requesterUid="owner-1",pageCount=3){
 return {
  documentType:"PAYMENT_SHEET",title:"Synthetic payment sheet",period:"December 2026",ownerCollectionEmail:"owner@example.org",
  requesterUid,documentOwnerUid:requesterUid,
  sharedRegions:["title","period","currency","headings","declaration"].map((category,index)=>region(category,index*10,0,1)),
  signers:[
   {signerId:"preview-one",signerName:"Synthetic One",email:"one@example.org",rowRegion:region("row",10,30,1),signatureField:region("signature",10,45,1)},
   {signerId:"preview-two",signerName:"Synthetic Two",email:"two@example.org",rowRegion:region("row",50,30,1),signatureField:region("signature",50,45,1)}
  ],
  expectedPageCount:pageCount
 };
}
function pngForRegions(width,height,regions,marker){
 const selected=regions.filter(item=>Number(item.page)===1);
 return makePng(width,height,(x,y)=>{
  for(const r of selected){
   const left=Math.floor(r.x*width/100),top=Math.floor(r.y*height/100),right=Math.ceil((r.x+r.width)*width/100),bottom=Math.ceil((r.y+r.height)*height/100);
   if(x>=left&&x<right&&y>=top&&y<bottom)return [marker,marker,marker,255];
  }
  return [0,0,0,255];
 });
}
async function sourcePdf(pageCount=3){
 const pdf=await PDFDocument.create();
 for(let index=0;index<pageCount;index++){const page=pdf.addPage([16,16]);page.drawText("Confidential source "+index,{x:1,y:5,size:2});}
 return new Uint8Array(await pdf.save({useObjectStreams:false}));
}
function preparedPngPages(input,pageCount=3){
 const pages=[];
 for(const signer of input.signers){
  const allowed=[...input.sharedRegions,signer.rowRegion,signer.signatureField];
  for(let pageNumber=1;pageNumber<=pageCount;pageNumber++){
   const bytes=pageNumber===1?pngForRegions(32,32,allowed,signer.signerId==="preview-one"?90:170):makePng(32,32);
   pages.push({signerId:signer.signerId,pageNumber,bytes:new Uint8Array(bytes)});
  }
 }
 return pages;
}
function appendPngUploads(form,input,pages,source){
 form.append("manifest",JSON.stringify(input));
 form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
 for(const item of pages)form.append("page:"+item.signerId+":"+item.pageNumber,new Blob([item.bytes],{type:"image/png"}),item.signerId+"-"+item.pageNumber+".png");
 return form;
}
test("Gateway accepts only masked RGBA PNG pages and rejects exposed pixels, wrong dimensions and malformed uploads",async()=>{
 const input=preparedManifest(),allowed=[...input.sharedRegions,input.signers[0].rowRegion,input.signers[0].signatureField];
 const safe=pngForRegions(32,32,allowed,100);
 const checked=await decodeAndValidateMaskedPaymentPng(safe,{expectedWidth:32,expectedHeight:32,pageNumber:1,allowedRegions:allowed});
 assert.equal(checked.width,32);assert.equal(checked.height,32);assert.equal(checked.rgba.length,32*32*4);
 const signerTwoRowPixel=checked.rgba[(Math.floor(32*.32)*32+Math.floor(32*.52))*4];
 assert.equal(signerTwoRowPixel,0,"another signer's row remains black in this copy");
 const red=makePng(32,32,(x,y)=>x===31&&y===31?[255,0,0,255]:[0,0,0,255]);
 await assert.rejects(()=>decodeAndValidateMaskedPaymentPng(red,{expectedWidth:32,expectedHeight:32,pageNumber:1,allowedRegions:[]}),error=>error.code==="PAYMENT_SHEET_COPY_UNMASKED_PIXELS");
 await assert.rejects(()=>decodeAndValidateMaskedPaymentPng(makePng(31,32),{expectedWidth:32,expectedHeight:32,pageNumber:1}),error=>error.code==="PAYMENT_SHEET_PAGE_DIMENSIONS");
 await assert.rejects(()=>decodeAndValidateMaskedPaymentPng(Buffer.from("%PDF-not-a-png"),{expectedWidth:32,expectedHeight:32,pageNumber:1}),error=>error.code==="PAYMENT_SHEET_PAGE_NOT_PNG");
 const corrupt=Buffer.from(safe);corrupt[corrupt.length-5]^=0xff;
 await assert.rejects(()=>decodeAndValidateMaskedPaymentPng(corrupt,{expectedWidth:32,expectedHeight:32,pageNumber:1,allowedRegions:allowed}),error=>error.code==="PAYMENT_SHEET_PNG_CRC");
});
test("Gateway builds metadata-free image-only multi-page PDFs from PNG pages and hash-binds isolated signer copies",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{},now:()=>new Date("2026-12-25T09:00:00Z")});
 const input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3);
 await assert.rejects(()=>service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"owner-1"},preparedPages:pages.slice(0,-1)}),error=>error.code==="PAYMENT_SHEET_SIGNER_PAGE_MISSING");
 const result=await service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"owner-1"},preparedPages:pages});
 assert.equal(result.status,"PREPARED");assert.equal(result.signers.length,2);assert.equal(result.signers.every(item=>item.pageCount===3),true);
 const record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signerCopies.length,2);assert.equal(record.originalHash,await sha256Hex(source));assert.equal(record.status,"PREPARED");
 const first=await service.getRequesterPreview({id:result.id,signerId:"preview-one",user:{uid:"owner-1"}});
 const second=await service.getRequesterPreview({id:result.id,signerId:"preview-two",user:{uid:"owner-1"}});
 assert.equal(await sha256Hex(first.bytes),record.signerCopies[0].copyHash);assert.notEqual(record.signerCopies[0].copyHash,record.originalHash);
 for(const bytes of [first.bytes,second.bytes]){
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
  assert.equal(pdf.getPageCount(),3);assert.equal(pdf.getTitle()||"","");assert.equal(pdf.getAuthor()||"","");
  assert.equal(pdf.getSubject()||"","");assert.equal(pdf.getCreator()||"","");assert.equal(pdf.getProducer()||"","");
  assert.equal(pdf.catalog.get(PDFName.of("Names")),undefined);assert.equal(pdf.catalog.get(PDFName.of("Metadata")),undefined);assert.equal(pdf.catalog.get(PDFName.of("AcroForm")),undefined);
  for(const page of pdf.getPages()){
   const resources=page.node.Resources(),xObjects=pdf.context.lookup(resources.get(PDFName.of("XObject")));
   assert.equal(xObjects.entries().length,1);const fonts=resources.get(PDFName.of("Font"));assert.equal(fonts?pdf.context.lookup(fonts).entries().length:0,0);
   assert.equal(page.node.Contents()!==undefined,true);
  }
 }
 await assert.rejects(()=>service.getRequesterPreview({id:result.id,signerId:"preview-one",user:{uid:"other-uid"}}),error=>error.code==="PAYMENT_SHEET_PREVIEW_FORBIDDEN");
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 record.signers.forEach(row=>row.invitationStatus="SENT");await meta.update("paymentSheets",result.id,record);
 const own=await service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}});
 assert.equal(await sha256Hex(own.bytes),record.signerCopies[0].copyHash);
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-two",user:{uid:"one-uid",email:"one@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 const after=await meta.get("paymentSheets",result.id);
 assert.equal(after.signers[0].uid,"one-uid");assert.equal(after.signers[1].uid,null);
});
test("real Gateway prepare route accepts multi-page PNG uploads and stores Gateway-created PDFs",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3);
 const ctx={
  authenticate:async request=>{const uid=request.headers.get("x-test-user")||"owner-1";return uid==="owner-1"?{uid,email:"owner@example.org",emailVerified:true}:uid==="one-uid"?{uid,email:"one@example.org",emailVerified:true}:{uid,email:"two@example.org",emailVerified:true};},
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const form=appendPngUploads(new FormData(),input,pages,source);
 const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(response.status,201);const result=await response.json();
 assert.equal(result.ok,true);assert.equal(result.status,"PREPARED");assert.equal(result.signers.length,2);
 assert.equal(storage.objs.size,3);
 const preview=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/requester-preview/preview-one.pdf",{headers:{"x-test-user":"owner-1"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(preview.status,200);assert.equal(preview.headers.get("content-type"),"application/pdf");
 assert.equal(preview.headers.get("x-document-sha256"),result.signers[0].copyHash);
 assert.equal((await PDFDocument.load(new Uint8Array(await preview.arrayBuffer()))).getPageCount(),3);
});
test("real Gateway prepare route rejects every signer PDF upload",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),form=new FormData();
 form.append("manifest",JSON.stringify(input));form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
 form.append("copy:preview-one",new Blob([await sourcePdf(1)],{type:"application/pdf"}),"signer.pdf");
 const ctx={
  authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(response.status,422);assert.equal((await response.json()).code,"PAYMENT_SHEET_SIGNER_PDF_FORBIDDEN");
 assert.equal(storage.objs.size,0);
});
test("real Gateway dispatcher keeps PNG preparation behind the existing e-sign module gate",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3),form=appendPngUploads(new FormData(),input,pages,source);
 const ctx={
  authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const request=new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:form});
 const disabled=await dispatchFeatureModule(request,{ESIGN_MODULE_ENABLED:"false"},undefined,async()=>ctx);
 assert.equal(disabled.status,404);
 const enabledForm=appendPngUploads(new FormData(),input,pages,source);
 const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:enabledForm}),{ESIGN_MODULE_ENABLED:"true"},undefined,async moduleName=>{assert.equal(moduleName,"payment-sheet");return ctx;});
 assert.equal(response.status,201);
 const result=await response.json(),record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signerCopies.length,2);assert.equal(record.signers.every(signer=>signer.invitationStatus==="NOT_SENT"),true);
});
test("real Gateway signer-copy route serves only the invited signer's own hash-bound multi-page PDF",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3),form=appendPngUploads(new FormData(),input,pages,source);
 const ctx={
  authenticate:async request=>{const uid=request.headers.get("x-test-user")||"";return uid==="owner-1"?{uid,email:"owner@example.org",emailVerified:true}:uid==="one-uid"?{uid,email:"one@example.org",emailVerified:true}:{uid,email:"two@example.org",emailVerified:true};},
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const prepared=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(prepared.status,201);const result=await prepared.json();
 const record=await meta.get("paymentSheets",result.id);record.signers.forEach(row=>row.invitationStatus="SENT");await meta.update("paymentSheets",result.id,record);
 const own=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/signer-copy/preview-one.pdf",{headers:{"x-test-user":"one-uid"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(own.status,200);assert.equal(own.headers.get("content-type"),"application/pdf");assert.equal(own.headers.get("x-document-sha256"),result.signers[0].copyHash);
 const ownPdf=await PDFDocument.load(new Uint8Array(await own.arrayBuffer()));assert.equal(ownPdf.getPageCount(),3);
 const other=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/signer-copy/preview-one.pdf",{headers:{"x-test-user":"two-uid"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(other.status,403);
 const requesterPreview=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/requester-preview/preview-one.pdf",{headers:{"x-test-user":"owner-1"}}),{ESIGN_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(requesterPreview.status,403,"requester preview closes once invitations are sent");
});
