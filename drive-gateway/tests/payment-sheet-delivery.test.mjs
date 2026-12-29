import test from "node:test";
import assert from "node:assert/strict";
import {PDFDocument} from "pdf-lib";
import {createPaymentSheetService,sha256Hex,PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT} from "../src/paymentSheet.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

const ID="PAY-DELIVERY-12345678";
const DRAWN_SIGNATURE="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const finance={uid:"finance-1",sourceCollection:"employees",sourceRecordId:"finance-1",displayName:"Finance Attendant",role:"Finance Officer",email:"finance@example.org",engagementType:"Staff"};

test("authorised row delivery reaches the named Implementer and register-resolved Finance attendant; compiled archive reaches Finance",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),notifications=[];
 const source=await PDFDocument.create({updateMetadata:false});source.addPage([612,792]);
 const originalBytes=new Uint8Array(await source.save({useObjectStreams:false,updateMetadata:false}));
 const original=await storage.put({path:"payment-sheets/"+ID+"/original.pdf",bytes:originalBytes,contentType:"application/pdf"});
 const compiledDoc=await PDFDocument.create({updateMetadata:false});compiledDoc.addPage([612,792]).drawText("SIGNED PAYEE SIGNATURE",{x:42,y:720});
 const compiledBytes=new Uint8Array(await compiledDoc.save({useObjectStreams:false,updateMetadata:false}));
 const compiledAsset=await storage.put({path:"payment-sheets/"+ID+"/compiled.pdf",bytes:compiledBytes,contentType:"application/pdf"});
 const signedDoc=await PDFDocument.create({updateMetadata:false});
 signedDoc.addPage([612,792]).drawText("Synthetic signed payee document",{x:42,y:720});
 const signedBytes=new Uint8Array(await signedDoc.save({useObjectStreams:false,updateMetadata:false}));
 const signed=await storage.put({path:"payment-sheets/"+ID+"/signed.pdf",bytes:signedBytes,contentType:"application/pdf"});
 const detailsDoc=await PDFDocument.create({updateMetadata:false});detailsDoc.addPage([612,792]).drawText("BANK ACCOUNT PARTICULARS",{x:42,y:720});
 const detailsBytes=new Uint8Array(await detailsDoc.save({useObjectStreams:false,updateMetadata:false}));
 const details=await storage.put({path:"payment-sheets/"+ID+"/payee-particulars.pdf",bytes:detailsBytes,contentType:"application/pdf"});
 const signaturePayload=new TextEncoder().encode(JSON.stringify({type:"typed",value:"Payee One",signerName:"Payee One",signedDate:"2026-12-28"}));
 const signature=await storage.put({path:"payment-sheets/"+ID+"/signature.json",bytes:signaturePayload,contentType:"application/json"});
 const record={
  id:ID,documentType:"PAYMENT_SHEET",paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0"},
  requesterUid:"requester-1",documentOwnerUid:"requester-1",requesterEmail:"requester@example.org",
  implementerEmail:"implementer@example.org",deliveryRecipientsRequired:true,
  financeAttendantUid:"finance-1",financeAttendant:{uid:"finance-1"},
  authoriserStatus:"ASSIGNED",authoriserUid:"ed-1",authoriserEmail:"ed@example.org",
  authoriserAccessDeclaration:{accepted:true,version:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION,text:PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_TEXT,actorUid:"ed-1",acceptedAt:"2026-12-28T11:00:00.000Z"},
  title:"Field payment",period:"December 2026",status:"IN_PROGRESS",originalStorageId:original.id,originalHash:await sha256Hex(originalBytes),
  compiledSheetStorageId:compiledAsset.id,compiledSheetHash:await sha256Hex(compiledBytes),
  signers:[{signerId:"row-one",signerName:"Payee One",email:"payee@example.org",status:"SIGNED",confirmed:true,flagged:false,amount:125000,currency:"TZS",signedStorageId:signed.id,signedHash:await sha256Hex(signedBytes),requesterPaymentDetailsStorageId:details.id,requesterPaymentDetailsHash:await sha256Hex(detailsBytes),signatureStorageId:signature.id,signatureField:{page:1,x:10,y:20,width:30,height:8},nameField:{page:1,x:10,y:30,width:30,height:5},dateField:{page:1,x:45,y:30,width:20,height:5}}],
  audit:[]
 };
 await meta.create("paymentSheets",ID,record);
 const service=createPaymentSheetService({
  meta,storage,env:{},
  resolvePaymentSheetFinanceAttendant:async uid=>String(uid)==="finance-1"?finance:null,
  listPaymentSheetFinanceAttendants:async()=>[finance],
  verifyPaymentSheetExecutiveDirector:async actor=>actor?.uid==="ed-1",
  notifyRequester:async message=>{notifications.push(message);return {accepted:true};},
  now:()=>new Date("2026-12-28T12:00:00.000Z")
 });
 const actor={uid:"ed-1",email:"ed@example.org",emailVerified:true};
 const authority={uid:"ed-1",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-1",delegationId:null};
 const authoriserDocument=await service.authorisationDocumentPdf({id:ID,actor,authority});
 const completePdf=await PDFDocument.load(authoriserDocument.bytes);
 assert.equal(completePdf.getPageCount(),3,"the authenticated authoriser review contains the cover, signed payee document and verified particulars");
 assert.equal(await sha256Hex(authoriserDocument.bytes),authoriserDocument.hash);
 const result=await service.authoriseRows({
  id:ID,actor,authority,
  signature:{type:"drawn",value:DRAWN_SIGNATURE},
  decisions:[{signerId:"row-one",decision:"AUTHORISED"}],
  appUrl:"https://irpa.example.org"
 });
 assert.equal(result.allDecided,true);
 assert.equal(result.requesterNotificationStatus,"SENT");
 assert.equal(notifications.some(item=>item.email==="requester@example.org"),true,"requester receives the decision notice");
 const archived=await meta.get("paymentSheets",ID);
 assert.equal(archived.signers[0].status,"AUTHORISED","the authorised decision is retained in the payment-sheet archive");
 assert.ok(archived.audit.some(event=>event.event==="PAYMENT_SIGNER_AUTHORISED"),"the audit archive records the authorisation event");
 assert.deepEqual(result.recipientDeliveryStatuses.map(item=>item.recipientRole),["IMPLEMENTER","FINANCE"]);
 assert.equal(result.compiledFinanceNotificationStatus,"SENT");
 assert.equal(notifications.some(item=>item.email==="implementer@example.org"&&item.kind==="payment-sheet-implementer-delivery"),true);
 assert.equal(notifications.some(item=>item.email==="finance@example.org"&&item.kind==="payment-sheet-finance-delivery"),true);
 assert.equal(notifications.some(item=>item.email==="finance@example.org"&&item.kind==="payment-sheet-finance-compiled-delivery"),true);
 const implementerPdf=await service.deliveryPdf({id:ID,signerId:"row-one",actor:{uid:"implementer-1",email:"implementer@example.org",emailVerified:true}});
 assert.equal((await PDFDocument.load(implementerPdf.bytes)).getPageCount(),2);
 const financePdf=await service.deliveryPdf({id:ID,signerId:"row-one",actor:{uid:"finance-1",email:"finance@example.org",emailVerified:true}});
 assert.equal((await PDFDocument.load(financePdf.bytes)).getPageCount(),2);
 await assert.rejects(()=>service.deliveryPdf({id:ID,signerId:"row-one",actor:{uid:"forwarded-link",email:"outsider@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_SHEET_DELIVERY_RECIPIENT_MISMATCH");
 const compiled=await service.financeCompiledPdf({id:ID,actor:{uid:"finance-1",email:"finance@example.org",emailVerified:true}});
 assert.equal(await sha256Hex(compiled.bytes),compiled.hash);
 assert.equal((await PDFDocument.load(compiled.bytes)).getPageCount(),2,"Finance receives the authorised sheet plus the verified particulars page");
 await assert.rejects(()=>service.financeCompiledPdf({id:ID,actor:{uid:"outsider",email:"finance@example.org",emailVerified:true}}),error=>error.code==="PAYMENT_FINANCE_ACCESS_FORBIDDEN");
});
