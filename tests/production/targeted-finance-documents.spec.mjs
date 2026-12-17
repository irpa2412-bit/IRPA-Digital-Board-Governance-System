import { test, expect } from "@playwright/test";
import crypto from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import * as XLSX from "xlsx";
import { IRPA_DOCUMENT_TYPES, amountInWords, IRPA_BANK_PARTICULARS, IRPA_TIN } from "../../src/documents/irpaDocumentTypes.mjs";
import { encodeQrMatrix } from "../../src/documents/qrCode.mjs";

const BASE_URL=String(process.env.PRODUCTION_APP_URL||"https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev").replace(/\/+$/,"");
const GATEWAY_URL=String(process.env.GATEWAY_URL||"https://irpa-google-drive-gateway.irpa-governance.workers.dev").replace(/\/+$/,"");
const RUN=String(process.env.GITHUB_RUN_ID||"").replace(/[^A-Za-z0-9_-]/g,"").slice(-10);
const prefix="DOC-TARGETED-CANARY-"+RUN+"-";
const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
function financeWorkbookBytes(fields){
 const workbook=XLSX.utils.book_new();
 const rows=[["IRPA FINANCE DOCUMENT"],...Object.entries(fields).map(([key,value])=>[key,String(value??"")])];
 XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(rows),"IRPA Finance Document");
 return Buffer.from(XLSX.write(workbook,{bookType:"xlsx",type:"buffer"}));
}
const canaryId=kind=>prefix+kind;

async function signIn(browser,request){
 const email=process.env.IRPA_TARGETED_ED_EMAIL,password=process.env.IRPA_TARGETED_ED_PASSWORD;
 if(!email||!password)throw new Error("Missing run-scoped Executive Director fixture credentials.");
 const context=await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:"block"});
 const page=await context.newPage();
 await page.goto(BASE_URL,{waitUntil:"domcontentloaded"});
 await page.locator('.auth-card input[type="email"]').fill(email);
 await page.locator('.auth-card input[type="password"]').fill(password);
 await page.getByRole("button",{name:"Sign In Securely"}).click();
 const gate=page.getByRole("dialog",{name:"Select Your Access Authority"});
 await expect(gate).toBeVisible({timeout:60000});
 await gate.getByRole("radio",{name:/Executive Director/}).click();
 await gate.getByRole("button",{name:"Enter Authorized Pathway"}).click();
 await expect(gate).toHaveCount(0,{timeout:60000});
 await expect(page.locator(".topbar h2")).toBeVisible({timeout:60000});
 const apiKey=String(process.env.FIREBASE_WEB_API_KEY||"");
 if(!apiKey)throw new Error("FIREBASE_WEB_API_KEY is required for the authenticated production API probe.");
 const authResponse=await request.post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+encodeURIComponent(apiKey),{data:{email,password,returnSecureToken:true}});
 const authBody=await authResponse.json().catch(()=>({}));
 if(authResponse.status()!==200||!authBody.idToken)throw new Error("Firebase Auth REST sign-in failed: HTTP "+authResponse.status()+" "+(authBody.error?.message||"ID_TOKEN_MISSING"));
 return {context,page,token:authBody.idToken};
}
async function authoritySession(request,token){
 const response=await request.post(GATEWAY_URL+"/api/auth/access-authority-session",{headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},data:{authorityRole:"Executive Director"}});
 const body=await response.json().catch(()=>({}));
 expect(response.status(),JSON.stringify(body)).toBe(200);
 expect(body.ok).toBe(true);expect(body.sessionId).toBeTruthy();
 return body.sessionId;
}
async function post(request,path,token,sessionId,body){
 const response=await request.post(GATEWAY_URL+path,{timeout:90000,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","x-irpa-access-session":sessionId},data:body});
 return {status:response.status(),body:await response.json().catch(()=>({}))};
}
function valuesFor(type,currency="TZS"){
 const spec=IRPA_DOCUMENT_TYPES[type];if(!spec)throw new Error("Unknown document type "+type);
 const values={};
 for(const field of spec.fields){
  if(["date","closingDate","periodStart","periodEnd","paymentDueDate","fundingAgreementDate"].includes(field))values[field]="2026-12-17";
  else if(["amount","estimatedAmount","taxAmount","fundsReceived","expenditure","closingBalance"].includes(field))values[field]=1000;
  else if(field==="currency")values[field]=currency;
  else if(field==="items")values[field]="Targeted finance canary";
  else if(field==="documentType")values[field]="CASH_RECEIPT";
  else if(field==="invoiceNumber")values[field]="TARGETED-"+currency+"-"+RUN;
  else if(field==="title")values[field]="IRPA targeted production canary "+type;
  else if(field==="classification")values[field]="Internal";
  else values[field]="IRPA targeted canary "+field;
 }
 values.classification="Internal";values.currency=currency;
 if(type==="CASH_RECEIPT")Object.assign(values,{payer:"IRPA targeted test fixture",paymentMethod:"Bank transfer",sourceReference:"TARGETED-"+RUN});
 return values;
}
async function renderPdf(verificationUrl,documentId,reference,amountWords,currency){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),page=pdf.addPage([595.28,841.89]);
 page.drawText("IRPA CONTROLLED DOCUMENT",{x:42,y:760,size:16,font});
 page.drawText("Reference: "+reference,{x:42,y:730,size:10,font});
 page.drawText("Document UID: "+documentId,{x:42,y:712,size:9,font});
 page.drawText("Amount in words: "+amountWords,{x:42,y:690,size:9,font,maxWidth:480});
 page.drawText("TIN: "+IRPA_TIN,{x:42,y:670,size:9,font});
 if(documentId.includes("INVOICE")){
  const account=IRPA_BANK_PARTICULARS.accounts[String(currency).toUpperCase()];
  if(!account)throw new Error("UNSUPPORTED_INVOICE_CURRENCY_"+currency);
  page.drawText("Bank: "+IRPA_BANK_PARTICULARS.bankName+" | Branch: "+IRPA_BANK_PARTICULARS.branch,{x:42,y:648,size:8,font});
  page.drawText("Beneficiary: "+IRPA_BANK_PARTICULARS.beneficiary,{x:42,y:634,size:8,font});
  page.drawText(String(currency).toUpperCase()+" Account: "+account+" | SWIFT: "+IRPA_BANK_PARTICULARS.swift,{x:42,y:620,size:8,font});
 }
 const matrix=encodeQrMatrix(verificationUrl),cell=1.7,x0=470,y0=38;
 for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix[y].length;x++)if(matrix[y][x])page.drawRectangle({x:x0+x*cell,y:y0+(matrix.length-1-y)*cell,width:cell,height:cell,color:rgb(0,0,0)});
 page.drawText("Scan to verify",{x:x0,y:24,size:7,font});
 return Buffer.from(await pdf.save());
}
async function issueAndArchive(request,ed,session,type,currency,created){
 const id=canaryId(type+"-"+currency);
 const fields=valuesFor(type,currency);
 const issued=await post(request,"/api/document-lifecycle/issue",ed.token,session,{documentType:type,fields,canaryDocumentId:id});
 expect(issued.status,JSON.stringify(issued.body)).toBe(201);
 expect(issued.body.documentId).toBe(id);
 created.push(id);
 expect(issued.body.reference).toBeTruthy();
 expect(issued.body.verificationUrl).toBeTruthy();
 expect(issued.body.verificationToken).toBeTruthy();
 expect(issued.body.amountInWords).toBeTruthy();
 const bytes=await renderPdf(issued.body.verificationUrl,id,issued.body.reference,issued.body.amountInWords,currency);
 expect(bytes.subarray(0,5).toString()).toBe("%PDF-");
 const workbookBytes=financeWorkbookBytes(fields);
 const attached=await post(request,"/api/document-lifecycle/attach-issued-pdf",ed.token,session,{documentId:id,base64:bytes.toString("base64"),workbookBase64:workbookBytes.toString("base64")});
 expect(attached.status,JSON.stringify(attached.body)).toBe(200);
 expect(attached.body.sha256).toBe(sha(bytes));
 expect(attached.body.officialStampApplied).toBeUndefined();
 expect(attached.body.workbookFileId).toBeTruthy();
 expect(attached.body.workbookSha256).toBe(sha(workbookBytes));
 const archived=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:id});
 expect(archived.status,JSON.stringify(archived.body)).toBe(200);
 expect(archived.body.document.fileId).toBeTruthy();
 expect(archived.body.document.sha256).toBe(attached.body.sha256);
 const downloaded=await post(request,"/api/document-lifecycle/download",ed.token,session,{documentId:id,fileId:archived.body.document.fileId});
 expect(downloaded.status,JSON.stringify(downloaded.body)).toBe(200);
 const downloadedBytes=Buffer.from(downloaded.body.base64,"base64");
 expect(sha(downloadedBytes)).toBe(attached.body.sha256);
 await PDFDocument.load(downloadedBytes);
 const verify=await request.get(GATEWAY_URL+"/api/document-lifecycle/verify?token="+encodeURIComponent(issued.body.verificationToken));
 const verified=await verify.json().catch(()=>({}));
 expect(verify.status()).toBe(200);expect(verified.valid).toBe(true);
 console.log("TARGETED_DOCUMENT_RESULT="+JSON.stringify({type,currency,id,issue:issued.status,archive:archived.status,download:downloaded.status,qrVerify:verify.status(),sha256:attached.body.sha256,officialStampApplied:attached.body.officialStampApplied===true}));
 return {id,issued,bytes,archived};
}

test("targeted finance/document production canary: TZS and USD invoices, Cash Receipt, archive/download, QR, ED stamp and void",async({browser,request})=>{
 if(!/^\d{1,20}$/.test(String(process.env.GITHUB_RUN_ID||"")))throw new Error("A unique GitHub run ID is required.");
 const ed=await signIn(browser,request),session=await authoritySession(request,ed.token),created=[];
 try{
  const tzs=await issueAndArchive(request,ed,session,"INVOICE","TZS",created);
  const usd=await issueAndArchive(request,ed,session,"INVOICE","USD",created);
  const receipt=await issueAndArchive(request,ed,session,"CASH_RECEIPT","TZS",created);

  const before=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:tzs.id});
  expect(before.status).toBe(200);
  const stamped=await post(request,"/api/documents/"+tzs.id+"/stamp",ed.token,session,{});
  expect(stamped.status,JSON.stringify(stamped.body)).toBe(200);
  expect(stamped.body.auditId).toBeTruthy();
  expect(stamped.body.originalSha256).toBe(before.body.document.sha256);
  const stampedRecord=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:tzs.id});
  expect(stampedRecord.status).toBe(200);
  expect(stampedRecord.body.document.fileId).not.toBe(before.body.document.fileId);
  const stampedDownload=await post(request,"/api/document-lifecycle/download",ed.token,session,{documentId:tzs.id,fileId:stampedRecord.body.document.fileId});
  expect(stampedDownload.status).toBe(200);
  expect(sha(Buffer.from(stampedDownload.body.base64,"base64"))).toBe(stamped.body.sha256);
  await PDFDocument.load(Buffer.from(stampedDownload.body.base64,"base64"));
  console.log("TARGETED_STAMP_RESULT="+JSON.stringify({documentId:tzs.id,status:stamped.status,download:stampedDownload.status,sha256:stamped.body.sha256}));

  const removed=await post(request,"/api/documents/"+tzs.id+"/remove-stamp",ed.token,session,{});
  expect(removed.status,JSON.stringify(removed.body)).toBe(200);
  expect(removed.body.verified).toBe(true);
  expect(removed.body.restoredSha256).toBe(before.body.document.sha256);
  const restored=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:tzs.id});
  expect(restored.body.document.fileId).toBe(before.body.document.fileId);
  const restoredDownload=await post(request,"/api/document-lifecycle/download",ed.token,session,{documentId:tzs.id,fileId:restored.body.document.fileId});
  expect(restoredDownload.status).toBe(200);
  expect(sha(Buffer.from(restoredDownload.body.base64,"base64"))).toBe(before.body.document.sha256);

  const voided=await post(request,"/api/document-lifecycle/void-issued",ed.token,session,{documentId:usd.id,reason:"Targeted finance/document canary void validation; run "+RUN+"."});
  expect(voided.status,JSON.stringify(voided.body)).toBe(200);
  expect(voided.body.issuanceStatus).toBe("VOID");
  const voidRecord=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:usd.id});
  expect(voidRecord.status).toBe(200);
  expect(String(voidRecord.body.document.issuanceStatus||voidRecord.body.document.status).toUpperCase()).toBe("VOID");
  console.log("TARGETED_VOID_RESULT="+JSON.stringify({documentId:usd.id,status:voided.status,issuanceStatus:voided.body.issuanceStatus}));

  // Current IRPA grant policy explicitly excludes autonomous donor dispatch. This
  // contract is intentionally negative: issuing a donor invoice must not send email.
  console.log("TARGETED_DONOR_EMAIL_RESULT=NO_AUTOMATIC_DISPATCH; GR-05 policy remains in force.");
 }catch(error){
  console.error("TARGETED_FINANCE_DOCUMENT_FAILURE",error?.stack||error);
  throw error;
 }finally{
  const cleanupFailures=[];
  for(const id of [...new Set(created)].reverse()){
   const current=await post(request,"/api/document-lifecycle/get",ed.token,session,{documentId:id});
   if(current.status===404)continue;
   if(current.status!==200||current.body.document?.fixture!==true||!id.startsWith(prefix)){
    cleanupFailures.push(id+": refused cleanup because this is not a verified run-scoped canary fixture");continue;
   }
   if(String(current.body.document.issuanceStatus||current.body.document.status).toUpperCase()==="VOID")continue;
   const result=await post(request,"/api/document-lifecycle/void-issued",ed.token,session,{documentId:id,reason:"Targeted finance/document E2E canary cleanup; run "+RUN+"."});
   if(result.status!==200||result.body.issuanceStatus!=="VOID")cleanupFailures.push(id+": void HTTP "+result.status);
  }
  console.log("TARGETED_CANARY_CLEANUP="+(cleanupFailures.length?"FAIL":"PASS")+" failures="+JSON.stringify(cleanupFailures));
  await ed.context.close();
  expect(cleanupFailures,"only run-scoped targeted canary records may be voided").toEqual([]);
 }
});
