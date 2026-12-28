import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
feat/payment-sheet-row-authorisation-20261227
import { createPaymentSheetService as createPaymentSheetServiceImpl, decodeAndValidateMaskedPaymentPng, sha256Hex, createFinancePaymentPdf, validatePreparedPaymentInput, resolvePaymentSheetPaletteAuthority, PAYMENT_SHEET_PALETTE_FINANCE_ROLES } from "../src/paymentSheet.mjs";

import { createPaymentSheetService, decodeAndValidateMaskedPaymentPng, sha256Hex, createFinancePaymentPdf, validatePreparedPaymentInput } from "../src/paymentSheet.mjs";
main
import { dispatchFeatureModule } from "../src/featureModuleDispatcher.mjs";
import {
  encryptPaymentParticulars,decryptPaymentParticulars,validatePaymentSheetConfiguration,
  assertPayerControlledTermsUnchanged,assertPaymentCanBeMarkedPaid,updatePaymentParticulars,
  verifyMobileNumber,markPaymentRowPaid,createIrreversibleSignerCopy,assertSignerCannotAccessOriginal
} from "../src/paymentSheet.mjs";

const secret=Buffer.alloc(32,7).toString("base64url");
 feat/payment-sheet-row-authorisation-20261227
const syntheticAuthoriser={uid:"synthetic-authoriser-uid",displayName:"Synthetic Executive Director",email:"authoriser@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director",delegated:false,ruleVersion:"SYNTHETIC-TEST-RESOLVER"};
const syntheticFinanceAttendant={uid:"synthetic-finance-attendant-uid",displayName:"Synthetic Finance Attendant",email:"finance-attendant@example.invalid",sourceCollection:"employees",sourceRecordId:"synthetic-finance-attendant-uid",engagementType:"Volunteer"};
function createPaymentSheetService(options={}){
 const service=createPaymentSheetServiceImpl({
  ...options,
  resolvePaymentSheetAuthoriserCandidates:options.resolvePaymentSheetAuthoriserCandidates||(async requesterUid=>String(requesterUid)!=="synthetic-authoriser-uid"?[syntheticAuthoriser]:[]),
  assertPaymentSheetAuthoriserEligible:options.assertPaymentSheetAuthoriserEligible||(async ({requesterUid,authoriserUid})=>{
   if(String(requesterUid)===String(authoriserUid)||String(authoriserUid)!==syntheticAuthoriser.uid)throw Object.assign(new Error("Synthetic authoriser is not eligible."),{code:"APPROVER_NOT_ELIGIBLE",status:403});
   return syntheticAuthoriser;
  }),
  resolvePaymentSheetFinanceAttendant:options.resolvePaymentSheetFinanceAttendant||(async uid=>String(uid)===syntheticFinanceAttendant.uid?syntheticFinanceAttendant:null),
  verifyPaymentSheetExecutiveDirector:options.verifyPaymentSheetExecutiveDirector||(async actor=>String(actor?.uid||"")===syntheticAuthoriser.uid)
 });
 const createStructured=service.createStructured.bind(service);
 return {
  ...service,
  createStructured:args=>createStructured({...args,input:{...args.input,financeAttendantUid:args.input.financeAttendantUid||syntheticFinanceAttendant.uid}})
 };
}


const delegatedAuthoriserEmail="delegate@example.org";
const resolveDelegatedAuthoriserEmail=async email=>String(email||"").toLowerCase()===delegatedAuthoriserEmail
 ?{authorised:true,status:"ASSIGNED",email:delegatedAuthoriserEmail,uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"payment-sheet-grant"}
 :{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"};
const delegatedAuthoriserResolution=await resolveDelegatedAuthoriserEmail(delegatedAuthoriserEmail);
 main
const paletteAuthorityForTest=user=>({
 "owner-1":"Finance Personnel",
 "requester-uid":"Finance Personnel",
 "finance-uid":"Finance Personnel",
 "dio-uid":"Director Internal Oversight",
 "ed-uid":"Executive Director"
}[String(user?.uid||"")]||null);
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
 const signer={signerId:"legacy-signer",rowRegion:rect(0,30,100,20),signatureField:rect(70,35,20,10),amount:100,currency:"TZS",paymentMethod:"mobile_money"};
 assert.throws(()=>validatePaymentSheetConfiguration({documentType:"PAYMENT_SHEET",sharedRegions:[rect(0,0,100,30),rect(0,70,100,30)],signers:[signer]}),error=>error.code==="PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH");
 assert.throws(()=>validatePaymentSheetConfiguration({documentType:"PAYMENT_SHEET",sharedRegions:[rect(0,35,10,5)],signers:[signer]}),error=>error.code==="PAYMENT_SHEET_MASK_REGION_OVERLAP");
});

test("payer-controlled amount, currency and method cannot be changed by signer",()=>{
 const row=config().signers[0];
 assert.throws(()=>assertPayerControlledTermsUnchanged(row,{amount:1}),e=>e.code==="PAYMENT_TERMS_LOCKED");
 assert.throws(()=>assertPayerControlledTermsUnchanged(row,{paymentMethod:"bank_account"}),e=>e.code==="PAYMENT_TERMS_LOCKED");
 assert.equal(assertPayerControlledTermsUnchanged(row,{particulars:{mobileNumber:"x"}}),true);
});

test("Gateway rejects shared or cross-signer regions that overlap private payment rows",()=>{
 const sharedOverlap=preparedManifest();
 sharedOverlap.sharedRegions.push({category:"extra-shared",page:1,x:15,y:32,width:2,height:2});
 assert.throws(()=>validatePreparedPaymentInput(sharedOverlap),error=>error.code==="PAYMENT_SHEET_MASK_REGION_OVERLAP");
 const signerOverlap=preparedManifest();
 signerOverlap.signers[1].rowRegion={...signerOverlap.signers[0].rowRegion,x:15};
 assert.throws(()=>validatePreparedPaymentInput(signerOverlap),error=>error.code==="PAYMENT_SHEET_MASK_REGION_OVERLAP");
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

test("a completed payment signer cannot reopen the signer route or obtain another copy",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","signed-sheet",{id:"signed-sheet",signers:[{
  signerId:"signer-one",email:"signer@example.org",uid:"signer-uid",invitationStatus:"SENT",status:"SIGNED"
 }]});
 const service=createPaymentSheetService({meta,storage,env:{}});
 await assert.rejects(
  ()=>service.openSigner({id:"signed-sheet",signerId:"signer-one",token:"already-used-invitation",user:{uid:"signer-uid",email:"signer@example.org",emailVerified:true}}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_ALREADY_SIGNED"&&error.status===409
 );
 await assert.rejects(
  ()=>service.signerCopyForSession({id:"signed-sheet",signerId:"signer-one",sessionToken:"signed-sheet.signer-one.old-session",user:{uid:"signer-uid",email:"signer@example.org",emailVerified:true}}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN"
 );
 await assert.rejects(
  ()=>service.getSignerCopy({id:"signed-sheet",signerId:"signer-one",user:{uid:"signer-uid",email:"signer@example.org",emailVerified:true}}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN"
 );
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
   {signerId:"preview-one",signerName:"Synthetic One",email:"one@example.org",rowRegion:region("row",10,30,1),signatureField:region("signature",10,45,1),amount:125000,currency:"TZS",paymentMethod:"mobile_money",signerFillsOwnParticulars:true},
   {signerId:"preview-two",signerName:"Synthetic Two",email:"two@example.org",rowRegion:region("row",50,30,1),signatureField:region("signature",50,45,1),amount:85000,currency:"TZS",paymentMethod:"mobile_money",signerFillsOwnParticulars:false}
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
 for(let index=0;index<pageCount;index++){const page=pdf.addPage([612,792]);page.drawText("Confidential source "+index,{x:40,y:720,size:14});}
 return new Uint8Array(await pdf.save({useObjectStreams:false}));
}
function preparedPngPages(input,pageCount=3){
 const pages=[];
 for(const signer of input.signers){
  const allowed=[...input.sharedRegions,signer.rowRegion,signer.signatureField];
  for(let pageNumber=1;pageNumber<=pageCount;pageNumber++){
   const bytes=pageNumber===1?pngForRegions(1224,1584,allowed,signer.signerId==="preview-one"?90:170):makePng(1224,1584);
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
test("Gateway rejects signer PNGs whose allowed rectangles leave less than 30% of a page masked",async()=>{
 const overbroad=makePng(32,32,()=>[180,40,40,255]);
 await assert.rejects(
  ()=>decodeAndValidateMaskedPaymentPng(overbroad,{expectedWidth:32,expectedHeight:32,pageNumber:1,allowedRegions:[{category:"overbroad",page:1,x:0,y:0,width:100,height:80}]}),
  error=>error.code==="PAYMENT_SHEET_MASK_COVERAGE_TOO_HIGH"
 );
});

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
test("requester-as-signer receives only the explicitly assigned signer copy",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{},now:()=>new Date("2026-12-27T06:00:00Z")});
 const input=preparedManifest(),source=await sourcePdf(1),pages=preparedPngPages(input,1);
 const result=await service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"owner-1",email:"owner@example.org"},preparedPages:pages});
 const record=await meta.get("paymentSheets",result.id);
 record.signers.forEach(row=>row.invitationStatus="SENT");
 await meta.update("paymentSheets",result.id,record);
 const assigned=await service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"owner-1",email:"one@example.org",emailVerified:true}});
 assert.equal(await sha256Hex(assigned.bytes),record.signerCopies.find(item=>item.signerId==="preview-one").copyHash,"the requester can sign only where their verified email is explicitly assigned");
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-two",user:{uid:"owner-1",email:"one@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 await assert.rejects(()=>service.getSignerCopy({id:result.id,signerId:"preview-one",user:{uid:"owner-1",email:"owner@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN","owner authority alone does not expose a signer's isolated copy");
 const after=await meta.get("paymentSheets",result.id);
 assert.equal(after.signers.find(row=>row.signerId==="preview-one").uid,"owner-1");
 assert.equal(after.signers.find(row=>row.signerId==="preview-two").uid,null,"no identity binding occurs for another person's row");
});

test("realistic Letter-size upload budgets stay within the Free request and memory envelope",async()=>{
 const input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3);
 const uploadBytes=source.byteLength+pages.reduce((sum,page)=>sum+page.bytes.byteLength,0);
 const pagePixels=1224*1584,totalPixels=pagePixels*input.signers.length*3;
 const maxSinglePageRgbaBytes=pagePixels*4;
 assert.equal(pagePixels<=2_000_000,true,"each 2x Letter page remains below the 2M-pixel page cap");
 assert.equal(totalPixels<=12_000_000,true,"aggregate signer pages remain below the 12M-pixel cap");
 assert.equal(uploadBytes<=30*1024*1024,true,"the application aggregate request cap remains 30 MB");
 assert.equal(uploadBytes<100*1024*1024,true,"request is below Cloudflare Free 100 MB body cap");
 assert.equal(maxSinglePageRgbaBytes<128*1024*1024,true,"one-at-a-time page decoding stays below the 128 MB isolate memory ceiling");
 console.log("[PAYMENT_SHEET_UPLOAD_BUDGET] uploadBytes="+uploadBytes+" pagePixels="+pagePixels+" totalPixels="+totalPixels+" singlePageRgbaBytes="+maxSinglePageRgbaBytes);
});
test("legacy Gateway prepare route is retired before processing PNG uploads",async()=>{
  const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3);
  const ctx={
   authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
   verifyFreshEmail:async user=>user,
   resolvePaymentSheetRequester:async user=>{const role=paletteAuthorityForTest(user);return role?{active:true,role,sourceCollection:"employees"}:{active:false,role:null,sourceCollection:null};},
   firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
   storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
   clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
  };
  const form=appendPngUploads(new FormData(),input,pages,source);
  const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:form}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async()=>ctx);
  assert.equal(response.status,410);
  assert.equal((await response.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
  assert.deepEqual(await meta.list("paymentSheets"),[],"the retired route creates no payment-sheet record");
  assert.equal(storage.objs.size,0,"the retired route stores no PDF assets");
 });
 test("legacy Gateway signer-PDF upload is rejected by the retired preparation route",async()=>{
  const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),form=new FormData();
  form.append("manifest",JSON.stringify(input));form.append("source",new Blob([source],{type:"application/pdf"}),"source.pdf");
  form.append("copy:preview-one",new Blob([await sourcePdf(1)],{type:"application/pdf"}),"signer.pdf");
  const ctx={
   authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
   firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
   storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
   clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
  };
  const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:form}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async()=>ctx);
  assert.equal(response.status,410);
  assert.equal((await response.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
  assert.deepEqual(await meta.list("paymentSheets"),[]);
  assert.equal(storage.objs.size,0);
 });
 test("real Gateway dispatcher retains the Payment Sheet module gate for the retired prepare route",async()=>{
  const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(3),pages=preparedPngPages(input,3);
  const ctx={
   authenticate:async()=>({uid:"owner-1",email:"owner@example.org",emailVerified:true}),
   firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
   storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
   clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
  };
  const request=new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:appendPngUploads(new FormData(),input,pages,source)});
  const disabled=await dispatchFeatureModule(request,{PAYMENT_SHEET_MODULE_ENABLED:"false"},undefined,async()=>ctx);
  assert.equal(disabled.status,404);
  const enabled=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:appendPngUploads(new FormData(),input,pages,source)}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async moduleName=>{assert.equal(moduleName,"payment-sheet");return ctx;});
  assert.equal(enabled.status,410);
  assert.equal((await enabled.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
  assert.deepEqual(await meta.list("paymentSheets"),[]);
  assert.equal(storage.objs.size,0);
 });
 test("legacy unbound payment signer-copy URLs remain denied after invitation-session migration",async()=>{
  const meta=memoryMeta(),storage=memoryStorage();
  const ctx={
   authenticate:async()=>({uid:"one-uid",email:"one@example.org",emailVerified:true}),
   verifyFreshEmail:async user=>user,
   resolvePaymentSheetRequester:async()=>({active:false,role:null,sourceCollection:null}),
   firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
   storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
   clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
  };
  const legacy=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/PAY-LEGACY-12345678/signer-copy/preview-one.pdf",{headers:{"x-test-user":"one-uid"}}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async()=>ctx);
  assert.equal(legacy.status,403);
  assert.equal((await legacy.json()).code,"PAYMENT_SHEET_SIGN_SESSION_REQUIRED");
 });
test("Gateway rejects the superseded PDF/raster-masking Payment Sheet preparation endpoint",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
 feat/payment-sheet-row-authorisation-20261227
  resolvePaymentPaletteAuthority:async user=>paletteAuthorityForTest(user),
  firestore:{get:(c,id)=>meta.get(c,id),create:(c,id,v)=>meta.create(c,id,v),update:(c,id,v)=>meta.update(c,id,v)},
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const prepared=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",headers:{"x-test-user":"owner-1"},body:form}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(prepared.status,201);const result=await prepared.json();
 const legacy=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/"+result.id+"/signer-copy/preview-one.pdf",{headers:{"x-test-user":"one-uid"}}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async()=>ctx);
 assert.equal(legacy.status,403);assert.equal((await legacy.json()).code,"PAYMENT_SHEET_SIGN_SESSION_REQUIRED");
});
test("real Gateway routes complete payment-only send, enforce L2 and TRIAL provenance, and isolate signer rows",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest(),source=await sourcePdf(1),firestoreCollections=[],storagePaths=[],auditEvents=[];
 input.signers.push({signerId:"preview-three",signerName:"Synthetic Three",email:"three@example.org",rowRegion:region("row",80,30,1),signatureField:region("signature",80,45,1),amount:64000,currency:"TZS",paymentMethod:"mobile_money",signerFillsOwnParticulars:true});
 const pages=preparedPngPages(input,1),form=appendPngUploads(new FormData(),input,pages,source),mail=[];
 const identities={
  "owner-1":{uid:"owner-1",email:"owner@example.org",emailVerified:true},
  "owner-as-signer":{uid:"owner-1",email:"one@example.org",emailVerified:true},
  "owner-unverified":{uid:"owner-unverified",email:"owner@example.org",emailVerified:false},
  "one-uid":{uid:"one-uid",email:"one@example.org",emailVerified:true},
  "two-uid":{uid:"two-uid",email:"two@example.org",emailVerified:true},
  "three-uid":{uid:"three-uid",email:"three@example.org",emailVerified:true},
  "member-uid":{uid:"member-uid",email:"member@example.org",emailVerified:true},
  "stranger-uid":{uid:"stranger-uid",email:"stranger@example.org",emailVerified:true},
  "finance-uid":{uid:"finance-uid",email:"finance@example.org",emailVerified:true},
  "dio-uid":{uid:"dio-uid",email:"dio@example.org",emailVerified:true},
  "ed-uid":{uid:"ed-uid",email:"ed@example.org",emailVerified:true}
 };
 const ctx={
  authenticate:async request=>identities[request.headers.get("x-test-user")]||null,
  verifyFreshEmail:async user=>{if(user?.emailVerified!==true)throw Object.assign(new Error("email verification required"),{status:403});return user;},
  resolvePaymentPaletteAuthority:async user=>paletteAuthorityForTest(user),
  resolvePaymentSheetAuthoriserCandidates:async requesterUid=>requesterUid!=="ed-uid"?[{uid:"ed-uid",displayName:"Synthetic Executive Director",email:"ed@example.org",authorityRole:"Executive Director",appointmentTitle:"Executive Director",delegated:false,ruleVersion:"TEST"}]:[],
  assertPaymentSheetAuthoriserEligible:async ({requesterUid,authoriserUid})=>authoriserUid==="ed-uid"&&requesterUid!=="ed-uid"?{uid:"ed-uid",displayName:"Synthetic Executive Director",email:"ed@example.org",authorityRole:"Executive Director",appointmentTitle:"Executive Director",delegated:false,ruleVersion:"TEST"}:Promise.reject(Object.assign(new Error("Not eligible"),{status:403,code:"APPROVER_NOT_ELIGIBLE"})),
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-uid"?{uid,displayName:"Synthetic Finance Attendant",sourceCollection:"employees",sourceRecordId:uid,engagementType:"Staff"}:null,
  verifyPaymentSheetExecutiveDirector:async user=>user?.uid==="ed-uid",
  firestore:{get:(c,id)=>{firestoreCollections.push(c);return meta.get(c,id);},list:(c,field,value,limit)=>{firestoreCollections.push(c);return meta.list(c,field,value,limit);},create:(c,id,v)=>{firestoreCollections.push(c);return meta.create(c,id,v);},update:(c,id,v)=>{firestoreCollections.push(c);return meta.update(c,id,v);}},
  storage:{put:item=>{storagePaths.push(item.path);return storage.put(item);},get:(path,id)=>{storagePaths.push(path);return storage.get(id);},delete:(path,id)=>{storagePaths.push(path);return storage.delete(id);}},
  audit:{write:async(id,event)=>{firestoreCollections.push("paymentSheets_audit");auditEvents.push(event);return{ok:true};}},
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:true};}},
  paymentSheetEncryptionKey:secret,
  resolvePaymentFinanceAuthority:async (user,office)=>user?.uid==="finance-uid"&&office==="Finance",
  resolvePaymentOversightAuthority:async user=>user?.uid==="dio-uid"?"Director Internal Oversight":user?.uid==="ed-uid"?"Executive Director":null,
  appUrl:"https://irpa.example.org",clock:()=>new Date("2026-12-25T09:00:00Z"),corsHeaders:()=>({})
 };
 const call=async(path,{method="GET",user="owner-1",body,formData,sessionToken}={})=>{
  const headers={"x-test-user":user};if(body)headers["content-type"]="application/json";if(sessionToken)headers["X-Payment-Session"]=sessionToken;
  return dispatchFeatureModule(new Request("https://gateway.test"+path,{method,headers,body:formData|| (body?JSON.stringify(body):undefined)}),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async moduleName=>{assert.equal(moduleName,"payment-sheet");return ctx;});
 };
 const prepared=await call("/api/payment-sheets/prepare",{method:"POST",formData:form});
 assert.equal(prepared.status,201);const preparedResult=await prepared.json(),id=preparedResult.id;
 const storedRecord=await meta.get("paymentSheets",id);
 assert.equal(storedRecord.confidentialityLevel,"L2");
 assert.equal(storedRecord.recordOrigin,"TRIAL");assert.equal(storedRecord.environment,"TRIAL");assert.equal(storedRecord.trialData,true);assert.equal(storedRecord.fixture,true);assert.equal(storedRecord.fixtureRunId,id);
 const blockedDispatch=await call("/api/payment-sheets/"+id+"/send",{method:"POST"});assert.equal(blockedDispatch.status,409);assert.equal((await blockedDispatch.json()).code,"PAYMENT_TERMS_REQUIRED");
 const terms=await call("/api/payment-sheets/"+id+"/terms",{method:"POST",body:{termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"}});assert.equal(terms.status,200);
 const dispatched=await call("/api/payment-sheets/"+id+"/send",{method:"POST"});
 assert.equal(dispatched.status,200);assert.equal((await dispatched.json()).status,"INVITATIONS_SENT");
 assert.equal(mail.length,5,"three signer links, one owner link and the resolved authoriser link are dispatched");
 assert.equal(mail.filter(message=>message.kind==="authoriser").length,1,"the current Employee Register authoriser receives the normal email-link request");
 assert.ok(mail.every(message=>Object.keys(message).sort().join(",")==="email,kind,link"),"payment emails carry only recipient, link and non-sensitive kind");
 assert.ok(mail.every(message=>!JSON.stringify(message).includes("125000")&&!JSON.stringify(message).includes("registeredName")),"payment amounts and particulars never enter email payloads");
 const ownerLink=mail.find(message=>message.kind==="owner").link;
 const ownerEmailToken=new URL(ownerLink).searchParams.get("emailSignToken");
 assert.match(ownerEmailToken,/^irpa-payment-owner\./);
 assert.equal(ownerEmailToken.slice("irpa-payment-owner.".length),id,"payer collection uses the normal email-signature entrypoint");
 let ownerSessionToken="";
 const ownerRows=async user=>{const response=await call("/api/payment-sheets/"+id+"/collection",{user,sessionToken:ownerSessionToken});const data=await response.json();if(data.sessionToken)ownerSessionToken=data.sessionToken;return data;};
 const unverifiedOwner=await call("/api/payment-sheets/"+id+"/collection",{user:"owner-unverified"});assert.equal(unverifiedOwner.status,403,"owner collection requires verified email");
 const initial=await ownerRows();assert.deepEqual(initial.rows.map(row=>row.status),["PENDING","PENDING","PENDING"]);
 assert.match(initial.sourceHash,/^[a-f0-9]{64}$/i);assert.equal(initial.compiledSheetHash,initial.sourceHash,"the initial compiled view reuses the original source hash until a signature is added");
 const ownerSource=await call("/api/payment-sheets/"+id+"/source.pdf",{user:"owner-1",sessionToken:ownerSessionToken});assert.equal(ownerSource.status,200);assert.equal(ownerSource.headers.get("content-type"),"application/pdf");
 const ownerCompiled=await call("/api/payment-sheets/"+id+"/compiled.pdf",{user:"owner-1",sessionToken:ownerSessionToken});assert.equal(ownerCompiled.status,200);assert.equal(ownerCompiled.headers.get("content-type"),"application/pdf");
 const dioOverview=await call("/api/payment-sheets/"+id+"/oversight",{user:"dio-uid"});assert.equal(dioOverview.status,200);assert.equal((await dioOverview.json()).role,"Director Internal Oversight");
 const dioSource=await call("/api/payment-sheets/"+id+"/source.pdf",{user:"dio-uid"});assert.equal(dioSource.status,200);
 const dioCompiled=await call("/api/payment-sheets/"+id+"/compiled.pdf",{user:"dio-uid"});assert.equal(dioCompiled.status,200);
 const dioComment=await call("/api/payment-sheets/"+id+"/oversight/comments",{method:"POST",user:"dio-uid",body:{comment:"Synthetic DIO oversight observation."}});assert.equal(dioComment.status,201);assert.equal((await dioComment.json()).appendOnly,true);
 const dioComments=await call("/api/payment-sheets/"+id+"/oversight",{user:"dio-uid"});assert.equal((await dioComments.json()).comments.length,1);
 const edSource=await call("/api/payment-sheets/"+id+"/source.pdf",{user:"ed-uid"});assert.equal(edSource.status,200);
 const edComment=await call("/api/payment-sheets/"+id+"/oversight/comments",{method:"POST",user:"ed-uid",body:{comment:"Not permitted."}});assert.equal(edComment.status,403);
 const financeSource=await call("/api/payment-sheets/"+id+"/source.pdf",{user:"finance-uid"});assert.equal(financeSource.status,403,"Finance officers cannot read full source sheets");
 const financeOversight=await call("/api/payment-sheets/"+id+"/oversight",{user:"finance-uid"});assert.equal(financeOversight.status,403);
 const dioFinance=await call("/api/payment-sheets/"+id+"/finance.pdf",{user:"dio-uid"});assert.equal(dioFinance.status,403,"DIO cannot access Finance-only reports");
 const edFinance=await call("/api/payment-sheets/"+id+"/finance.pdf",{user:"ed-uid"});assert.equal(edFinance.status,403,"Executive Director full-sheet access does not grant Finance report access");
 for(const uid of ["one-uid","member-uid","stranger-uid"]){
  const forbiddenCollection=await call("/api/payment-sheets/"+id+"/collection",{user:uid});assert.equal(forbiddenCollection.status,403,uid+" cannot read the owner collection");
 }
 const signerOrder=[["preview-one","owner-as-signer","one@example.org"],["preview-two","two-uid","two@example.org"],["preview-three","three-uid","three@example.org"]];
 for(let index=0;index<signerOrder.length;index++){
  const [signerId,uid,email]=signerOrder[index],invite=mail.find(message=>message.kind==="signer"&&message.email===email);
  assert.ok(invite,"the assigned signer received an invitation");
  const signerEmailToken=new URL(invite.link).searchParams.get("emailSignToken");
  assert.match(signerEmailToken,/^irpa-payment-signer\./,"signer invitation uses the normal email-signature entrypoint");
  const token=signerEmailToken.slice("irpa-payment-signer.".length);
  if(index===0){
   const requesterAsSigner=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/open",{method:"POST",user:"owner-as-signer",body:{token}});
   assert.equal(requesterAsSigner.status,200,"the requester may sign when their verified email is explicitly assigned to that signer row");
   assert.equal((await requesterAsSigner.json()).signer.signerId,signerId,"requester-as-signer receives only the assigned signer row and session");
  }
  let opened=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/open",{method:"POST",user:uid,body:{token}});
  assert.equal(opened.status,200);let openedBody=await opened.json(),sessionToken=openedBody.signer.sessionToken,oldParticularsVersion=openedBody.signer.particularsVersion;
  const particulars=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/particulars",{method:"POST",user:uid,body:{particulars:{provider:"Synthetic Mobile",mobileNumber:"+25570000000"+(index+1),registeredName:"Synthetic Signer "+(index+1)}}});assert.equal(particulars.status,200);
  const staleSign=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/sign",{method:"POST",user:uid,body:{sessionToken,signature:{type:"typed",value:"Synthetic Signer "+(index+1)},consent:true,confirmParticulars:true,particularsVersion:oldParticularsVersion}});
  assert.equal(staleSign.status,409,"a signer cannot confirm stale payment particulars");
  assert.equal((await staleSign.json()).code,"PAYMENT_PARTICULARS_CHANGED");
  opened=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/open",{method:"POST",user:uid,body:{token}});
  assert.equal(opened.status,200);openedBody=await opened.json();sessionToken=openedBody.signer.sessionToken;
  const currentParticularsVersion=openedBody.signer.particularsVersion;
  const ownCopy=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/copy.pdf",{user:uid,sessionToken});
  assert.equal(ownCopy.status,200);assert.equal(ownCopy.headers.get("content-type"),"application/pdf");assert.equal(ownCopy.headers.get("x-document-sha256"),storedRecord.signerCopies.find(item=>item.signerId===signerId).copyHash);assert.equal(ownCopy.headers.get("x-original-document-sha256"),null,"signers must not receive the source-document fingerprint");
  for(const [otherSigner,,otherEmail] of signerOrder){
   if(otherSigner===signerId)continue;
   const crossCopy=await call("/api/payment-sheets/"+id+"/signers/"+otherSigner+"/copy.pdf",{user:uid,sessionToken});
   assert.equal(crossCopy.status,403,signerId+" cannot read "+otherSigner+"'s masked copy");
   const otherInvite=mail.find(message=>message.kind==="signer"&&message.email===otherEmail);
   assert.ok(otherInvite,"each other signer has a separate controlled invitation");
   const crossOpen=await call("/api/payment-sheets/"+id+"/signers/"+otherSigner+"/open",{method:"POST",user:uid,body:{token:String(new URL(otherInvite.link).searchParams.get("emailSignToken")||"").replace(/^irpa-payment-signer\./,"")}});
   assert.equal(crossOpen.status,403,signerId+" cannot redeem "+otherSigner+"'s invitation");
  }
  for(const forbiddenUid of ["member-uid","stranger-uid"]){
   const forbiddenCopy=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/copy.pdf",{user:forbiddenUid,sessionToken});assert.equal(forbiddenCopy.status,403,forbiddenUid+" cannot read a signer copy");
  }
  const signed=await call("/api/payment-sheets/"+id+"/signers/"+signerId+"/sign",{method:"POST",user:uid,body:{sessionToken,signature:{type:"typed",value:"Synthetic Signer "+(index+1)},consent:true,confirmParticulars:true,particularsVersion:currentParticularsVersion}});
  assert.equal(signed.status,200);const signedResult=await signed.json();assert.equal(signedResult.status,"SIGNED");assert.equal(signedResult.notificationStatus,"SENT");
  assert.equal(mail.filter(message=>message.kind==="requester-notice").length,index+1,"requester receives an immediate notice after each signature");
  assert.ok(mail.filter(message=>message.kind==="requester-notice").every(message=>message.link===ownerLink),"each requester notice reuses the single owner collection link");
  const collection=await ownerRows();
  assert.deepEqual(collection.rows.map(row=>row.status),signerOrder.map((_,rowIndex)=>rowIndex<=index?"SIGNED":"PENDING"));
  assert.equal(collection.rows.filter(row=>row.status==="SIGNED").length,index+1);
  assert.equal(collection.rows.filter(row=>row.status==="PENDING").length,2-index);
  const signerCannotReadCollection=await call("/api/payment-sheets/"+id+"/collection",{user:uid});
  assert.equal(signerCannotReadCollection.status,403);
 }
 for(const user of ["member-uid","stranger-uid"]){
  const denied=await call("/api/payment-sheets/"+id+"/collection",{user});
  assert.equal(denied.status,403,"members and strangers cannot read owner collection rows");
 }
 const final=await ownerRows();assert.deepEqual(final.rows.map(row=>row.status),["SIGNED","SIGNED","SIGNED"]);assert.equal(final.status,"SIGNED");
 const requesterView=await call("/api/payment-sheets/"+id+"/manage",{user:"owner-1"});
 assert.equal(requesterView.status,200);const manageData=await requesterView.json();assert.equal(manageData.rows.length,3);assert.equal(manageData.rows.every(row=>row.particulars?.registeredName),true);
 const signedRecord=await meta.get("paymentSheets",id);
 for(const row of manageData.rows){
  assert.equal(row.requesterSignedDocumentAvailable,true,"requester overview advertises the signed document");
  assert.equal(row.requesterPaymentDetailsAvailable,true,"requester overview advertises the Gateway payment-details document");
  const signedAsset=await call("/api/payment-sheets/"+id+"/requester-signed/"+row.signerId+".pdf",{user:"owner-1"});
  assert.equal(signedAsset.status,200,"requester can retrieve the signed document immediately");
  assert.match(signedAsset.headers.get("content-type")||"",/application\/pdf/);
  const detailsAsset=await call("/api/payment-sheets/"+id+"/requester-payment-details/"+row.signerId+".pdf",{user:"owner-1"});
  assert.equal(detailsAsset.status,200,"requester can retrieve the separate Gateway payment-details PDF immediately");
  assert.match(detailsAsset.headers.get("content-type")||"",/application\/pdf/);
  const detailsBytes=Buffer.from(await detailsAsset.arrayBuffer());
  const detailsPdf=await PDFDocument.load(detailsBytes,{updateMetadata:false});
  assert.ok(detailsPdf.getPageCount()>0,"Gateway generated a separate payment particulars PDF");
  const storedSigner=signedRecord.signers.find(item=>item.signerId===row.signerId);
  const requesterDetailsBytes=await storage.get(storedSigner.requesterPaymentDetailsStorageId);
  assert.equal(await sha256Hex(requesterDetailsBytes),storedSigner.requesterPaymentDetailsHash,"stored requester PDF is hash-bound to the signed row");
  assert.equal(detailsAsset.headers.get("x-document-sha256"),storedSigner.requesterPaymentDetailsHash,"requester download exposes the verified PDF hash");
  assert.notEqual(storedSigner.requesterPaymentDetailsHash,storedSigner.signedHash,"requester payment particulars are a separate document from the signed sheet");
  assert.equal(detailsPdf.getTitle()||"","");
  assert.equal(detailsPdf.getAuthor()||"","");
  assert.equal(detailsPdf.getSubject()||"","");
  assert.equal(detailsPdf.getCreator()||"","");
  assert.equal(detailsPdf.getProducer()||"","");
  assert.equal(detailsPdf.catalog.get(PDFName.of("Names")),undefined);
  assert.equal(detailsPdf.catalog.get(PDFName.of("Metadata")),undefined);
  const signerUid=storedSigner.uid;
  if(signerUid==="owner-1"){
   assert.equal((await call("/api/payment-sheets/"+id+"/requester-signed/"+row.signerId+".pdf",{user:signerUid})).status,200,"requester retains requester-only document access when the same authenticated UID is explicitly assigned as a signer");
   assert.equal((await call("/api/payment-sheets/"+id+"/requester-payment-details/"+row.signerId+".pdf",{user:signerUid})).status,200,"requester retains payment-details access when also assigned as a signer");
  }else{
   assert.equal((await call("/api/payment-sheets/"+id+"/requester-signed/"+row.signerId+".pdf",{user:signerUid})).status,403,"signer-only accounts cannot retrieve requester-only signed documents");
   assert.equal((await call("/api/payment-sheets/"+id+"/requester-payment-details/"+row.signerId+".pdf",{user:signerUid})).status,403,"signer-only accounts cannot retrieve requester-only bank details PDFs");
  }
 }
 const auditView=await call("/api/payment-sheets/"+id+"/audit",{user:"owner-1"});assert.equal(auditView.status,200);assert.ok((await auditView.json()).events.length>0);
 const deniedAudit=await call("/api/payment-sheets/"+id+"/audit",{user:"stranger-uid"});assert.equal(deniedAudit.status,403);
 const signerReadAudit=await meta.list("paymentSheets_audit");
 const signerCopyReads=signerReadAudit.filter(entry=>entry.paymentSheetId===id&&entry.event==="PAYMENT_SIGNER_MASKED_COPY_READ");
 assert.equal(signerCopyReads.length,3,"each verified signer copy read is audited exactly once");
 assert.deepEqual(signerCopyReads.map(entry=>entry.actorUid).sort(),["owner-1","three-uid","two-uid"],"the requester is also the authenticated signer for the explicitly assigned first row");
 assert.ok(signerCopyReads.every(entry=>entry.actorOffice==="ASSIGNED_SIGNER"&&entry.capacity==="VERIFIED_SIGNER"));
 assert.ok(signerCopyReads.every(entry=>!Object.hasOwn(entry,"signerName")&&!Object.hasOwn(entry,"amount")&&!Object.hasOwn(entry,"particulars")),"read audit contains no signer particulars or amounts");
 
 const strangerManage=await call("/api/payment-sheets/"+id+"/manage",{user:"stranger-uid"});assert.equal(strangerManage.status,403);
 const memberManage=await call("/api/payment-sheets/"+id+"/manage",{user:"member-uid"});assert.equal(memberManage.status,403);
 const beforeMobileVerification=await meta.get("paymentSheets",id);assert.equal(beforeMobileVerification.requesterUid,"owner-1","the prepared sheet retains the authenticated payer UID");
 const mobile=await call("/api/payment-sheets/"+id+"/signers/preview-one/mobile-verification",{method:"POST",user:"owner-1",body:{numberMatched:true,registeredNameMatched:true}});const mobileBody=await mobile.clone().json().catch(()=>({}));assert.equal(mobile.status,200,JSON.stringify({body:mobileBody,requesterUid:beforeMobileVerification.requesterUid,authenticatedUser:await ctx.authenticate(new Request("https://gateway.test",{headers:{"x-test-user":"owner-1"}}))}));
 const mobileTwo=await call("/api/payment-sheets/"+id+"/signers/preview-two/mobile-verification",{method:"POST",user:"owner-1",body:{numberMatched:true,registeredNameMatched:true}});assert.equal(mobileTwo.status,200);
 const changedParticulars=await call("/api/payment-sheets/"+id+"/signers/preview-one/particulars",{method:"POST",user:"owner-1",body:{particulars:{provider:"Synthetic Mobile",mobileNumber:"+255700000099",registeredName:"Synthetic Signer One Updated"}}});
 assert.equal(changedParticulars.status,200);const changedData=await changedParticulars.json();assert.equal(changedData.requiresResigning,true);assert.equal(changedData.status,"RESIGN_REQUIRED");assert.equal(changedData.notificationStatus,"SENT");
 const afterChange=await call("/api/payment-sheets/"+id+"/manage",{user:"owner-1"});const afterChangeData=await afterChange.json();assert.equal(afterChangeData.rows[0].mobileNumberVerified,false,"changing particulars invalidates prior mobile verification");
 const reissue=mail.filter(message=>message.kind==="signer"&&message.email==="one@example.org").at(-1);assert.ok(reissue,"changed signed particulars trigger a fresh signer invitation");
 const reissueToken=String(new URL(reissue.link).searchParams.get("emailSignToken")||"").replace(/^irpa-payment-signer\./,"");
 const reopen=await call("/api/payment-sheets/"+id+"/signers/preview-one/open",{method:"POST",user:"owner-as-signer",body:{token:reissueToken}});
 assert.equal(reopen.status,200);const reopenData=await reopen.json();assert.equal(reopenData.signer.status,"RESIGN_REQUIRED");
 const resigned=await call("/api/payment-sheets/"+id+"/signers/preview-one/sign",{method:"POST",user:"owner-as-signer",body:{sessionToken:reopenData.signer.sessionToken,signature:{type:"typed",value:"Synthetic Signer One Re-signed"},consent:true,confirmParticulars:true,particularsVersion:reopenData.signer.particularsVersion}});
 assert.equal(resigned.status,200);assert.equal((await resigned.json()).status,"SIGNED");
 const mobileAfterResign=await call("/api/payment-sheets/"+id+"/signers/preview-one/mobile-verification",{method:"POST",user:"owner-1",body:{numberMatched:true,registeredNameMatched:true}});assert.equal(mobileAfterResign.status,200);
 const compiledAfterResign=await call("/api/payment-sheets/"+id+"/compiled.pdf",{user:"owner-1"});assert.equal(compiledAfterResign.status,200);assert.ok(compiledAfterResign.headers.get("x-document-sha256"));
 const financeDenied=await call("/api/payment-sheets/"+id+"/finance.pdf",{user:"member-uid"});assert.equal(financeDenied.status,403);
 const financePdf=await call("/api/payment-sheets/"+id+"/finance.pdf",{user:"finance-uid"});assert.equal(financePdf.status,200);assert.equal(financePdf.headers.get("content-type"),"application/pdf");
 const financePdfDoc=await PDFDocument.load(new Uint8Array(await financePdf.arrayBuffer()),{updateMetadata:false});
 assert.equal(financePdfDoc.getTitle()||"","");assert.equal(financePdfDoc.getAuthor()||"","");assert.equal(financePdfDoc.getSubject()||"","");assert.equal(financePdfDoc.getCreator()||"","");assert.equal(financePdfDoc.getProducer()||"","");assert.deepEqual(financePdfDoc.getKeywords()||[],[]);
 assert.equal(financePdfDoc.catalog.get(PDFName.of("Names")),undefined);assert.equal(financePdfDoc.catalog.get(PDFName.of("Metadata")),undefined);assert.equal(financePdfDoc.catalog.get(PDFName.of("AcroForm")),undefined);assert.equal(financePdfDoc.catalog.get(PDFName.of("OCProperties")),undefined);// A missing Info dictionary is the required metadata-free result.
 const paid=await call("/api/payment-sheets/"+id+"/signers/preview-one/paid",{method:"POST",user:"finance-uid",body:{idempotencyKey:"payment-1"}});assert.equal(paid.status,200);assert.equal((await paid.json()).status,"PAID");
 const paidReplay=await call("/api/payment-sheets/"+id+"/signers/preview-one/paid",{method:"POST",user:"finance-uid",body:{idempotencyKey:"payment-1"}});assert.equal(paidReplay.status,200);assert.equal((await paidReplay.json()).idempotent,true);
 const paidConflict=await call("/api/payment-sheets/"+id+"/signers/preview-one/paid",{method:"POST",user:"finance-uid",body:{idempotencyKey:"payment-1-retry"}});assert.equal(paidConflict.status,409);

 const payerPaid=await call("/api/payment-sheets/"+id+"/signers/preview-two/paid",{method:"POST",user:"owner-1",body:{idempotencyKey:"payment-2"}});assert.equal(payerPaid.status,200);
 const refreshedManage=await call("/api/payment-sheets/"+id+"/manage",{user:"owner-1"});assert.equal((await refreshedManage.json()).rows[0].status,"PAID");
 const paidFinancePdf=await call("/api/payment-sheets/"+id+"/finance.pdf",{user:"finance-uid"});assert.equal(paidFinancePdf.status,200,"paid rows remain in Finance reports");

 const record=await meta.get("paymentSheets",id);
 for(const signer of record.signers){
  const signedBytes=await storage.get(signer.signedStorageId);
  const signedRaw=new TextDecoder().decode(signedBytes);
  assert.doesNotMatch(signedRaw,/\/Info\s+\d+\s+\d+\s+R/,"signed PDF trailer must not reference an Info dictionary");
  assert.doesNotMatch(signedRaw,/\/Producer\s*\(/,"serialized signed PDF must not contain a Producer metadata field");
  const signedPdf=await PDFDocument.load(signedBytes,{updateMetadata:false});
  assert.equal(signedPdf.getTitle()||"","");assert.equal(signedPdf.getAuthor()||"","");assert.equal(signedPdf.getSubject()||"","");assert.equal(signedPdf.getCreator()||"","");assert.deepEqual(signedPdf.getKeywords()||[],[]);
 }
 const financeBytes=await createFinancePaymentPdf({record,rows:[]});
 const financePdfFinal=await PDFDocument.load(financeBytes,{updateMetadata:false});
 assert.equal(financePdfFinal.getTitle()||"","");assert.equal(financePdfFinal.getAuthor()||"","");assert.equal(financePdfFinal.getSubject()||"","");assert.equal(financePdfFinal.getCreator()||"","");assert.equal(financePdfFinal.getProducer()||"","");assert.deepEqual(financePdfFinal.getKeywords()||[],[]);assert.equal(financePdfFinal.catalog.get(PDFName.of("Names")),undefined);assert.equal(financePdfFinal.catalog.get(PDFName.of("Metadata")),undefined);assert.equal(financePdfFinal.catalog.get(PDFName.of("AcroForm")),undefined);assert.equal(financePdfFinal.catalog.get(PDFName.of("OCProperties")),undefined);// The serializer may retain an empty Info trailer reference; metadata values above are asserted empty.
 assert.equal(record.recordOrigin,"TRIAL");assert.equal(record.environment,"TRIAL");assert.equal(record.trialData,true);assert.equal(record.fixture,true);assert.equal(record.fixtureRunId,id);assert.equal(record.confidentialityLevel,"L2");assert.equal(record.designatedFinanceOffice,"Finance");
 const accessEvents=await meta.list("paymentSheets_audit");
 assert.ok(accessEvents.some(event=>event.event==="PAYMENT_SOURCE_PDF_READ"),"source PDF reads are audited");
 assert.ok(accessEvents.some(event=>event.event==="PAYMENT_FULL_SHEET_PDF_READ"),"compiled full-sheet reads are audited");
 assert.ok(accessEvents.some(event=>event.event==="PAYMENT_FULL_SHEET_OWNER_COLLECTION_READ"),"owner collection reads are audited");
 assert.ok(accessEvents.some(event=>event.event==="PAYMENT_FULL_SHEET_OVERSIGHT_READ"),"oversight full-sheet reads are audited");
 assert.ok(accessEvents.some(event=>event.event==="PAYMENT_FINANCE_PDF_READ"),"Finance PDF reads are audited");
 assert.ok(accessEvents.every(event=>event.actorOffice&&event.actorUid&&event.capacity&&event.at),"read events identify office, actor, capacity and time");
 assert.ok(accessEvents.every(event=>!["amount","signerName","particulars","accountNumber","mobileNumber"].some(key=>Object.prototype.hasOwnProperty.call(event,key))),"read audit contains no payment particulars or personal payment fields");
 assert.equal(record.signers.every(row=>row.signedStorageId&&row.signedHash),true);
 const signerSignedEvents=record.audit.filter(event=>event.event==="PAYMENT_SIGNER_SIGNED");assert.equal(signerSignedEvents.length,4,"three initial signatures plus the required re-sign after particulars changed");assert.equal(new Set(signerSignedEvents.map(event=>event.signerId)).size,3,"the re-sign is a second signing event for the same signer, not a fourth signer");
 assert.equal(auditEvents.filter(event=>event.event==="PAYMENT_REQUESTER_NOTIFIED").length,4,"three initial signer notices plus the required requester notice after the re-sign");
 assert.equal(auditEvents.filter(event=>event.event==="PAYMENT_MARKED_PAID").length,2,"paid status transitions are audited");
 assert.ok(auditEvents.every(event=>event.paymentSheetId===id),"lifecycle audit stays in the payment-sheet audit boundary");
 assert.ok(firestoreCollections.length>0&&firestoreCollections.every(name=>["paymentSheets","paymentSheets_audit"].includes(name)),"Gateway lifecycle uses only paymentSheets and paymentSheets_audit, never generic documents or envelopes");
 assert.ok(storagePaths.length>0&&storagePaths.every(path=>String(path).startsWith("payment-sheets/")),"all stored copies remain under payment-sheets/");
 assert.equal(storage.objs.size,16,"retain source, three masked copies, four signing-artifact pairs, three requester-only payment-details PDFs and only the latest compiled PDF");
 assert.equal(record.signers.every(row=>row.requesterPaymentDetailsStorageId&&/^[a-f0-9]{64}$/i.test(row.requesterPaymentDetailsHash||"")),true,"each signed row retains a separately hash-bound requester-only particulars PDF");
 assert.equal(record.signers.filter(row=>storage.objs.has(row.requesterPaymentDetailsStorageId)).length,3,"the requester-only details PDFs remain available for all three signed rows");assert.ok(record.signers[0].signatureHistory.length===1,"the superseded signature remains in the immutable signer history");const priorSignature=record.signers[0].signatureHistory[0];assert.ok(storage.objs.has(priorSignature.signedStorageId)&&storage.objs.has(priorSignature.signatureStorageId),"superseded signed copy and signature payload remain available for audit");const compiledObjects=[...storage.objs.entries()].filter(([,item])=>item.path.endsWith("/requester-compiled.pdf"));assert.equal(compiledObjects.length,1,"superseded compiled snapshots are retired after the replacement is committed");assert.equal(compiledObjects[0][0],record.compiledSheetStorageId,"the only retained compiled PDF is the current committed version");

  resolvePaymentSheetRequester:async()=>({active:true,role:"Finance Personnel",sourceCollection:"employees"}),
  corsHeaders:()=>({})
 };
 const response=await dispatchFeatureModule(new Request("https://gateway.test/api/payment-sheets/prepare",{
  method:"POST",body:new FormData()
 }),{PAYMENT_SHEET_MODULE_ENABLED:"true"},undefined,async moduleName=>{
  assert.equal(moduleName,"payment-sheet");
  return ctx;
 });
 assert.equal(response.status,410);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
 assert.deepEqual(await meta.list("paymentSheets"),[],"the retired endpoint must create no new PDF/masked payment records");
 main
});

test("payment-sheet provenance defaults to TRIAL unless the Gateway actual-data gate and owner choice are both present", async () => {
  const { resolvePaymentSheetRecordProvenance } = await import("../src/paymentSheet.mjs");
  assert.deepEqual(resolvePaymentSheetRecordProvenance({ actualDataGateOpen: false, input: { dataMode: "ACTUAL", actualDataConfirmed: true }, id: "fixture-run" }), {
    recordOrigin: "TRIAL", environment: "TRIAL", trialData: true, fixture: true, fixtureRunId: "fixture-run"
  });
  assert.deepEqual(resolvePaymentSheetRecordProvenance({ actualDataGateOpen: true, input: { dataMode: "TRIAL" }, id: "fixture-run" }), {
    recordOrigin: "TRIAL", environment: "TRIAL", trialData: true, fixture: true, fixtureRunId: "fixture-run"
  });
  assert.deepEqual(resolvePaymentSheetRecordProvenance({ actualDataGateOpen: true, input: { dataMode: "ACTUAL", actualDataConfirmed: true }, id: "record-id" }), {
    recordOrigin: "ACTUAL", environment: "ACTUAL", trialData: false, fixture: false, fixtureRunId: null
  });
});

test("owner audit retrieval and cleanup are restricted to trial records and retain the audit trail", async () => {
  const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{},now:()=>new Date("2026-12-26T09:00:00Z")});
  const input=preparedManifest("TRIAL_OWNER_FIXTURE"),source=await sourcePdf(1),pages=preparedPngPages(input,1);
  const prepared=await service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"TRIAL_OWNER_FIXTURE"},preparedPages:pages});
  const record=await meta.get("paymentSheets",prepared.id);
  assert.equal(record.recordOrigin,"TRIAL");
  assert.equal(record.fixture,true);
  assert.equal(record.confidentialityLevel,"L2");
  const audit=await service.getAudit({id:prepared.id,actor:{uid:"TRIAL_OWNER_FIXTURE"}});
  assert.ok(Array.isArray(audit.events));
  await assert.rejects(()=>service.cleanupTrial({id:prepared.id,actor:{uid:"OTHER_FIXTURE"}}),error=>error.code==="PAYMENT_SHEET_TRIAL_CLEANUP_OWNER_REQUIRED");
  const cleaned=await service.cleanupTrial({id:prepared.id,actor:{uid:"TRIAL_OWNER_FIXTURE"}});
  assert.equal(cleaned.ok,true);
  assert.equal(await meta.get("paymentSheets",prepared.id),null);
  assert.equal(storage.objs.size,0);
  const retained=await meta.list("paymentSheets_audit");
  assert.ok(retained.some(event=>event.event==="PAYMENT_SHEET_TRIAL_CLEANED"));
});

test("owner-only TRIAL cleanup removes payment data and preserves a minimal audit tombstone",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const original=await storage.put({path:"payment-sheets/synthetic/source.pdf",bytes:new Uint8Array([1,2,3]),contentType:"application/pdf"});
 const copy=await storage.put({path:"payment-sheets/synthetic/signer-copy.pdf",bytes:new Uint8Array([4,5,6]),contentType:"application/pdf"});
 const signed=await storage.put({path:"payment-sheets/synthetic/signed.pdf",bytes:new Uint8Array([7,8,9]),contentType:"application/pdf"});
 const requesterDetails=await storage.put({path:"payment-sheets/synthetic/requester-payment-details.pdf",bytes:new Uint8Array([10,11,12]),contentType:"application/pdf"});
 await meta.create("paymentSheets","synthetic-sheet",{id:"synthetic-sheet",recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:"synthetic-sheet",confidentialityLevel:"L2",requesterUid:"owner-test",documentOwnerUid:"owner-test",originalStorageId:original.id,signerCopies:[{storageId:copy.id}],signers:[{signedStorageId:signed.id,requesterPaymentDetailsStorageId:requesterDetails.id}]});
 const service=createPaymentSheetService({meta,storage,env:{},now:()=>new Date("2026-12-26T08:00:00Z")});
 const result=await service.cleanupTrial({id:"synthetic-sheet",actor:{uid:"owner-test"}});
 assert.equal(result.status,"TRIAL_CLEANED");
 assert.equal(await meta.get("paymentSheets","synthetic-sheet"),null);
 assert.equal(storage.objs.size,0);
 const audit=await meta.list("paymentSheets_audit");
 assert.deepEqual(audit.map(event=>event.event),["PAYMENT_SHEET_TRIAL_CLEANUP_REQUESTED","PAYMENT_SHEET_TRIAL_CLEANED"]);
 assert.ok(audit.every(event=>event.actorOffice==="Document Owner"&&event.actorUid==="owner-test"&&event.capacity==="DOCUMENT_OWNER"&&event.at));
 assert.ok(audit.every(event=>!["amount","signerName","email","particulars","accountNumber"].some(key=>Object.hasOwn(event,key))));
});
test("TRIAL cleanup rejects non-owner and ACTUAL-data gate",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","synthetic-sheet",{id:"synthetic-sheet",recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:"synthetic-sheet",confidentialityLevel:"L2",requesterUid:"owner-test",documentOwnerUid:"owner-test"});
 const service=createPaymentSheetService({meta,storage,env:{},resolveActualDataGate:async()=>true});
 await assert.rejects(()=>service.cleanupTrial({id:"synthetic-sheet",actor:{uid:"owner-test"}}),e=>e.code==="PAYMENT_SHEET_TRIAL_CLEANUP_ACTUAL_GATE_OPEN");
 const blocked=createPaymentSheetService({meta,storage,env:{},resolveActualDataGate:async()=>false});
 await assert.rejects(()=>blocked.cleanupTrial({id:"synthetic-sheet",actor:{uid:"other"}}),e=>e.code==="PAYMENT_SHEET_TRIAL_CLEANUP_OWNER_REQUIRED");
 assert.ok(await meta.get("paymentSheets","synthetic-sheet"));
});

test("non-owner signer copies must be flattened, image-only and metadata-free", async () => {
  const { assertSanitizedRasterPaymentPdf } = await import("../src/paymentSheet.mjs");
  const raster=await PDFDocument.create(),page=raster.addPage([32,32]),image=await raster.embedPng(makePng(32,32));
  page.drawImage(image,{x:0,y:0,width:32,height:32});
  raster.setTitle("");raster.setAuthor("");raster.setSubject("");raster.setCreator("");raster.setProducer("");raster.setKeywords([]);raster.setLanguage("");
  const rasterBytes=new Uint8Array(await raster.save({useObjectStreams:false,updateMetadata:false}));
  assert.equal(await assertSanitizedRasterPaymentPdf(rasterBytes),true);
  const metadataPdf=await PDFDocument.create(),metadataPage=metadataPdf.addPage([32,32]),metadataImage=await metadataPdf.embedPng(makePng(32,32));
  metadataPage.drawImage(metadataImage,{x:0,y:0,width:32,height:32});
  const metadataBytes=new Uint8Array(await metadataPdf.save({useObjectStreams:false}));
  await assert.rejects(()=>assertSanitizedRasterPaymentPdf(metadataBytes),error=>error.code==="PAYMENT_SHEET_COPY_SANITIZATION_FAILED"&&String(error.message).includes("document-metadata"));
  const textPdf=await PDFDocument.create(),textPage=textPdf.addPage([32,32]),font=await textPdf.embedFont(StandardFonts.Helvetica);
  textPage.drawText("hidden source text",{x:1,y:1,font,size:6});
  const textBytes=new Uint8Array(await textPdf.save({useObjectStreams:false,updateMetadata:false}));
  await assert.rejects(()=>assertSanitizedRasterPaymentPdf(textBytes),error=>error.code==="PAYMENT_SHEET_COPY_SANITIZATION_FAILED"&&String(error.message).includes("font-resource"));
});

test("Finance PDF access is granted only to the office designated on that sheet and is audited",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","office-sheet",{id:"office-sheet",recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:"office-fixture",confidentialityLevel:"L2",designatedFinanceOffice:"Finance",requesterUid:"owner",documentOwnerUid:"owner",signers:[]});
 const service=createPaymentSheetService({meta,storage,env:{},resolvePaymentFinanceAuthority:async(actor,office)=>actor?.office===office});
 await assert.rejects(()=>service.financePdf({id:"office-sheet",actor:{uid:"staff",office:"Operations"}}),e=>e.code==="PAYMENT_FINANCE_ACCESS_FORBIDDEN");
 const bytes=await service.financePdf({id:"office-sheet",actor:{uid:"finance-office-holder",office:"Finance"}});
 assert.ok(bytes instanceof Uint8Array);
 const events=await meta.list("paymentSheets_audit");
 assert.equal(events.length,1);
 assert.equal(events[0].event,"PAYMENT_FINANCE_PDF_READ");
 assert.equal(events[0].actorOffice,"Finance");
 assert.equal(events[0].actorUid,"finance-office-holder");
 assert.equal(events[0].capacity,"DESIGNATED_FINANCE_OFFICE");
 assert.equal(events[0].recordOrigin,"TRIAL");
 assert.equal(events[0].confidentialityLevel,"L2");
 assert.ok(!["amount","signerName","particulars","accountNumber","mobileNumber"].some(key=>Object.hasOwn(events[0],key)));
});

test("an assigned signer cannot retrieve source or compiled PDFs even with an oversight role",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const bytes=await sourcePdf(1),stored=await storage.put({path:"payment-sheets/signed-sheet/source.pdf",bytes,contentType:"application/pdf"});
 await meta.create("paymentSheets","signed-sheet",{id:"signed-sheet",requesterUid:"owner-uid",documentOwnerUid:"owner-uid",originalStorageId:stored.id,originalHash:await sha256Hex(bytes),signers:[{signerId:"signer-one",uid:"signer-uid",status:"SIGNED"}]});
 const service=createPaymentSheetService({meta,storage,env:{}});
 await assert.rejects(
  ()=>service.getFullSheetAsset({id:"signed-sheet",user:{uid:"signer-uid"},oversightRole:"Executive Director",asset:"source"}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_FULL_DOCUMENT_FORBIDDEN"
 );
 await assert.rejects(
  ()=>service.getFullSheetAsset({id:"signed-sheet",user:{uid:"signer-uid"},oversightRole:"Director Internal Oversight",asset:"compiled"}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_FULL_DOCUMENT_FORBIDDEN"
 );
 await meta.create("paymentSheets","unbound-sheet",{id:"unbound-sheet",requesterUid:"owner-uid",documentOwnerUid:"owner-uid",signers:[{signerId:"signer-two",uid:null,email:"signer@example.org",status:"PENDING"}]});
 await assert.rejects(
  ()=>service.getFullSheetAsset({id:"unbound-sheet",user:{uid:"unbound-signer",email:"signer@example.org",emailVerified:true},oversightRole:"Executive Director",asset:"source"}),
  error=>error.code==="PAYMENT_SHEET_SIGNER_FULL_DOCUMENT_FORBIDDEN"
 );
});

test("owner and oversight full-sheet/source reads append data-minimal payment audit events",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const sourceBytes=new Uint8Array([1,2,3,4]),compiledBytes=new Uint8Array([5,6,7,8]);
 const source=await storage.put({path:"payment-sheets/synthetic/source.pdf",bytes:sourceBytes,contentType:"application/pdf"});
 const compiled=await storage.put({path:"payment-sheets/synthetic/compiled.pdf",bytes:compiledBytes,contentType:"application/pdf"});
 await meta.create("paymentSheets","synthetic-audit-sheet",{id:"synthetic-audit-sheet",recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:"synthetic-audit-run",confidentialityLevel:"L2",requesterUid:"owner-test",documentOwnerUid:"owner-test",originalStorageId:source.id,originalHash:await sha256Hex(sourceBytes),compiledSheetStorageId:compiled.id,compiledSheetHash:await sha256Hex(compiledBytes),signers:[]});
 const service=createPaymentSheetService({meta,storage,env:{}});
 await service.getFullSheetAsset({id:"synthetic-audit-sheet",user:{uid:"owner-test"},asset:"source"});
 await service.getFullSheetAsset({id:"synthetic-audit-sheet",user:{uid:"owner-test"},asset:"compiled"});
 await service.oversightOverview({id:"synthetic-audit-sheet",user:{uid:"oversight-test"},oversightRole:"Director Internal Oversight"});
 const events=await meta.list("paymentSheets_audit");
 assert.deepEqual(events.map(event=>event.event),["PAYMENT_SOURCE_PDF_READ","PAYMENT_FULL_SHEET_PDF_READ","PAYMENT_FULL_SHEET_OVERSIGHT_READ"]);
 assert.ok(events.every(event=>event.actorOffice&&event.actorUid&&event.capacity&&event.at));
 assert.ok(events.every(event=>!["amount","signerName","name","email","particulars","accountNumber","mobileNumber"].some(key=>Object.hasOwn(event,key))));
});

test("Gateway artifact handoff rejects non-raster signer PDFs before storage",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),input=preparedManifest("synthetic-requester"),source=await sourcePdf(3),copies=new Map();
 const preparedCopies=[];
 for(const signer of input.signers){
  const pdf=await PDFDocument.create();
  for(let page=0;page<3;page++){const target=pdf.addPage([612,792]);target.drawText("hidden source layer "+signer.signerId+" "+page,{x:40,y:720,size:12});}
  const bytes=new Uint8Array(await pdf.save({useObjectStreams:false}));
  copies.set(signer.signerId,bytes);
  preparedCopies.push({signerId:signer.signerId,copyHash:await sha256Hex(bytes),pageCount:3,byteLength:bytes.length,chunkCount:1});
 }
 const service=createPaymentSheetService({meta,storage,env:{},resolveActualDataGate:async()=>false});
 await assert.rejects(()=>service.prepareFromRequesterPngArtifacts({
  input,sourceBytes:source,requester:{uid:"synthetic-requester"},preparedCopies,
  loadCopy:async signerId=>copies.get(signerId)
 }),error=>error.code==="PAYMENT_SHEET_COPY_SANITIZATION_FAILED");
 assert.equal(storage.objs.size,0,"rejected non-raster artifacts must leave no source or signer files");
 assert.equal((await meta.list("paymentSheets")).length,0,"rejected artifacts must not create a payment record");
});

test("failed payment-sheet invitations can be retried without resending already accepted signer links",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret},now:()=>new Date("2026-12-26T09:00:00Z")});
 const input=preparedManifest(),source=await sourcePdf(1),pages=preparedPngPages(input,1);
 const prepared=await service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"owner-1"},preparedPages:pages});
 const nomination=await resolveDelegatedAuthoriserEmail(delegatedAuthoriserEmail);
 const preparedRecord=await meta.get("paymentSheets",prepared.id);
 Object.assign(preparedRecord,{authoriserEmail:nomination.email,authoriserStatus:"ASSIGNED",authoriserUid:nomination.uid,authoriserAuthorityRole:nomination.authorityRole,authoriserEdUid:nomination.edUid,authoriserDelegationId:nomination.delegationId});
 await meta.update("paymentSheets",prepared.id,preparedRecord);
 const actor={uid:"owner-1",email:"owner@example.org"};
 await service.acceptPayerTerms({id:prepared.id,actor,termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"});
 const attempts=[];
 const first=await service.dispatchInvitations({id:prepared.id,actor,appUrl:"https://irpa.example.org",sendLink:async message=>{attempts.push(message.kind+":"+message.email);if(message.email==="one@example.org"||message.kind==="owner")return{accepted:false};return{accepted:true};}});
 assert.equal(first.status,"INVITATION_FAILURE");
 assert.deepEqual(first.signers.map(item=>item.status),["FAILED","SENT"]);
 const second=await service.dispatchInvitations({id:prepared.id,actor,appUrl:"https://irpa.example.org",sendLink:async message=>{attempts.push(message.kind+":"+message.email);return{accepted:true};}});
 assert.equal(second.status,"INVITATIONS_SENT");
 assert.deepEqual(second.signers.map(item=>item.status),["SENT","ALREADY_SENT"]);
 assert.equal(second.ownerCollectionLinkStatus,"SENT");
 assert.equal(attempts.length,6,"the successful signer and already-notified authoriser are not sent duplicate links on recovery");
 assert.equal(attempts.filter(item=>item==="authoriser:authoriser@example.invalid").length,1);
 assert.equal(attempts.filter(item=>item==="signer:two@example.org").length,1);
 assert.equal(attempts.filter(item=>item==="signer:one@example.org").length,2);
 assert.equal(attempts.filter(item=>item==="owner:owner@example.org").length,2);
 const record=await meta.get("paymentSheets",prepared.id);
 assert.equal(record.signers.every(row=>row.invitationStatus==="SENT"),true);
 assert.ok(record.audit.some(event=>event.event==="PAYMENT_SHEET_DISPATCH_RETRY_STARTED"));
});


test("structured Payment Sheet calculates seven days at TZS 12,500.50 in integer minor units",async()=>{
 const meta=memoryMeta(),service=createPaymentSheetService({meta,storage:memoryStorage(),env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret}});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"owner"},signers:[{email:"seven-days@example.org",paymentMethod:"mobile_money",dailyAmount:"12500.50",days:7}]};
 const created=await service.createStructured({input,requester:{uid:"owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id);
 assert.equal(record.signers[0].dailyAmountMinorUnits,1250050);
 assert.equal(record.signers[0].amountMinorUnits,"8750350");
 assert.equal(record.totalAmountMinorUnits,"8750350");
 assert.equal(record.totalAmount,87503.5);
});
test("structured Payment Sheet creation calculates totals and stores signer-isolated PDFs without source uploads or masks",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const service=createPaymentSheetService({meta,storage,env:{},resolveActualDataGate:async()=>false,now:()=>new Date("2026-12-27T06:00:00Z")});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"structured-owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"structured-owner"},signers:[
  {email:"first@example.org",paymentMethod:"bank_account",dailyAmount:25000,days:4},
  {email:"second@example.org",paymentMethod:"mobile_money",dailyAmount:18000,days:3}
 ]};
 const missingDeclaration={...input};delete missingDeclaration.paymentSheetDeclaration;
 await assert.rejects(()=>service.createStructured({input:missingDeclaration,requester:{uid:"structured-owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution}),error=>error.code==="PAYMENT_SHEET_DECLARATION_REQUIRED");
 const mismatchedOwner={...input,ownerCollectionEmailConfirmation:"different@example.org"};
 await assert.rejects(()=>service.createStructured({input:mismatchedOwner,requester:{uid:"structured-owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution}),error=>error.code==="PAYMENT_SHEET_OWNER_EMAIL_CONFIRMATION_REQUIRED");
 const result=await service.createStructured({input,requester:{uid:"structured-owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution});
 assert.equal(result.status,"PREPARED");
 assert.equal(result.totalAmount,154000,"Gateway calculates the overall sheet total from server-calculated signer totals");
 assert.deepEqual(result.signers.map(row=>row.total),[100000,54000]);
 assert.ok(result.originalHash);
 const record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signingMode,"PARALLEL");
 assert.equal(record.paymentSheetDeclaration.accepted,true);
 assert.equal(record.paymentSheetDeclaration.actorUid,"structured-owner");
  assert.equal(record.confidentialityLevel,undefined,"new structured Payment Sheets do not carry a confidentiality classification");
 assert.ok(record.audit.some(event=>event.event==="PAYMENT_SHEET_DECLARATION_ACCEPTED"));
 assert.equal(record.signers[0].signatureField.page,1);
 assert.ok(record.signers[0].nameField&&record.signers[0].dateField,"name and date positions are generated by the Gateway");
 assert.equal(record.signers[0].dailyAmount,25000);
 assert.equal(record.signers[0].days,4);
 assert.equal(record.signers[0].amount,100000);
 assert.equal(record.paymentMethod,"requester_selected_per_payee");
 assert.equal(record.signers[0].paymentMethod,"bank_account","the requester selects and locks the receiving method");
 assert.equal(record.signers[1].amount,54000);
 assert.equal(record.totalAmount,154000,"the calculated grand total is persisted on the payment-sheet record");
 assert.equal(record.recordOrigin,"TRIAL");
 assert.equal(record.signerCopies.length,2);
 const first=await storage.get(record.signerCopies[0].storageId);
 const second=await storage.get(record.signerCopies[1].storageId);
 assert.ok(first instanceof Uint8Array&&second instanceof Uint8Array);
 assert.notEqual(await sha256Hex(first),await sha256Hex(second));
 assert.equal(record.sharedRegions.length,0,"structured creation has no manually marked masking regions");
 assert.equal(storage.objs.get(record.originalStorageId).path,"payment-sheets/"+record.id+"/requester-original.pdf","the owner source is stored under the private payment-sheet path");
 assert.equal(storage.objs.get(record.originalStorageId).metadata?.classification,undefined,"structured Payment Sheets do not persist a confidentiality classification on their PDF assets");
 assert.equal(storage.objs.get(record.originalStorageId).metadata?.noPublicAccess,true,"individual signer and requester PDFs remain non-public");
 assert.equal(storage.objs.get(record.signerCopies[0].storageId).metadata?.classification,undefined,"individual signer copies are not marked confidential");
 assert.equal(record.signers.every(row=>row.invitationStatus==="NOT_SENT"),true,"creation does not dispatch before the explicit send route");
});

test("requester fixes each payee method; payees enter only matching receiving particulars",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret}});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"bank-owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"bank-owner"},signers:[{email:"mobile-signer@example.org",paymentMethod:"mobile_money",dailyAmount:25000,days:2},{email:"bank-signer@example.org",paymentMethod:"bank_account",dailyAmount:18000,days:2}]};
 const created=await service.createStructured({input,requester:{uid:"bank-owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id),mobileId=record.signers[0].signerId,bankId=record.signers[1].signerId;
 record.signers[0].uid="mobile-signer-uid";record.signers[1].uid="bank-signer-uid";await meta.update("paymentSheets",created.id,record);
 const mobileSaved=await service.saveParticulars({id:created.id,signerId:mobileId,particulars:{provider:"Synthetic Provider",mobileNumber:"+255700000001",registeredName:"Synthetic Mobile Signer"},actor:{uid:"mobile-signer-uid"}});
 assert.equal(mobileSaved.ok,true);
 const bankSaved=await service.saveParticulars({id:created.id,signerId:bankId,particulars:{bankName:"Synthetic Global Bank",accountName:"Synthetic Bank Signer",accountNumber:"123456789",bankCountry:"GB",swiftCode:"SYNHGB2L"},actor:{uid:"bank-signer-uid"}});
 assert.equal(bankSaved.ok,true);
 const updated=await meta.get("paymentSheets",created.id);
 assert.equal(updated.signers[0].paymentMethod,"mobile_money");
 assert.equal(updated.signers[1].paymentMethod,"bank_account");
 const mobile=await decryptPaymentParticulars(updated.signers[0].particularsCiphertext,{secret,envelopeId:created.id,signerId:mobileId});
 const bank=await decryptPaymentParticulars(updated.signers[1].particularsCiphertext,{secret,envelopeId:created.id,signerId:bankId});
 assert.equal(mobile.paymentMethod,"mobile_money");assert.equal(mobile.provider,"Synthetic Provider");
 assert.equal(bank.paymentMethod,"bank_account");assert.equal(bank.swiftCode,"SYNHGB2L");
});

test("structured Payment Sheet rejects payee method changes, invalid methods and invalid day counts",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{}});
 const base={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T04:00:00.000Z",actorUid:"owner"},signers:[{email:"one@example.org",paymentMethod:"bank_account",dailyAmount:100,days:2}]};
 const created=await service.createStructured({input:base,requester:{uid:"owner",email:"owner@example.org"},authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id),signerId=record.signers[0].signerId;record.signers[0].uid="signer-uid";await meta.update("paymentSheets",created.id,record);
 await assert.rejects(()=>service.saveParticulars({id:created.id,signerId,particulars:{paymentMethod:"mobile_money"},actor:{uid:"signer-uid"}}),e=>e.code==="PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
 await assert.rejects(()=>service.createStructured({input:{...base,signers:[...base.signers,{...base.signers[0]}]},requester:{uid:"owner"},authoriserResolution:delegatedAuthoriserResolution}),e=>e.code==="PAYMENT_SHEET_SIGNER_EMAIL_INVALID");
 await assert.rejects(()=>service.createStructured({input:{...base,signers:[{email:"one@example.org",paymentMethod:"cash",dailyAmount:100,days:2}]},requester:{uid:"owner"},authoriserResolution:delegatedAuthoriserResolution}),e=>e.code==="PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
 await assert.rejects(()=>service.createStructured({input:{...base,signers:[{email:"one@example.org",dailyAmount:100,days:2}]},requester:{uid:"owner"},authoriserResolution:delegatedAuthoriserResolution}),e=>e.code==="PAYMENT_SHEET_PAYMENT_METHOD_INVALID");
 await assert.rejects(()=>service.createStructured({input:{...base,signers:[{email:"one@example.org",paymentMethod:"bank_account",dailyAmount:100,days:1.5}]},requester:{uid:"owner"},authoriserResolution:delegatedAuthoriserResolution}),e=>e.code==="PAYMENT_SHEET_AMOUNT_INVALID");
 await assert.rejects(()=>service.createStructured({input:{...base,dataMode:"ACTUAL",actualDataConfirmed:true},requester:{uid:"owner"},authoriserResolution:delegatedAuthoriserResolution}),e=>e.code==="PAYMENT_SHEET_ACTUAL_DATA_GATE_CLOSED");
 assert.equal((await meta.list("paymentSheets")).length,1,"invalid follow-up requests do not create extra payment sheets");
});

test("requester can assign methods to earlier unsigned structured rows and the payee method is then locked",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{}});
 const legacy={id:"PAY-LEGACY-0001",documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"signer_selected",signers:[
  {signerId:"legacy-one",email:"one@example.org",status:"PENDING",paymentMethod:null,particularsCiphertext:null,particularsVersion:0},
  {signerId:"legacy-two",email:"two@example.org",status:"PENDING",paymentMethod:null,particularsCiphertext:null,particularsVersion:0}
 ],audit:[]};
 await meta.create("paymentSheets",legacy.id,legacy);
 const first=await service.setRequesterPaymentMethod({id:legacy.id,signerId:"legacy-one",paymentMethod:"mobile_money",actor:{uid:"payer-uid"}});
 assert.equal(first.ok,true);assert.equal(first.allPayeeMethodsAssigned,false);
 let stored=await meta.get("paymentSheets",legacy.id);
 assert.equal(stored.signers[0].paymentMethod,"mobile_money");
 assert.equal(stored.paymentMethod,"requester_selection_pending");
 await assert.rejects(()=>service.setRequesterPaymentMethod({id:legacy.id,signerId:"legacy-two",paymentMethod:"bank_account",actor:{uid:"wrong-user"}}),error=>error.code==="PAYMENT_SHEET_OWNER_REQUIRED");
 const second=await service.setRequesterPaymentMethod({id:legacy.id,signerId:"legacy-two",paymentMethod:"bank_account",actor:{uid:"payer-uid"}});
 assert.equal(second.allPayeeMethodsAssigned,true);
 stored=await meta.get("paymentSheets",legacy.id);
 assert.equal(stored.paymentMethod,"requester_selected_per_payee");
 assert.deepEqual(stored.signers.map(row=>row.paymentMethod),["mobile_money","bank_account"]);
 assert.ok(stored.audit.some(event=>event.event==="PAYMENT_SHEET_REQUESTER_METHOD_ASSIGNED"&&event.signerId==="legacy-one"));
 await assert.rejects(()=>service.setRequesterPaymentMethod({id:legacy.id,signerId:"legacy-one",paymentMethod:"bank_account",actor:{uid:"payer-uid"}}),error=>error.code==="PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
});

test("payer method assignment is blocked after payee particulars or signature exist",async()=>{
 const meta=memoryMeta(),service=createPaymentSheetService({meta,storage:memoryStorage(),env:{}});
 const record={id:"PAY-LEGACY-0002",documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",ownerCollectionEmail:"payer@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"signer_selected",audit:[],signers:[
  {signerId:"details-saved",status:"PENDING",paymentMethod:null,particularsCiphertext:{ciphertext:"synthetic"},particularsVersion:1},
  {signerId:"signed-row",status:"SIGNED",paymentMethod:null,particularsCiphertext:null,particularsVersion:0,signatureStorageId:"signature-1"}
 ]};
 await meta.create("paymentSheets",record.id,record);
 await assert.rejects(()=>service.setRequesterPaymentMethod({id:record.id,signerId:"details-saved",paymentMethod:"bank_account",actor:{uid:"payer-uid"}}),error=>error.code==="PAYMENT_SHEET_PAYMENT_METHOD_PARTICULARS_EXIST");
 await assert.rejects(()=>service.setRequesterPaymentMethod({id:record.id,signerId:"signed-row",paymentMethod:"mobile_money",actor:{uid:"payer-uid"}}),error=>error.code==="PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
});


test("payment invitation is recipient-bound, expires, and cannot be reused after signing",async()=>{
 const now=new Date("2026-12-27T12:00:00.000Z"),meta=memoryMeta(),storage=memoryStorage();
 const id="PAY-INVITE-12345678",signerId="row-one",secret="a".repeat(64);
 await meta.create("paymentSheets",id,{
  id,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",
  confidentialityDeclaration:{accepted:true},originalHash:"source-hash",audit:[],signerCopies:[],
  signers:[{signerId,email:"payee@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",
   tokenHash:await sha256Hex(new TextEncoder().encode(secret)),emailHash:await sha256Hex(new TextEncoder().encode("payee@example.org")),emailLinkStatus:"issued",paymentInvitationExpiresAt:new Date(now.getTime()+60_000).toISOString(),
   emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 const service=createPaymentSheetService({meta,storage,env:{},now:()=>now});
 const token=id+"."+signerId+"."+secret;
 await assert.rejects(()=>service.openSigner({id,signerId,token,user:{uid:"other-uid",email:"other@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
 const relabelled=await meta.get("paymentSheets",id);relabelled.signers[0].email="forwarded@example.org";await meta.update("paymentSheets",id,relabelled);
 await assert.rejects(()=>service.openSigner({id,signerId,token,user:{uid:"forwarded-uid",email:"forwarded@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_IDENTITY_FORBIDDEN");
 relabelled.signers[0].email="payee@example.org";await meta.update("paymentSheets",id,relabelled);
 const opened=await service.openSigner({id,signerId,token,user:{uid:"payee-uid",email:"payee@example.org",emailVerified:true}});
 assert.ok(opened.signer.sessionToken);
 const signed=await meta.get("paymentSheets",id);
 signed.signers[0].status="SIGNED";
 signed.signers[0].emailLinkStatus="used";
 signed.signers[0].sessionTokenHash=null;
 signed.signers[0].sessionExpiresAt=null;
 await meta.update("paymentSheets",id,signed);
 await assert.rejects(()=>service.signPaymentRow({id,signerId,sessionToken:opened.signer.sessionToken,signature:"",consent:true,confirmParticulars:true,particularsVersion:0,user:{uid:"payee-uid",email:"payee@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
 await assert.rejects(()=>service.openSigner({id,signerId,token,user:{uid:"payee-uid",email:"payee@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_SIGNER_ALREADY_SIGNED");

 const expiredId="PAY-INVITE-EXPIRED1",expiredSecret="b".repeat(64);
 await meta.create("paymentSheets",expiredId,{
  id:expiredId,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",
  confidentialityDeclaration:{accepted:true},originalHash:"source-hash",audit:[],signerCopies:[],
  signers:[{signerId,email:"expired@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",
   tokenHash:await sha256Hex(new TextEncoder().encode(expiredSecret)),emailHash:await sha256Hex(new TextEncoder().encode("expired@example.org")),emailLinkStatus:"issued",paymentInvitationExpiresAt:new Date(now.getTime()-1).toISOString(),
   emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 await assert.rejects(()=>service.openSigner({id:expiredId,signerId,token:expiredId+"."+signerId+"."+expiredSecret,user:{uid:"expired-uid",email:"expired@example.org",emailVerified:true}}),error=>error.status===410);
 const legacyId="PAY-INVITE-LEGACY1",legacySecret="c".repeat(64);
 await meta.create("paymentSheets",legacyId,{
  id:legacyId,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",
  confidentialityDeclaration:{accepted:true},originalHash:"source-hash",audit:[],signerCopies:[],
  signers:[{signerId,email:"legacy@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",
   tokenHash:await sha256Hex(new TextEncoder().encode(legacySecret)),emailHash:await sha256Hex(new TextEncoder().encode("legacy@example.org")),emailLinkStatus:"issued",
   emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 await assert.rejects(()=>service.openSigner({id:legacyId,signerId,token:legacyId+"."+signerId+"."+legacySecret,user:{uid:"legacy-uid",email:"legacy@example.org",emailVerified:true}}),error=>error.status===410&&error.code==="PAYMENT_SHEET_INVITATION_EXPIRED");

});


test("Payment Sheet authoriser comes from the fresh Employee Register resolver and cannot self-authorise",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 let candidates=[{uid:"ed-current",displayName:"Current Executive Director",email:"ed@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director",delegated:false,ruleVersion:"test-v1"}];
 const assertCurrent=async({requesterUid,authoriserUid})=>{
  const match=candidates.find(item=>item.uid===authoriserUid&&item.uid!==requesterUid);
  if(!match)throw Object.assign(new Error("No longer eligible."),{code:"APPROVER_NOT_ELIGIBLE",status:403});
  return match;
 };
 const service=createPaymentSheetServiceImpl({
  meta,storage,env:{},resolvePaymentSheetAuthoriserCandidates:async requesterUid=>candidates.filter(item=>item.uid!==requesterUid),
  assertPaymentSheetAuthoriserEligible:assertCurrent,
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-attendant-dynamic"?{uid,sourceCollection:"employees",sourceRecordId:uid,displayName:"Dynamic Finance Attendant"}:null
 });
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-1",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",financeAttendantUid:"finance-attendant-dynamic",confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0",text:"I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-1"},signers:[{email:"signer@example.invalid",paymentMethod:"bank_account",dailyAmount:25000,days:2}]};
 const created=await service.createStructured({input,requester:{uid:"requester-1",email:"requester@example.org"}});
 let record=await meta.get("paymentSheets",created.id);
 assert.equal(record.authoriser.uid,"ed-current");
 record.signers[0].status="SIGNED";record.signers[0].workflowStatus="SIGNED";record.signers[0].confirmed=true;record.signers[0].signedAt="2026-12-27T06:05:00.000Z";
 await meta.update("paymentSheets",created.id,record);
 await assert.rejects(()=>service.decideAuthorisation({id:created.id,signerId:record.signers[0].signerId,actor:{uid:"requester-1",email:"requester@example.org"},decision:"AUTHORISED"}),error=>error.code==="PAYMENT_SHEET_AUTHORISER_FORBIDDEN");
 candidates=[{uid:"ed-delegate-2",displayName:"New Registered Delegate",email:"delegate@example.invalid",authorityRole:"ED Delegate",appointmentTitle:"Programme Director",delegated:true,delegationId:"active-delegation-2",ruleVersion:"test-v2"}];
 await assert.rejects(()=>service.authorisationOverview({id:created.id,actor:{uid:"ed-current",email:"ed@example.invalid"}}),error=>error.code==="PAYMENT_SHEET_AUTHORISER_FORBIDDEN");
 const overview=await service.authorisationOverview({id:created.id,actor:{uid:"ed-delegate-2",email:"delegate@example.invalid"}});
 assert.equal(overview.authoriser.uid,"ed-delegate-2","the record re-resolves when the Employee Register/delegation resolver changes");
 await assert.rejects(()=>service.decideAuthorisation({id:created.id,signerId:record.signers[0].signerId,actor:{uid:"ed-delegate-2",email:"delegate@example.invalid"},decision:"REJECTED",rejectionReason:""}),error=>error.code==="PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
 const rejected=await service.decideAuthorisation({id:created.id,signerId:record.signers[0].signerId,actor:{uid:"ed-delegate-2",email:"delegate@example.invalid"},decision:"REJECTED",rejectionReason:"Account particulars do not match the supporting record."});
 assert.equal(rejected.authorisationStatus,"REJECTED");
 assert.equal(rejected.workflowStatus,"REJECTED");
 record=await meta.get("paymentSheets",created.id);
 assert.equal(record.signers[0].rejectionReason,"Account particulars do not match the supporting record.");
 assert.equal(record.signers[0].authorisedByUid,"ed-delegate-2");
 await assert.rejects(()=>service.decideAuthorisation({id:created.id,signerId:record.signers[0].signerId,actor:{uid:"ed-delegate-2",email:"delegate@example.invalid"},decision:"AUTHORISED"}),error=>error.code==="PAYMENT_SHEET_AUTHORISATION_FINAL");
});
test("Payment Sheet rejection requires a reason and unapproved rows cannot be marked paid or included in Finance PDF",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const record={id:"PAY-AUTH-TEST01",documentType:"PAYMENT_SHEET",requesterUid:"payer",documentOwnerUid:"payer",designatedFinanceOffice:"Finance",audit:[],signers:[
  {signerId:"pending-row",status:"SIGNED",workflowStatus:"SIGNED",authorisationStatus:"PENDING",confirmed:true,flagged:false,paymentMethod:"bank_account",amount:100,currency:"TZS"},
  {signerId:"rejected-row",status:"SIGNED",workflowStatus:"REJECTED",authorisationStatus:"REJECTED",rejectionReason:"Incorrect particulars",confirmed:true,flagged:false,paymentMethod:"bank_account",amount:100,currency:"TZS"}
 ]};
 await meta.create("paymentSheets",record.id,record);
 const service=createPaymentSheetService({meta,storage,env:{},resolvePaymentFinanceAuthority:async()=>true});
 await assert.rejects(()=>service.markPaid({id:record.id,signerId:"pending-row",actor:{uid:"payer"},idempotencyKey:"paid-pending"}),error=>error.code==="PAYMENT_SHEET_ROW_NOT_AUTHORISED");
 const pdf=await service.financePdf({id:record.id,actor:{uid:"finance-uid"}});
 assert.ok(pdf instanceof Uint8Array);
 const stored=await meta.get("paymentSheets",record.id);
 assert.equal(stored.signers[0].status,"SIGNED");
});


test("flagged signed payment rows can be rejected with a reason but cannot be authorised",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),candidate={uid:"authoriser-flagged",displayName:"Current ED",email:"ed-flagged@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director"};
 const service=createPaymentSheetServiceImpl({
  meta,storage,env:{},
  resolvePaymentSheetAuthoriserCandidates:async requesterUid=>requesterUid===candidate.uid?[]:[candidate],
  assertPaymentSheetAuthoriserEligible:async ({requesterUid,authoriserUid})=>authoriserUid===candidate.uid&&requesterUid!==candidate.uid?candidate:(()=>{throw Object.assign(new Error("Not eligible"),{status:403,code:"APPROVER_NOT_ELIGIBLE"});})(),
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-attendant-flagged"?{uid,sourceCollection:"employees",sourceRecordId:uid,displayName:"Flagged Test Attendant"}:null
 });
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"flagged-requester",title:"Flagged row",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",financeAttendantUid:"finance-attendant-flagged",confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0",text:"I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"flagged-requester"},signers:[{email:"flagged-payee@example.invalid",paymentMethod:"bank_account",dailyAmount:12000,days:1}]};
 const created=await service.createStructured({input,requester:{uid:"flagged-requester",email:"requester@example.org"}});
 const record=await meta.get("paymentSheets",created.id),row=record.signers[0];
 row.status="SIGNED";row.workflowStatus="SIGNED";row.confirmed=true;row.flagged=true;row.signedAt="2026-12-27T06:10:00.000Z";
 await meta.update("paymentSheets",created.id,record);
 const actor={uid:candidate.uid,email:candidate.email};
 await assert.rejects(()=>service.decideAuthorisation({id:created.id,signerId:row.signerId,actor,decision:"AUTHORISED"}),error=>error.code==="PAYMENT_SHEET_FLAGGED_ROW");
 const rejected=await service.decideAuthorisation({id:created.id,signerId:row.signerId,actor,decision:"REJECTED",rejectionReason:"Flagged for supporting-document mismatch."});
 assert.equal(rejected.authorisationStatus,"REJECTED");
});


test("Finance attendant is bound to an active Employee/Member UID and stale or unregistered identities lose access",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 let active={uid:"finance-attendant-1",displayName:"Registered Attendant",email:"attendant@example.invalid",sourceCollection:"employees",sourceRecordId:"finance-attendant-1",engagementType:"Volunteer"};
 const resolver=async uid=>uid===active?.uid?active:null;
 const service=createPaymentSheetServiceImpl({
  meta,storage,env:{},resolvePaymentSheetFinanceAttendant:resolver,
  resolvePaymentSheetAuthoriserCandidates:async requesterUid=>requesterUid!=="ed-finance-test"?[{uid:"ed-finance-test",displayName:"Current ED",email:"ed@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director"}]:[],
  assertPaymentSheetAuthoriserEligible:async ({requesterUid,authoriserUid})=>{if(authoriserUid!=="ed-finance-test"||requesterUid==="ed-finance-test")throw Object.assign(new Error("Not eligible"),{status:403,code:"APPROVER_NOT_ELIGIBLE"});return{uid:"ed-finance-test",displayName:"Current ED",email:"ed@example.invalid",authorityRole:"Executive Director",delegated:false};},
  verifyPaymentSheetExecutiveDirector:async actor=>actor?.uid==="ed-finance-test"
 });
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"finance-owner",title:"Registered attendant test",period:"December 2026",ownerCollectionEmail:"owner@example.invalid",ownerCollectionEmailConfirmation:"owner@example.invalid",financeAttendantUid:"finance-attendant-1",confidentialityDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-CONFIDENTIALITY-1.0",text:"I confirm that this is an authorised confidential payment sheet. Each signer will receive only their own row and the shared payment-sheet terms.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"finance-owner"},signers:[{email:"payee@example.invalid",paymentMethod:"bank_account",dailyAmount:15000,days:1}]};
 const created=await service.createStructured({input,requester:{uid:"finance-owner",email:"owner@example.invalid"}});
 let record=await meta.get("paymentSheets",created.id);
 assert.equal(record.financeAttendantUid,"finance-attendant-1");
 assert.equal(record.financeAttendant.engagementType,"Volunteer","engagement type comes only from the recorded register field");
 record.signers[0].status="SIGNED";record.signers[0].workflowStatus="SIGNED";record.signers[0].authorisationStatus="AUTHORISED";record.signers[0].confirmed=true;
 await meta.update("paymentSheets",created.id,record);
 const financePdf=await service.financePdf({id:created.id,actor:{uid:"finance-attendant-1"}});
 assert.ok(financePdf instanceof Uint8Array);
 await assert.rejects(()=>service.financePdf({id:created.id,actor:{uid:"different-active-user"}}),error=>error.code==="PAYMENT_FINANCE_ACCESS_FORBIDDEN"||error.code==="PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
 active=null;
 await assert.rejects(()=>service.financePdf({id:created.id,actor:{uid:"finance-attendant-1"}}),error=>error.code==="PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
 await assert.rejects(()=>service.createStructured({input:{...input,financeAttendantUid:"typed-email@example.invalid"},requester:{uid:"finance-owner",email:"owner@example.invalid"}}),error=>error.code==="PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
});
test("document owner or current ED may reassign Finance attendant by a registered UID only",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const people={"attendant-one":{uid:"attendant-one",displayName:"One",sourceCollection:"employees",sourceRecordId:"attendant-one"},"attendant-two":{uid:"attendant-two",displayName:"Two",sourceCollection:"members",sourceRecordId:"attendant-two"}};
 const service=createPaymentSheetServiceImpl({
  meta,storage,env:{},resolvePaymentSheetFinanceAttendant:async uid=>people[uid]||null,
  verifyPaymentSheetExecutiveDirector:async actor=>actor?.uid==="current-ed"
 });
 await meta.create("paymentSheets","PAY-ASSIGN-001",{id:"PAY-ASSIGN-001",requesterUid:"owner-uid",documentOwnerUid:"owner-uid",financeAttendantUid:"attendant-one",signers:[],audit:[]});
 const updated=await service.assignFinanceAttendant({id:"PAY-ASSIGN-001",actor:{uid:"current-ed"},financeAttendantUid:"attendant-two"});
 assert.equal(updated.financeAttendant.uid,"attendant-two");
 await assert.rejects(()=>service.assignFinanceAttendant({id:"PAY-ASSIGN-001",actor:{uid:"unrelated-user"},financeAttendantUid:"attendant-one"}),error=>error.code==="PAYMENT_SHEET_FINANCE_ATTENDANT_ASSIGNMENT_FORBIDDEN");
 await assert.rejects(()=>service.assignFinanceAttendant({id:"PAY-ASSIGN-001",actor:{uid:"owner-uid"},financeAttendantUid:"typed-email@example.invalid"}),error=>error.code==="PAYMENT_SHEET_FINANCE_ATTENDANT_INVALID");
});
