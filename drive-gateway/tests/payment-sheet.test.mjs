import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";
import { createPaymentSheetService, decodeAndValidateMaskedPaymentPng, sha256Hex, createFinancePaymentPdf, validatePreparedPaymentInput, formatPaymentSheetSignedAtEAT, getStructuredPayeePlacement } from "../src/paymentSheet.mjs";
import { dispatchFeatureModule } from "../src/featureModuleDispatcher.mjs";
import {
  encryptPaymentParticulars,decryptPaymentParticulars,validatePaymentSheetConfiguration,
  assertPayerControlledTermsUnchanged,assertPaymentCanBeMarkedPaid,updatePaymentParticulars,
  verifyMobileNumber,markPaymentRowPaid,createIrreversibleSignerCopy,assertSignerCannotAccessOriginal
} from "../src/paymentSheet.mjs";

const secret=Buffer.alloc(32,7).toString("base64url");
const TEST_REQUESTER_SIGNATURE="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
async function requesterAuditEvidence(uid,email){
 const bytes=Buffer.from(TEST_REQUESTER_SIGNATURE.slice("data:image/png;base64,".length),"base64");
 return {
  requesterIdentity:{uid,email,name:"Synthetic IRPA Requester",title:"Finance Personnel",sourceCollection:"employees"},
  requesterSignature:{profileUid:uid,value:TEST_REQUESTER_SIGNATURE,sha256:await sha256Hex(bytes)}
 };
}
const delegatedAuthoriserEmail="delegate@example.org";
const resolveDelegatedAuthoriserEmail=async email=>String(email||"").toLowerCase()===delegatedAuthoriserEmail
 ?{authorised:true,status:"ASSIGNED",email:delegatedAuthoriserEmail,uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"payment-sheet-grant"}
 :{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"};
const delegatedAuthoriserResolution=await resolveDelegatedAuthoriserEmail(delegatedAuthoriserEmail);
const paletteAuthorityForTest=user=>({
 "owner-1":"Finance Personnel",
 "requester-uid":"Finance Personnel",
 "finance-uid":"Finance Personnel",
 "dio-uid":"Director Internal Oversight",
 "ed-uid":"Executive Director"
}[String(user?.uid||"")]||null);
const rect=(x,y,width,height)=>({page:1,x,y,width,height});
async function openPayeeBearer({meta,service,id,signerId}){
 const record=await meta.get("paymentSheets",id),row=record.signers.find(item=>item.signerId===signerId);
 if(!row)throw new Error("Synthetic payee row not found: "+signerId);
 const tokenSecret=await sha256Hex(new TextEncoder().encode("test-bearer:"+id+":"+signerId));
 row.invitationStatus="SENT";row.status="SENT";row.emailLinkStatus="issued";
 row.emailHash=await sha256Hex(new TextEncoder().encode(String(row.email||"").trim().toLowerCase()));
 row.tokenHash=await sha256Hex(new TextEncoder().encode(tokenSecret));
 await meta.update("paymentSheets",id,record);
 const opened=await service.openSigner({id,signerId,token:id+"."+signerId+"."+tokenSecret});
 return opened.signer.sessionToken;
}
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

test("a previously issued payee email link remains login-free and opens its own row",async()=>{
 const id="PAY-LEGACY-12345678",signerId="legacy-payee-row";
 const email="legacy-payee@example.org",tokenSecret="c".repeat(64);
 const now=new Date("2026-12-28T10:00:00.000Z");
 const meta=memoryMeta(),storage=memoryStorage();
 const row={
  signerId,email,invitationStatus:"SENT",status:"SENT",emailLinkStatus:"issued",
  emailHash:await sha256Hex(new TextEncoder().encode(email)),
  tokenHash:await sha256Hex(new TextEncoder().encode(tokenSecret)),
  emailLinkTokenHistory:[],emailLinkSessions:[]
 };
 await meta.create("paymentSheets",id,{
  id,documentType:"PAYMENT_SHEET",status:"IN_PROGRESS",audit:[],signers:[row],signerCopies:[]
 });
 const service=createPaymentSheetService({meta,storage,env:{},now:()=>now});
 // This is the pre-existing emailed link redemption path: no Firebase user,
 // login session, password, OTP, or new invitation is supplied.
 const opened=await service.openSigner({id,signerId,token:id+"."+signerId+"."+tokenSecret});
 assert.equal(opened.ok,true);
 assert.equal(opened.id,id);
 assert.equal(opened.signer.signerId,signerId);
 assert.match(opened.signer.sessionToken,new RegExp("^"+id+"\\."+signerId+"\\.[a-f0-9]{64}$"));
 const stored=await meta.get("paymentSheets",id);
 assert.equal(stored.signers[0].emailLinkStatus,"opened");
 assert.equal(stored.signers[0].emailLinkRedeemedAt,undefined);
 assert.equal(stored.signers[0].sessionTokenStatus,"active");
 const reopened=await service.openSigner({id,signerId,token:id+"."+signerId+"."+tokenSecret});
 assert.equal(reopened.ok,true,"opening the email link again does not consume it");
 assert.ok(stored.signers[0].sessionTokenHash);
 assert.equal(stored.signers[0].uid,undefined,"the login-free payee path does not bind a Firebase account");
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

test("payment-sheet dispatch continues for payees when no current authoriser is assigned",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret}});
 const input=preparedManifest(),source=await sourcePdf(1),pages=preparedPngPages(input,1);
 const prepared=await service.prepareFromRequesterPngPages({input,sourceBytes:source,requester:{uid:"owner-1"},preparedPages:pages});
 const actor={uid:"owner-1",email:"owner@example.org"};
 await service.acceptPayerTerms({id:prepared.id,actor,termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"});
 const deliveries=[];
 const result=await service.dispatchInvitations({
  id:prepared.id,actor,appUrl:"https://irpa.example.org",
  sendLink:async message=>{deliveries.push(message);return{accepted:true};}
 });
 const record=await meta.get("paymentSheets",prepared.id);
 assert.equal(result.status,"INVITATIONS_SENT");
 assert.equal(record.status,"INVITATIONS_SENT");
 assert.equal(result.ownerCollectionLinkStatus,"NOT_SENT");
 assert.equal(record.ownerCollectionLinkStatus,"NOT_SENT");
 assert.equal(result.authoriserLinkStatus,"NOT_ASSIGNED");
 assert.equal(record.authoriserLinkDeliveryStatus,"NOT_ASSIGNED");
 assert.equal(result.signers.length,record.signers.length);
 assert.ok(result.signers.every(row=>row.status==="SENT"));
 assert.ok(record.signers.every(row=>row.invitationStatus==="SENT"&&row.status==="SENT"));
 assert.equal(deliveries.filter(item=>item.kind==="signer").length,record.signers.length);
 assert.equal(deliveries.filter(item=>item.kind==="owner").length,0,"requester receives no initial owner email");
 assert.equal(deliveries.some(item=>item.kind==="authoriser"),false);
});


test("failed payment-sheet invitations can be retried without sending authoriser links",async()=>{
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
 const first=await service.dispatchInvitations({id:prepared.id,actor,appUrl:"https://irpa.example.org",sendLink:async message=>{attempts.push(message.kind+":"+message.email);if(message.email==="one@example.org")return{accepted:false};return{accepted:true};}});
 assert.equal(first.status,"INVITATION_FAILURE");
 assert.deepEqual(first.signers.map(item=>item.status),["FAILED","SENT"]);
 const second=await service.dispatchInvitations({id:prepared.id,actor,appUrl:"https://irpa.example.org",sendLink:async message=>{attempts.push(message.kind+":"+message.email);return{accepted:true};}});
 assert.equal(second.status,"INVITATIONS_SENT");
 assert.deepEqual(second.signers.map(item=>item.status),["SENT","ALREADY_SENT"]);
 assert.equal(second.ownerCollectionLinkStatus,"NOT_SENT");
 assert.equal(attempts.length,3,"initial dispatch sends two payee links; retry sends only the failed payee link");
 assert.equal(attempts.filter(item=>item.startsWith("authoriser:")).length,0,"authoriser delivery is deferred until the requester explicitly sends for authorisation");
 assert.equal(attempts.filter(item=>item==="signer:two@example.org").length,1);
 assert.equal(attempts.filter(item=>item==="signer:one@example.org").length,2);
 assert.equal(attempts.some(item=>item.startsWith("owner:")),false,"no requester owner email is sent during initial dispatch or retry");
 const record=await meta.get("paymentSheets",prepared.id);
 assert.equal(record.signers.every(row=>row.invitationStatus==="SENT"),true);
 assert.ok(record.audit.some(event=>event.event==="PAYMENT_SHEET_DISPATCH_RETRY_STARTED"));
});


test("structured Payment Sheet calculates seven days at TZS 12,500.50 in integer minor units",async()=>{
 const meta=memoryMeta(),service=createPaymentSheetService({meta,storage:memoryStorage(),env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret}});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"owner"},signers:[{email:"seven-days@example.org",paymentMethod:"mobile_money",dailyAmount:"12500.50",days:7}]};
 const auditEvidence=await requesterAuditEvidence("owner","owner@example.org");
 const created=await service.createStructured({input,requester:{uid:"owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id);
 assert.equal(record.signers[0].dailyAmountMinorUnits,1250050);
 assert.equal(record.signers[0].amountMinorUnits,"8750350");
 assert.equal(record.totalAmountMinorUnits,"8750350");
 assert.equal(record.totalAmount,87503.5);
});
test("TRIAL structured payee signature and EAT date stay on separate one-line fields in signed and compiled PDFs",async()=>{
 const first=getStructuredPayeePlacement(0),second=getStructuredPayeePlacement(1);
 assert.deepEqual(first.nameField,{page:1,x:17.5,y:31,width:20.5,height:4});
 assert.deepEqual(first.signatureField,{page:1,x:39.5,y:29.6,width:14.5,height:4});
 assert.deepEqual(first.dateField,{page:1,x:59.1,y:31,width:14.6,height:4});
 assert.ok(first.nameField.x+first.nameField.width<first.signatureField.x,"payee name and signature fields must not overlap");
 assert.ok(first.signatureField.x+first.signatureField.width<first.dateField.x,"signature and date fields must not overlap");
 assert.ok(Math.abs((second.signatureField.y-first.signatureField.y)-5.8)<1e-9,"each payee row retains the same vertical spacing");
 assert.equal(formatPaymentSheetSignedAtEAT("2027-01-01T04:50:00.000Z"),"01 Jan 2027, 07:50 EAT");
 const meta=memoryMeta(),storage=memoryStorage(),signedAt="2027-01-01T04:50:00.000Z";
 const service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret},now:()=>new Date(signedAt)});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"placement-owner",authoriserEmail:delegatedAuthoriserEmail,title:"TRIAL payee placement",period:"01 Jan 2027",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:signedAt,actorUid:"placement-owner"},signers:[{email:"trial-payee@example.org",paymentMethod:"mobile_money",dailyAmount:10000,days:1}]};
 const evidence=await requesterAuditEvidence("placement-owner","owner@example.org");
 const created=await service.createStructured({input,requester:{uid:"placement-owner",email:"owner@example.org"},...evidence,authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id),row=record.signers[0],bearerSecret="b".repeat(64),sessionToken=created.id+"."+row.signerId+"."+bearerSecret;
 row.status="SENT";row.invitationStatus="SENT";row.sessionTokenStatus="active";
 row.sessionTokenHash=await sha256Hex(new TextEncoder().encode(bearerSecret));
 row.particularsVersion=1;
 row.particularsCiphertext=await encryptPaymentParticulars({provider:"Synthetic Mobile",mobileNumber:"+255700000001",registeredName:"Synthetic Payee"},{secret,envelopeId:created.id,signerId:row.signerId});
 await meta.update("paymentSheets",created.id,record);
 await service.signPaymentRow({id:created.id,signerId:row.signerId,sessionToken,signature:{type:"drawn",value:TEST_REQUESTER_SIGNATURE},consent:true,confirmParticulars:true,particularsVersion:1,sendOwnerNotice:async()=>({accepted:true}),appUrl:"https://irpa.example.org"});
 const completed=await meta.get("paymentSheets",created.id),signedRow=completed.signers[0];
 assert.equal(signedRow.status,"SIGNED");
 assert.equal(signedRow.signaturePlacementVersion,2);
 assert.equal(signedRow.signedAt,signedAt);
 const signaturePayload=JSON.parse(new TextDecoder().decode(await storage.get(signedRow.signatureStorageId)));
 assert.equal(signaturePayload.signedDate,"01 Jan 2027, 07:50 EAT");
 const signedBytes=await storage.get(signedRow.signedStorageId),compiledBytes=await storage.get(completed.compiledSheetStorageId);
 assert.ok(signedBytes instanceof Uint8Array&&compiledBytes instanceof Uint8Array);
 assert.equal(await sha256Hex(signedBytes),signedRow.signedHash);
 assert.equal(await sha256Hex(compiledBytes),completed.compiledSheetHash);
 assert.equal((await PDFDocument.load(signedBytes)).getPageCount(),1);
 assert.ok((await PDFDocument.load(compiledBytes)).getPageCount()>=1);
});

test("structured Payment Sheet creation calculates totals and stores signer-isolated PDFs without source uploads or masks",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const service=createPaymentSheetService({meta,storage,env:{},resolveActualDataGate:async()=>false,now:()=>new Date("2026-12-27T06:00:00Z")});
 const input={documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"structured-owner",authoriserEmail:delegatedAuthoriserEmail,title:"Field allowance",period:"December 2026",ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"structured-owner"},signers:[
  {email:"first@example.org",paymentMethod:"bank_account",dailyAmount:25000,days:4},
  {email:"second@example.org",paymentMethod:"mobile_money",dailyAmount:18000,days:3}
 ]};
 const auditEvidence=await requesterAuditEvidence("structured-owner","owner@example.org");
 const missingDeclaration={...input};delete missingDeclaration.paymentSheetDeclaration;
 await assert.rejects(()=>service.createStructured({input:missingDeclaration,requester:{uid:"structured-owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution}),error=>error.code==="PAYMENT_SHEET_DECLARATION_REQUIRED");
 const mismatchedOwner={...input,ownerCollectionEmailConfirmation:"different@example.org"};
 await assert.rejects(()=>service.createStructured({input:mismatchedOwner,requester:{uid:"structured-owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution}),error=>error.code==="PAYMENT_SHEET_OWNER_EMAIL_CONFIRMATION_REQUIRED");
 const result=await service.createStructured({input,requester:{uid:"structured-owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution});
 assert.equal(result.status,"PREPARED");
 assert.equal(result.totalAmount,154000,"Gateway calculates the overall sheet total from server-calculated signer totals");
 assert.deepEqual(result.signers.map(row=>row.total),[100000,54000]);
 assert.ok(result.originalHash);
 const record=await meta.get("paymentSheets",result.id);
 assert.equal(record.signingMode,"PARALLEL");
 assert.equal(record.paymentSheetDeclaration.accepted,true);
 assert.equal(record.paymentSheetDeclaration.actorUid,"structured-owner");
 assert.equal(record.requesterIdentity.name,"Synthetic IRPA Requester");
 assert.equal(record.requesterIdentity.title,"Finance Personnel");
 assert.equal(record.requesterIdentity.uid,"structured-owner");
 assert.equal(record.requesterIdentity.signatureProfileUid,"structured-owner");
 assert.equal(record.requesterIdentity.signatureType,"SAVED_PROFILE");
 const requesterSignatureAsset=await storage.get(record.requesterIdentity.signatureStorageId);
 assert.ok(requesterSignatureAsset instanceof Uint8Array);
 assert.equal(await sha256Hex(requesterSignatureAsset),record.requesterIdentity.signatureHash);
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
 const auditEvidence=await requesterAuditEvidence("bank-owner","owner@example.org");
 const created=await service.createStructured({input,requester:{uid:"bank-owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id),mobileId=record.signers[0].signerId,bankId=record.signers[1].signerId;
 record.signers[0].uid="mobile-signer-uid";record.signers[1].uid="bank-signer-uid";await meta.update("paymentSheets",created.id,record);
 await assert.rejects(()=>service.saveParticulars({id:created.id,signerId:mobileId,particulars:{provider:"Synthetic Provider",mobileNumber:"+255700000001",registeredName:"Synthetic Mobile Signer"}}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN","particulars cannot be saved before the bearer invitation is redeemed into an item-scoped session");
 const mobileSessionToken=await openPayeeBearer({meta,service,id:created.id,signerId:mobileId});
 const bankSessionToken=await openPayeeBearer({meta,service,id:created.id,signerId:bankId});
 const mobileSaved=await service.saveParticulars({id:created.id,signerId:mobileId,sessionToken:mobileSessionToken,particulars:{provider:"Synthetic Provider",mobileNumber:"+255700000001",registeredName:"Synthetic Mobile Signer"}});
 assert.equal(mobileSaved.ok,true);
 const bankSaved=await service.saveParticulars({id:created.id,signerId:bankId,sessionToken:bankSessionToken,particulars:{bankName:"Synthetic Global Bank",accountName:"Synthetic Bank Signer",accountNumber:"123456789",bankCountry:"GB",swiftCode:"SYNHGB2L"}});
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
 const auditEvidence=await requesterAuditEvidence("owner","owner@example.org");
 const created=await service.createStructured({input:base,requester:{uid:"owner",email:"owner@example.org"},...auditEvidence,authoriserResolution:delegatedAuthoriserResolution});
 const record=await meta.get("paymentSheets",created.id),signerId=record.signers[0].signerId;
 const sessionToken=await openPayeeBearer({meta,service,id:created.id,signerId});
 await assert.rejects(()=>service.saveParticulars({id:created.id,signerId,sessionToken,particulars:{paymentMethod:"mobile_money"}}),e=>e.code==="PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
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


test("payment invitation is no-login, row-scoped and remains usable until a successful signature",async()=>{
 const now=new Date("2026-12-27T12:00:00.000Z"),meta=memoryMeta(),storage=memoryStorage();
 const id="PAY-INVITE-12345678",signerId="row-one",secret="a".repeat(64);
 await meta.create("paymentSheets",id,{
  id,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",
  confidentialityDeclaration:{accepted:true},originalHash:"source-hash",audit:[],signerCopies:[],
  signers:[{signerId,email:"payee@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",
   tokenHash:await sha256Hex(new TextEncoder().encode(secret)),emailHash:await sha256Hex(new TextEncoder().encode("payee@example.org")),emailLinkStatus:"issued",
   emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 const service=createPaymentSheetService({meta,storage,env:{},now:()=>now});
 const token=id+"."+signerId+"."+secret;
 await assert.rejects(()=>service.openSigner({id,signerId,token:id+"."+signerId+"."+"c".repeat(64)}),error=>error.code==="PAYMENT_SHEET_SIGNER_LINK_INVALID");
 const opened=await service.openSigner({id,signerId,token});
 assert.ok(opened.signer.sessionToken,"no Firebase account or user object is needed to open the bearer link");
 assert.equal(opened.signer.signerId,signerId);
 let saved=await meta.get("paymentSheets",id);
 assert.equal(saved.signers[0].emailLinkStatus,"opened");
 assert.equal(saved.signers[0].emailLinkRedeemedAt,undefined);
 assert.equal(saved.signers[0].uid,null,"payee identity remains the invitation record, not a Firebase UID");
 await assert.rejects(()=>service.signPaymentRow({id,signerId,sessionToken:opened.signer.sessionToken,consent:true,confirmParticulars:true,particularsVersion:0}),error=>error.code==="PAYMENT_SHEET_PARTICULARS_REQUIRED");
 saved=await meta.get("paymentSheets",id);
 assert.equal(saved.signers[0].emailLinkStatus,"opened","a failed submit does not consume the bearer link");
 const reopened=await service.openSigner({id,signerId,token});
 assert.ok(reopened.signer.sessionToken,"the same bearer link remains usable after opening and failed submission");
 saved=await meta.get("paymentSheets",id);
 assert.equal(saved.signers[0].emailLinkStatus,"opened");
 await assert.rejects(()=>service.signerCopyForSession({id,signerId:"another-row",sessionToken:reopened.signer.sessionToken}),error=>error.code==="PAYMENT_SHEET_SIGNER_COPY_FORBIDDEN");
 const legacyId="PAY-INVITE-LEGACY1",legacySecret="b".repeat(64);
 await meta.create("paymentSheets",legacyId,{id:legacyId,documentType:"PAYMENT_SHEET",audit:[],signers:[{signerId:"row-legacy",email:"legacy@example.org",status:"PENDING",invitationStatus:"SENT",tokenHash:await sha256Hex(new TextEncoder().encode(legacySecret)),emailHash:await sha256Hex(new TextEncoder().encode("legacy@example.org")),emailLinkStatus:"issued",paymentInvitationExpiresAt:new Date(now.getTime()-1).toISOString(),emailLinkTokenHistory:[]}]});
 const legacyToken=legacyId+".row-legacy."+legacySecret;
 const legacyOpened=await service.openSigner({id:legacyId,signerId:"row-legacy",token:legacyToken});
 assert.ok(legacyOpened.signer.sessionToken,"a legacy past-expiry timestamp does not block an unused payee invitation");
 const legacyStored=await meta.get("paymentSheets",legacyId);
 assert.equal(legacyStored.signers[0].emailLinkStatus,"opened");
 assert.equal(legacyStored.signers[0].paymentInvitationExpiresAt,undefined,"legacy expiry metadata is removed when opened");
 const legacyReopened=await service.openSigner({id:legacyId,signerId:"row-legacy",token:legacyToken});
 assert.ok(legacyReopened.signer.sessionToken,"legacy links remain reusable until signing");
 const redeemedId="PAY-INVITE-REDEEMED1",redeemedSecret="d".repeat(64);
 await meta.create("paymentSheets",redeemedId,{id:redeemedId,documentType:"PAYMENT_SHEET",audit:[],signers:[{signerId:"row-redeemed",email:"redeemed@example.org",status:"PENDING",invitationStatus:"SENT",tokenHash:await sha256Hex(new TextEncoder().encode(redeemedSecret)),emailHash:await sha256Hex(new TextEncoder().encode("redeemed@example.org")),emailLinkStatus:"redeemed",emailLinkRedeemedAt:"2026-12-20T10:00:00.000Z",emailLinkTokenHistory:[]}]});
 const redeemedToken=redeemedId+".row-redeemed."+redeemedSecret;
 const reopenedUnsigned=await service.openSigner({id:redeemedId,signerId:"row-redeemed",token:redeemedToken});
 assert.ok(reopenedUnsigned.signer.sessionToken,"legacy redeemed-but-unsigned links remain usable");
 const reopenedUnsignedRecord=await meta.get("paymentSheets",redeemedId);
 assert.equal(reopenedUnsignedRecord.signers[0].emailLinkStatus,"opened");
 assert.equal(reopenedUnsignedRecord.signers[0].emailLinkRedeemedAt,undefined);
});

test("an opened payee signing session remains active until submission or revocation",async()=>{
 let clock=new Date("2026-12-27T12:00:00.000Z");
 const meta=memoryMeta(),storage=memoryStorage(),id="PAY-SESSION-LIFETIME-1234",signerId="row-one",bearerSecret="f".repeat(64);
 const copyBytes=await sourcePdf(1),copyHash=await sha256Hex(copyBytes);
 const copy=await storage.put({path:"payment-sheets/"+id+"/signers/"+signerId+"/private.pdf",bytes:copyBytes,contentType:"application/pdf"});
 const email="long-session-payee@example.org";
 await meta.create("paymentSheets",id,{
  id,documentType:"PAYMENT_SHEET",recordOrigin:"TRIAL",environment:"TRIAL",trialData:true,fixture:true,fixtureRunId:"payment-sheet-unbounded-session",
  requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",originalHash:copyHash,originalStorageId:copy.id,
  audit:[],signerCopies:[{signerId,storageId:copy.id,copyHash,originalHash:copyHash}],
  signers:[{signerId,email,uid:null,status:"SENT",invitationStatus:"SENT",paymentMethod:"bank_account",amount:125000,currency:"TZS",
   tokenHash:await sha256Hex(new TextEncoder().encode(bearerSecret)),emailHash:await sha256Hex(new TextEncoder().encode(email)),
   emailLinkStatus:"issued",
   emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 const service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret},now:()=>new Date(clock)});
 const bearerToken=id+"."+signerId+"."+bearerSecret;
 const opened=await service.openSigner({id,signerId,token:bearerToken});
 assert.equal(opened.signer.sessionExpiresAt,null,"a redeemed signer session has no idle expiry");
 const reopened=await service.openSigner({id,signerId,token:bearerToken});
 assert.equal(reopened.signer.sessionExpiresAt,null,"the original invitation may create a fresh session when reopened");
 const afterIdle=new Date("2029-12-27T12:00:00.000Z");
 assert.ok(afterIdle.getTime()>clock.getTime(),"a long idle period has elapsed before the existing session is resumed");
 clock=afterIdle;
 const resumedCopy=await service.signerCopyForSession({id,signerId,sessionToken:reopened.signer.sessionToken});
 assert.equal(await sha256Hex(resumedCopy.bytes),copyHash,"the same active session can reopen its assigned signer copy after long idle time");
 const saved=await service.saveParticulars({id,signerId,sessionToken:reopened.signer.sessionToken,particulars:{paymentMethod:"bank_account",bankName:"Synthetic Bank",accountName:"Long Session Payee",accountNumber:"123456789"}});
 assert.equal(saved.ok,true,"the same active session can save particulars after a long idle period");
 const persisted=await meta.get("paymentSheets",id);
 assert.equal(persisted.signers[0].sessionTokenStatus,"active");
 assert.equal(persisted.signers[0].sessionExpiresAt,null);
 assert.ok(persisted.signers[0].particularsCiphertext,"the saved particulars remain encrypted");
});

test("a redeemed payee session cannot submit particulars for a different existing payee row",async()=>{
 const now=new Date("2026-12-27T12:00:00.000Z"),meta=memoryMeta(),storage=memoryStorage();
 const id="PAY-ROW-ISOLATION-1234",signerId="row-one",secret="d".repeat(64);
 await meta.create("paymentSheets",id,{
  id,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",ownerCollectionEmail:"payer@example.org",
  confidentialityDeclaration:{accepted:true},originalHash:"source-hash",audit:[],signerCopies:[],
  signers:[
   {signerId,email:"one@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",tokenHash:await sha256Hex(new TextEncoder().encode(secret)),emailHash:await sha256Hex(new TextEncoder().encode("one@example.org")),emailLinkStatus:"issued",emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0},
   {signerId:"row-two",email:"two@example.org",uid:null,status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",tokenHash:"e".repeat(64),emailHash:await sha256Hex(new TextEncoder().encode("two@example.org")),emailLinkStatus:"issued",emailLinkTokenHistory:[],emailLinkSessions:[],particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}
  ]
 });
 const service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:secret},now:()=>now});
 const opened=await service.openSigner({id,signerId,token:id+"."+signerId+"."+secret});
 await assert.rejects(()=>service.saveParticulars({id,signerId:"row-two",sessionToken:opened.signer.sessionToken,particulars:{bankName:"Synthetic Bank",accountName:"Other Payee",accountNumber:"123456"}}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
 const stored=await meta.get("paymentSheets",id);
 assert.equal(stored.signers[1].particularsCiphertext,null,"a payee session cannot write another person's row");
});





