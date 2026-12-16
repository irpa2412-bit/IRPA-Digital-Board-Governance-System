import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import crypto from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { IRPA_DOCUMENT_TYPES, amountInWords } from "../../src/documents/irpaDocumentTypes.mjs";
import { encodeQrMatrix } from "../../src/documents/qrCode.mjs";

const BASE_URL=String(process.env.PRODUCTION_APP_URL||"https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev").replace(/\/+$/,"");
const GATEWAY_URL=String(process.env.GATEWAY_URL||"https://irpa-google-drive-gateway.irpa-governance.workers.dev").replace(/\/+$/,"");
const RUN=String(process.env.GITHUB_RUN_ID||Date.now()).replace(/[^A-Za-z0-9_-]/g,"").slice(-10);
const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
const canaryId=type=>"DOC-GOLIVE-CANARY-"+RUN+"-"+type;
const apiIssuedTypes=Object.freeze([
 "PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE",
 "INVOICE","PAYMENT_VOUCHER","DONOR_INVOICE_FUND_REQUEST","DONOR_INVOICE","CASH_RECEIPT","EXPENSE_CLAIM_TRAVEL_AUTHORISATION",
 "PETTY_CASH_IMPREST_VOUCHER","DONOR_FINANCIAL_REPORT"
]);
const documentCheckAccounting=Object.freeze({registered:14,apiIssued:13,liveIssueCanaries:12,protectedEvidenceTypes:["CASH_RECEIPT"],uiRegisterType:"DOCUMENT_REGISTER",totalChecks:14});


async function logPageDiagnostics(page,label){
 const state=await page.evaluate(()=>{
  const visible=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return s.display!=="none"&&s.visibility!=="hidden"&&Number(s.opacity||1)>0&&r.width>0&&r.height>0};
  const texts=selector=>[...document.querySelectorAll(selector)].filter(visible).map(el=>(el.innerText||el.getAttribute("aria-label")||el.textContent||"").replace(/\s+/g," ").trim()).filter(Boolean);
  const dialogs=[...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="alert"],[role="status"],[aria-modal="true"],.modal,.overlay,.banner')].filter(visible).map(el=>(el.innerText||el.textContent||"").replace(/\s+/g," ").trim()).filter(Boolean);
  const selected=document.querySelector('[aria-label="Navigate to a sub-portal within the current portal"]');
  const active=[...document.querySelectorAll('nav button.active,aside button.active,[aria-current="page"],[aria-selected="true"]')].filter(visible).map(el=>(el.innerText||el.getAttribute("aria-label")||"").replace(/\s+/g," ").trim());
  return {url:location.href,headings:texts("h1,h2,h3"),buttons:texts("button"),links:texts("a"),dialogs,activePortal:document.querySelector(".topbar h2")?.innerText||null,activeMenuItems:active,portalNavigator:selected?{value:selected.value,options:[...selected.options].map(o=>o.text)}:null,dataGate:{dialogVisible:[...document.querySelectorAll('[role="dialog"]')].some(el=>visible(el)&&/data environment/i.test(el.innerText||"")),sessionStorageEnvironment:sessionStorage.getItem("irpaDataEnvironment"),localStorageEnvironment:localStorage.getItem("irpaDataEnvironment"),visibleGateText:dialogs.filter(x=>/environment|trial data|actual data/i.test(x))}};
 });
 console.log("DOCUMENTS_E2E_DIAGNOSTICS="+JSON.stringify({label,...state}));
 return state;
}
function attachFailureDiagnostics(page){
 const evidence={requests:[],console:[]};
 page.on("request",request=>evidence.requests.push({method:request.method(),url:request.url(),status:null,body:null}));
 page.on("response",async response=>{
  const request=response.request();
  const entry=[...evidence.requests].reverse().find(item=>item.url===request.url()&&item.method===request.method()&&item.status===null);
  const body=await response.text().catch(error=>"<response body unavailable: "+error.message+">");
  if(entry){entry.status=response.status();entry.body=body.slice(0,12000);}
  else evidence.requests.push({method:request.method(),url:request.url(),status:response.status(),body:body.slice(0,12000)});
 });
 page.on("requestfailed",request=>evidence.requests.push({method:request.method(),url:request.url(),status:"FAILED",body:request.failure()?.errorText||null}));
 page.on("console",message=>{if(message.type()==="error")evidence.console.push({text:message.text(),location:message.location()});});
 page.on("pageerror",error=>evidence.console.push({text:error.message,stack:error.stack||null}));
 return evidence;
}
async function dumpFailureEvidence(page,evidence,label){
 const pageText=await page.locator("body").innerText({timeout:5000}).catch(error=>"<page text unavailable: "+error.message+">");
 console.log("DOCUMENTS_E2E_FAILURE_DUMP="+JSON.stringify({label,url:page.url(),pageText,requests:evidence.requests,console:evidence.console}));
}
async function dumpRegisterDiagnostics(page,evidence,label,registerPanel){
 const state=await page.evaluate(()=>{
  const visible=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return s.display!=="none"&&s.visibility!=="hidden"&&r.width>0&&r.height>0;};
  const panel=[...document.querySelectorAll("section.panel")].find(el=>/IRPA Issued Document Register/.test(el.innerText||""));
  const table=panel?.querySelector("table");
  const controls=[...(panel?.querySelectorAll("input,select,button")||[])].filter(visible).map(el=>({tag:el.tagName,label:el.getAttribute("aria-label")||el.labels?.[0]?.innerText||el.innerText||"",value:el.value??null,disabled:!!el.disabled}));
  return {url:location.href,pageText:(document.body?.innerText||"").slice(0,20000),tableText:table?.innerText||null,rowCount:table?.querySelectorAll("tbody tr").length??0,controls};
 });
 const panelText=registerPanel?await registerPanel.innerText().catch(()=>null):null;
 console.log("DOCUMENT_REGISTER_FAILURE_DIAGNOSTICS="+JSON.stringify({label,...state,panelText,registerRequests:evidence.requests.filter(x=>x.url.includes("/api/document-lifecycle/issued-register"))}));
}
async function signIn(browser,request,email,password,label,authorityRole){
 if(!email||!password)throw new Error("Missing run-scoped production E2E credentials for "+label);
 // Playwright page.route fixtures below must see every Gateway request. A previously
 // installed service worker can bypass Playwright routing and send the isolated
 // TRIAL UI download to the real staging Worker with a production Firebase token.
 const context=await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:"block"});
 const page=await context.newPage();
 await page.goto(BASE_URL,{waitUntil:"domcontentloaded"});
 await page.locator('.auth-card input[type="email"]').fill(email);
 await page.locator('.auth-card input[type="password"]').fill(password);
 await page.getByRole("button",{name:"Sign In Securely"}).click();
 const authorityGate=page.getByRole("dialog",{name:"Select Your Access Authority"});
 await expect(authorityGate).toBeVisible({timeout:60000});
 await authorityGate.getByRole("radio",{name:new RegExp(authorityRole)}).click();
 await authorityGate.getByRole("button",{name:"Enter Authorized Pathway"}).click();
 await expect(authorityGate).toHaveCount(0,{timeout:60000});
 await expect(page.locator(".topbar h2")).toBeVisible({timeout:60000});

 const apiKey=String(process.env.FIREBASE_WEB_API_KEY||"");
 if(!apiKey)throw new Error("FIREBASE_WEB_API_KEY is required for the authenticated production API probe.");
 const authResponse=await request.post("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key="+encodeURIComponent(apiKey),{
  data:{email,password,returnSecureToken:true}
 });
 const authBody=await authResponse.json().catch(()=>({}));
 if(authResponse.status()!==200||!authBody.idToken)throw new Error("Firebase Auth REST sign-in failed for "+label+": HTTP "+authResponse.status()+" "+(authBody.error?.message||"ID_TOKEN_MISSING"));
 console.log("E2E_AUTH_RESULT="+label+":HTTP "+authResponse.status());
 return {context,page,token:authBody.idToken,authorityRole};
}
async function captureRoleMenu(user,label,role,sessionId){
 mkdirSync("test-results/role-menus",{recursive:true});
 // signIn() has already selected the server-verified authority and confirmed
 // that the authenticated workspace is visible. Keep that live page/context:
 // reloading the root URL re-enters the authority gate and invalidates the
 // screenshot flow instead of capturing the selected authority's menu.
 await expect(user.page.locator(".topbar h2")).toBeVisible({timeout:45000});
 await expect(user.page.locator("body")).toContainText(role,{timeout:15000});
 await user.page.screenshot({path:"test-results/role-menus/"+label+".png",fullPage:true});
 console.log("ROLE_MENU_SCREENSHOT="+label+":test-results/role-menus/"+label+".png");
}
async function authoritySession(request,token,role){
 const response=await request.post(GATEWAY_URL+"/api/auth/access-authority-session",{
  headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  data:{authorityRole:role}
 });
 const body=await response.json().catch(()=>({}));
 expect(response.status(),JSON.stringify(body)).toBe(200);
 expect(body.ok).toBe(true);
 expect(body.sessionId).toBeTruthy();
 return body.sessionId;
}
async function post(request,path,token,sessionId,body){
 const response=await request.post(GATEWAY_URL+path,{
  timeout:90_000,
  headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},
  data:body
 });
 return {status:response.status(),body:await response.json().catch(()=>({}))};
}
function valuesFor(type,refs){
 const spec=IRPA_DOCUMENT_TYPES[type],values={};
 for(const field of spec.fields){
  if(["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate","travelDates"].includes(field))values[field]="2026-12-15";
  else if(["amount","estimatedAmount","taxAmount","openingBalance","fundsReceived","expenditure","closingBalance"].includes(field))values[field]=1000;
  else if(field==="currency")values[field]=type==="INVOICE"?"USD":"TZS";
  else if(field==="items")values[field]="IRPA canary item";
  else if(field==="documentType")values[field]="CASH_RECEIPT";
  else if(field==="procurementRequestReference")values[field]=refs.PROCUREMENT_REQUEST;
  else if(field==="requestForQuotationReference")values[field]=refs.REQUEST_FOR_QUOTATION;
  else if(field==="purchaseOrderReference")values[field]=refs.PURCHASE_ORDER;
  else if(field==="deliveryNoteReference")values[field]=refs.DELIVERY_NOTE;
  else if(field==="invoiceNumber"&&type==="INVOICE")values[field]="INVOICE";
  else if(field==="goodsReceivedNoteReference")values[field]=refs.GOODS_SERVICES_RECEIVED_NOTE;
  else if(field==="invoiceReference")values[field]=refs.INVOICE;
  else if(field==="donorFundRequestReference")values[field]=refs.DONOR_INVOICE_FUND_REQUEST;
  else if(field==="title")values[field]="IRPA production canary "+type;
  else if(field==="classification")values[field]="Internal";
  else values[field]="IRPA canary "+field;
 }
 values.classification="Internal";
 values.currency=values.currency||"TZS";
 return values;
}
async function renderPdf(page,letterheadPng,verificationUrl,documentId,reference,amountInWords){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 const sheet=pdf.addPage([595.28,841.89]);
 const header=await pdf.embedPng(letterheadPng);
 sheet.drawImage(header,{x:0,y:0,width:595.28,height:841.89});
 sheet.drawText("IRPA CONTROLLED DOCUMENT",{x:42,y:690,size:15,font});
 sheet.drawText("Reference: "+reference,{x:42,y:662,size:10,font});
 sheet.drawText("Document UID: "+documentId,{x:42,y:644,size:9,font});
 if(amountInWords)sheet.drawText("Amount in words: "+amountInWords,{x:42,y:624,size:9,font,maxWidth:480});
 const matrix=encodeQrMatrix(verificationUrl),cell=2.2,total=matrix.length*cell;
 for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix[y].length;x++)if(matrix[y][x]){
  sheet.drawRectangle({x:470+x*cell,y:36+(matrix.length-1-y)*cell,width:cell,height:cell,color:rgb(0,0,0)});
 }
 sheet.drawText("Scan to verify",{x:470,y:24,size:7,font});
 sheet.drawText("Original institutional record",{x:42,y:42,size:8,font});
 return Buffer.from(await pdf.save());
}

test("production E2E: 12 live issue canaries, Cash Receipt evidence guard and Document Register, role access, QR, UID, void and ED stamp lifecycle",async({browser,request})=>{
 expect(Object.keys(IRPA_DOCUMENT_TYPES)).toHaveLength(14);
 const healthResponse=await request.get(GATEWAY_URL+"/health");
 expect(healthResponse.status()).toBe(200);
 const liveHealth=await healthResponse.json();
 console.log("LIVE_PRODUCTION_HEALTH="+JSON.stringify(liveHealth));
 expect(liveHealth.ok).toBe(true);
 expect(liveHealth.environment).not.toBe("staging");
 expect(liveHealth.documentIssuanceModuleEnabled).toBe(true);
 expect(liveHealth.documentGovernanceEnforced).toBe(false);
 mkdirSync("test-results/production-document-pdfs",{recursive:true});
 const ed=await signIn(browser,request,process.env.IRPA_E2E_ED_EMAIL,process.env.IRPA_E2E_ED_PASSWORD,"executive-director","Executive Director");
 const edFailureEvidence=attachFailureDiagnostics(ed.page);
 const board=await signIn(browser,request,process.env.IRPA_E2E_BOARD_SECRETARY_EMAIL,process.env.IRPA_E2E_BOARD_SECRETARY_PASSWORD,"board-secretary","Board Secretary");
 const financeOfficer=await signIn(browser,request,process.env.IRPA_E2E_FINANCE_OFFICER_EMAIL,process.env.IRPA_E2E_FINANCE_OFFICER_PASSWORD,"finance-officer","Finance Officer");
 const procurementManager=await signIn(browser,request,process.env.IRPA_E2E_PROCUREMENT_MANAGER_EMAIL,process.env.IRPA_E2E_PROCUREMENT_MANAGER_PASSWORD,"procurement-manager","Procurement Manager");
 board.failureEvidence=attachFailureDiagnostics(board.page);
 financeOfficer.failureEvidence=attachFailureDiagnostics(financeOfficer.page);
 const edSession=await authoritySession(request,ed.token,"Executive Director");
 const boardSession=await authoritySession(request,board.token,"Board Secretary");
 const procurementSession=await authoritySession(request,procurementManager.token,"Procurement Manager");
 await captureRoleMenu(ed,"executive-director","Executive Director",edSession);
 await captureRoleMenu(board,"board-secretary","Board Secretary",boardSession);
 const created=[];
 // Reconcile only explicitly marked fixtures from the known prior production E2E runs.
 // Never delete these records: void each still-issued fixture with an audit reason.
 const priorRunIds=["49841882911","49846046999","49848515796","49850940970"];
 const priorRegister=await post(request,"/api/document-lifecycle/issued-register",ed.token,edSession,{});
 expect(priorRegister.status,JSON.stringify(priorRegister.body)).toBe(200);
 const priorFixtureResults=[];
 for(const row of priorRegister.body.documents||[]){
  const id=String(row.documentId||"");
  const ownerRun=priorRunIds.find(runId=>id.startsWith("DOC-GOLIVE-CANARY-"+runId+"-"));
  if(!ownerRun)continue;
  const detail=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:id});
  if(detail.status===404){priorFixtureResults.push({id,result:"already absent"});continue;}
  expect(detail.status,JSON.stringify(detail.body)).toBe(200);
  expect(detail.body.document.fixture,"only marked E2E fixtures may be reconciled").toBe(true);
  expect(detail.body.document.documentId||detail.body.document.id).toBe(id);
  if(String(detail.body.document.issuanceStatus||detail.body.document.status).toUpperCase()==="VOID"){
   priorFixtureResults.push({id,result:"already void"});continue;
  }
  const voided=await post(request,"/api/document-lifecycle/void-issued",ed.token,edSession,{
   documentId:id,reason:"Automated reconciliation of a leftover production E2E canary from run "+ownerRun+"."
  });
  expect(voided.status,JSON.stringify(voided.body)).toBe(200);
  expect(String(voided.body.issuanceStatus||"").toUpperCase()).toBe("VOID");
  priorFixtureResults.push({id,result:"voided"});
 }
 console.log("PRIOR_DOCUMENT_CANARY_RECONCILIATION="+JSON.stringify({runs:priorRunIds,results:priorFixtureResults}));
 try{
  const renderedLetterhead=await ed.page.evaluate(async()=>{
   const image=new Image();image.src="/assets/letterhead.svg";await image.decode();
   const canvas=document.createElement("canvas");canvas.width=1588;canvas.height=2246;
   const context=canvas.getContext("2d");context.drawImage(image,0,0,1588,2246);
   const pixels=context.getImageData(136,68,232,254).data;
   let logoPixels=0;
   for(let index=0;index<pixels.length;index+=4)if(pixels[index]<245||pixels[index+1]<245||pixels[index+2]<245)logoPixels++;
   return {base64:canvas.toDataURL("image/png").split(",")[1],logoPixels};
  });
  const letterheadPng=Buffer.from(renderedLetterhead.base64,"base64");
  expect(letterheadPng.length).toBeGreaterThan(1000);
  expect(renderedLetterhead.logoPixels).toBeGreaterThan(100);

  const types=apiIssuedTypes.filter(type=>type!=="CASH_RECEIPT");
  expect(apiIssuedTypes).toHaveLength(documentCheckAccounting.apiIssued);
  expect(Object.keys(IRPA_DOCUMENT_TYPES)).toHaveLength(documentCheckAccounting.registered);
  expect(documentCheckAccounting.totalChecks).toBe(documentCheckAccounting.apiIssued+1);
  expect(documentCheckAccounting.uiRegisterType).toBe("DOCUMENT_REGISTER");
  expect(apiIssuedTypes.every(type=>IRPA_DOCUMENT_TYPES[type]?.registration!==false)).toBe(true);
  const references={};
  const results={};
  const rejectedRegisterIssue=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{documentType:"DOCUMENT_REGISTER",fields:valuesFor("DOCUMENT_REGISTER",references)});
  expect(rejectedRegisterIssue.status,JSON.stringify(rejectedRegisterIssue.body)).toBe(400);
  expect(rejectedRegisterIssue.body.code).toBe("DOCUMENT_REGISTER_NOT_ISSUABLE");
  console.log("DOCUMENT_REGISTER_NOT_ISSUABLE_RESULT="+JSON.stringify({status:rejectedRegisterIssue.status,code:rejectedRegisterIssue.body.code}));
  expect(apiIssuedTypes).toHaveLength(documentCheckAccounting.apiIssued);
  expect(types).toHaveLength(documentCheckAccounting.liveIssueCanaries);
  expect(documentCheckAccounting.protectedEvidenceTypes).toEqual(["CASH_RECEIPT"]);
  // Cash Receipt evidence must be a genuine stored production record. The
  // isolated production E2E may create only TRIAL canary evidence, which the
  // Worker must reject; never manufacture a fake production financial source.
  const cashEvidenceId=canaryId("CASH_RECEIPT_EVIDENCE");
  const evidencePdf=await PDFDocument.create();
  evidencePdf.addPage([595.28,841.89]);
  const evidenceBytes=Buffer.from(await evidencePdf.save());
  const evidenceUpload=await post(request,"/api/document-lifecycle/upload",ed.token,edSession,{
   fileName:"cash-receipt-evidence-canary.pdf",
   contentType:"application/pdf",
   base64:evidenceBytes.toString("base64"),
   title:"Cash Receipt evidence security canary",
   documentType:"CASH_RECEIPT_EVIDENCE",
   archiveCategory:"Finance Documents",
   classification:"Confidential",
   canaryDocumentId:cashEvidenceId
  });
  expect(evidenceUpload.status,JSON.stringify(evidenceUpload.body)).toBe(201);
  expect(evidenceUpload.body.documentId).toBe(cashEvidenceId);
  created.push(cashEvidenceId);
  const cashReceiptFields=valuesFor("CASH_RECEIPT",references);
  Object.assign(cashReceiptFields,{
   incomeCategory:"MEMBERSHIP",
   sourceReference:"CANARY-BANK-"+RUN,
   evidenceDocumentId:cashEvidenceId,
   evidenceReference:evidenceUpload.body.reference,
   evidenceSha256:evidenceUpload.body.sha256,
   evidenceFileName:"cash-receipt-evidence-canary.pdf",
   evidenceFileId:evidenceUpload.body.fileId
  });
  const rejectedTrialEvidence=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
   documentType:"CASH_RECEIPT",fields:cashReceiptFields,canaryDocumentId:canaryId("CASH_RECEIPT")
  });
  expect(rejectedTrialEvidence.status,JSON.stringify(rejectedTrialEvidence.body)).toBe(409);
  expect(rejectedTrialEvidence.body.code).toBe("CASH_RECEIPT_EVIDENCE_REQUIRED");
  console.log("CASH_RECEIPT_EVIDENCE_GUARD_RESULT="+JSON.stringify({status:rejectedTrialEvidence.status,code:rejectedTrialEvidence.body.code,trialEvidenceRejected:true,currency:"TZS"}));
  const rejectedTrialEvidenceUsd=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
   documentType:"CASH_RECEIPT",fields:{...cashReceiptFields,currency:"USD"},canaryDocumentId:canaryId("CASH_RECEIPT-USD")
  });
  expect(rejectedTrialEvidenceUsd.status,JSON.stringify(rejectedTrialEvidenceUsd.body)).toBe(409);
  expect(rejectedTrialEvidenceUsd.body.code).toBe("CASH_RECEIPT_EVIDENCE_REQUIRED");
  console.log("CASH_RECEIPT_EVIDENCE_GUARD_RESULT="+JSON.stringify({status:rejectedTrialEvidenceUsd.status,code:rejectedTrialEvidenceUsd.body.code,trialEvidenceRejected:true,currency:"USD"}));
  for(const type of types){
   const id=canaryId(type);
   const fields=valuesFor(type,references);
   // Purchase Orders are released under a separately selected Procurement Manager
   // authority; the Executive Director is not in the PO release-role allowlist.
   const issuer=type==="PURCHASE_ORDER"?procurementManager:ed;
   const issuerSession=type==="PURCHASE_ORDER"?procurementSession:edSession;
   const issued=await post(request,"/api/document-lifecycle/issue",issuer.token,issuerSession,{
    documentType:type,fields,canaryDocumentId:id
   });
   expect(issued.status,JSON.stringify(issued.body)).toBe(201);
   expect(issued.body.documentId).toBe(id);
   if(fields.amount!==undefined)expect(issued.body.amountInWords).toMatch(/one thousand/i);
   created.push(id);
   references[type]=issued.body.reference;
   results[type]=issued.body;
   const words=fields.amount!==undefined?amountInWords(Number(fields.amount),String(fields.currency||"TZS").toUpperCase()):null;
   const pdf=await renderPdf(ed.page,letterheadPng,issued.body.verificationUrl,id,issued.body.reference,words);
   expect(pdf.subarray(0,5).toString()).toBe("%PDF-");
   if(type==="INVOICE"){
    writeFileSync("test-results/production-document-pdfs/INVOICE-USD.pdf",pdf);
    console.log("PRODUCTION_PDF_ARTIFACT="+JSON.stringify({type,currency:fields.currency||"USD",path:"test-results/production-document-pdfs/INVOICE-USD.pdf",sha256:sha(pdf),bytes:pdf.length}));
   }
   const attached=await post(request,"/api/document-lifecycle/attach-issued-pdf",issuer.token,issuerSession,{documentId:id,base64:pdf.toString("base64")});
   expect(attached.status,JSON.stringify(attached.body)).toBe(200);
   expect(attached.body.sha256).toBe(sha(pdf));
   const downloaded=await post(request,"/api/document-lifecycle/download",issuer.token,issuerSession,{documentId:id,fileId:attached.body.fileId});
   expect(downloaded.status,JSON.stringify(downloaded.body)).toBe(200);
   const downloadedBytes=Buffer.from(downloaded.body.base64,"base64");
   expect(sha(downloadedBytes)).toBe(attached.body.sha256);
   await PDFDocument.load(downloadedBytes);
   const verify=await request.get(GATEWAY_URL+"/api/document-lifecycle/verify?token="+encodeURIComponent(issued.body.verificationToken));
   const verified=await verify.json();
   expect(verify.status()).toBe(200);
   expect(verified.valid).toBe(true);
   console.log("DOCUMENT_TYPE_RESULT="+JSON.stringify({type,documentId:id,issueStatus:issued.status,attachStatus:attached.status,downloadStatus:downloaded.status,verifyStatus:verify.status(),sha256:attached.body.sha256,amountInWords:words,letterheadLogoPixels:renderedLetterhead.logoPixels}));
  }
  const invoiceTzsId=canaryId("INVOICE-TZS");
  const invoiceTzsFields=valuesFor("INVOICE",references);
  invoiceTzsFields.currency="TZS";
  invoiceTzsFields.invoiceNumber="INVOICE";
  const invoiceTzs=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
   documentType:"INVOICE",fields:invoiceTzsFields,canaryDocumentId:invoiceTzsId
  });
  expect(invoiceTzs.status,JSON.stringify(invoiceTzs.body)).toBe(201);
  expect(invoiceTzs.body.documentId).toBe(invoiceTzsId);
  expect(invoiceTzs.body.amountInWords).toMatch(/one thousand Tanzanian shillings/i);
  created.push(invoiceTzsId);
  const invoiceTzsPdf=await renderPdf(ed.page,letterheadPng,invoiceTzs.body.verificationUrl,invoiceTzsId,invoiceTzs.body.reference,invoiceTzs.body.amountInWords);
  expect(invoiceTzsPdf.subarray(0,5).toString()).toBe("%PDF-");
  writeFileSync("test-results/production-document-pdfs/INVOICE-TZS.pdf",invoiceTzsPdf);
  console.log("PRODUCTION_PDF_ARTIFACT="+JSON.stringify({type:"INVOICE",currency:"TZS",path:"test-results/production-document-pdfs/INVOICE-TZS.pdf",sha256:sha(invoiceTzsPdf),bytes:invoiceTzsPdf.length}));
  const invoiceTzsAttached=await post(request,"/api/document-lifecycle/attach-issued-pdf",ed.token,edSession,{documentId:invoiceTzsId,base64:invoiceTzsPdf.toString("base64")});
  expect(invoiceTzsAttached.status,JSON.stringify(invoiceTzsAttached.body)).toBe(200);
  expect(invoiceTzsAttached.body.sha256).toBe(sha(invoiceTzsPdf));
  const invoiceTzsDownload=await post(request,"/api/document-lifecycle/download",ed.token,edSession,{documentId:invoiceTzsId,fileId:invoiceTzsAttached.body.fileId});
  expect(invoiceTzsDownload.status,JSON.stringify(invoiceTzsDownload.body)).toBe(200);
  expect(sha(Buffer.from(invoiceTzsDownload.body.base64,"base64"))).toBe(invoiceTzsAttached.body.sha256);
  await PDFDocument.load(Buffer.from(invoiceTzsDownload.body.base64,"base64"));
  const invoiceTzsVerify=await request.get(GATEWAY_URL+"/api/document-lifecycle/verify?token="+encodeURIComponent(invoiceTzs.body.verificationToken));
  expect(invoiceTzsVerify.status()).toBe(200);
  expect((await invoiceTzsVerify.json()).valid).toBe(true);
  console.log("INVOICE_CURRENCY_RESULT="+JSON.stringify({documentId:invoiceTzsId,invoiceNumber:invoiceTzsFields.invoiceNumber,currency:"TZS",amountInWords:invoiceTzs.body.amountInWords,pdfAttachStatus:invoiceTzsAttached.status,pdfDownloadStatus:invoiceTzsDownload.status,qrVerifyStatus:invoiceTzsVerify.status()}));
  // Exercise the actual Documents Portal form and its native PDF/letterhead/QR renderer.
  const uiId=canaryId("PROCUREMENT_REQUEST");
  // Trial Gateway deliberately disables live issuance. Exercise the production
  // UI renderer with an isolated browser fixture; keep all UI writes mocked.
  // Production persistence, download, verification and stamping are asserted
  // independently against the live Gateway above and below.
  const trialGateway="https://irpa-google-drive-gateway-staging.irpa-governance.workers.dev";
  const uiCorsHeaders={
   "access-control-allow-origin":"https://irpa-digital-board-governance-frontend.irpa-governance.workers.dev",
   "access-control-allow-methods":"GET, POST, OPTIONS",
   "access-control-allow-headers":"Authorization, Content-Type, X-IRPA-Access-Session",
   "access-control-max-age":"600","vary":"Origin"
  };
  const fulfillUiJson=(route,status,payload)=>route.fulfill({
   status,headers:uiCorsHeaders,contentType:"application/json",body:JSON.stringify(payload)
  });
  const fulfillUiPreflight=async route=>{
   if(route.request().method()!=="OPTIONS")return false;
   await route.fulfill({status:204,headers:uiCorsHeaders,body:""});
   return true;
  };
  const uiFixture={issuePayload:null,pdfBase64:"",pdfSha256:"",documentId:uiId,registerPayload:{ok:true,documents:[],summary:{total:0}},registerRequests:0,registerResponses:[],downloadRequests:0};
  await ed.page.route(trialGateway+"/health",route=>fulfillUiJson(route,200,{ok:true,documentIssuanceModuleEnabled:true}));
  // Isolate the register read at first render: the live UI otherwise sends its production Firebase token to staging and receives TOKEN_INVALID.
  await ed.page.route(trialGateway+"/api/document-lifecycle/issued-register",async route=>{
   if(await fulfillUiPreflight(route))return;
   // Route handlers remain side-effect-light: no expect(), test.step(), or nested test reporting.
   uiFixture.registerRequests++;
   const payload=uiFixture.registerPayload;
   uiFixture.registerResponses.push({status:200,total:payload?.documents?.length??0,source:"isolated TRIAL UI read fixture"});
   await fulfillUiJson(route,200,payload);
  });
  await ed.page.route(trialGateway+"/api/document-lifecycle/issue",async route=>{
   if(await fulfillUiPreflight(route))return;
   const body=route.request().postDataJSON();
   uiFixture.issuePayload=body;
   const id=String(body.canaryDocumentId||uiId);
   uiFixture.documentId=id;
   return fulfillUiJson(route,201,{
    ok:true,documentId:id,reference:"IRPA-UI-FIXTURE-"+process.env.GITHUB_RUN_ID,
    issuedAt:"2026-12-15T00:00:00.000Z",
    verificationUrl:"https://irpa.or.tz/verify?token=UI-FIXTURE-"+process.env.GITHUB_RUN_ID,
    verificationToken:"UI-FIXTURE-"+process.env.GITHUB_RUN_ID
   });
  });
  const uiRoutePatterns=[trialGateway+"/health",trialGateway+"/api/document-lifecycle/issued-register",trialGateway+"/api/document-lifecycle/issue",trialGateway+"/api/document-lifecycle/attach-issued-pdf",trialGateway+"/api/document-lifecycle/download"];
  const removeUiRoutes=async()=>{await ed.page.unrouteAll({behavior:"wait"});};
  await ed.page.route(trialGateway+"/api/document-lifecycle/attach-issued-pdf",async route=>{
   if(await fulfillUiPreflight(route))return;
   const body=route.request().postDataJSON();
   uiFixture.pdfBase64=String(body.base64||"");
   uiFixture.pdfSha256=sha(Buffer.from(uiFixture.pdfBase64,"base64"));
   return fulfillUiJson(route,200,{
    ok:true,fileId:"ui-fixture-file-"+process.env.GITHUB_RUN_ID,
    sha256:uiFixture.pdfSha256,issuanceStatus:"ISSUED"
   });
  });
  await ed.page.route(trialGateway+"/api/document-lifecycle/download",async route=>{
   if(await fulfillUiPreflight(route))return;
   const body=route.request().postDataJSON();
   uiFixture.downloadRequests++;
   if(body.documentId!==uiId||body.fileId!=="ui-fixture-file-"+process.env.GITHUB_RUN_ID||!uiFixture.pdfBase64){
    return fulfillUiJson(route,409,{ok:false,error:"The isolated UI PDF fixture is not ready for download."});
   }
   return fulfillUiJson(route,200,{
    ok:true,documentId:uiId,fileId:body.fileId,
    fileName:"IRPA-UI-FIXTURE-"+process.env.GITHUB_RUN_ID+".pdf",
    contentType:"application/pdf",base64:uiFixture.pdfBase64,sha256:uiFixture.pdfSha256
   });
  });
  // Use the actual user-facing portal navigator. The source has no separate
  // "Issue document" menu entry: the issue form is rendered as Documents page content.
  try{
   await logPageDiagnostics(ed.page,"before-portal-navigation");
   const portalNavigation=ed.page.locator(".sidebar nav");
   await expect(portalNavigation).toBeVisible();
   await logPageDiagnostics(ed.page,"portal-navigator-visible");
   await portalNavigation.getByRole("button",{name:"Documents Portal",exact:true}).click();
   await expect(ed.page.locator(".topbar h2")).toContainText("Documents",{timeout:30000});
   await logPageDiagnostics(ed.page,"documents-portal-selected");
   await expect(ed.page.getByRole("dialog",{name:"Select Your Access Authority"})).toHaveCount(0);
   const dataGate=ed.page.getByRole("dialog",{name:"Confirm this portal’s data environment"});
   await expect(dataGate).toBeVisible({timeout:30000});
   await logPageDiagnostics(ed.page,"documents-data-gate-open");
   await dataGate.locator('input[name="irpa-data-type"][value="documents"]').check();
   await dataGate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
   const registerResponsePromise=ed.page.waitForResponse(response=>response.url()===trialGateway+"/api/document-lifecycle/issued-register"&&response.request().method()==="POST",{timeout:30000});
   await dataGate.getByRole("button",{name:"Confirm environment and continue"}).click();
   await expect(dataGate).toHaveCount(0,{timeout:30000});
   const registerResponse=await registerResponsePromise;
   const registerFixtureBody=await registerResponse.json();
   expect(registerResponse.status(),JSON.stringify(registerFixtureBody)).toBe(200);
   expect(registerFixtureBody).toMatchObject({ok:true,documents:[],summary:{total:0}});
   expect(uiFixture.registerRequests,"TRIAL issued-register route handler must count the request").toBeGreaterThan(0);
   await logPageDiagnostics(ed.page,"documents-data-gate-closed");
   console.log("DOCUMENT_TRIAL_REGISTER_FIXTURE=PASS requests="+uiFixture.registerRequests);
   // Issue an IRPA Document is a page section, not a menu item in App.jsx.
   await logPageDiagnostics(ed.page,"immediately-before-issue-panel-assertion");
  }catch(error){
   await logPageDiagnostics(ed.page,"navigation-failure-handler");
   await dumpFailureEvidence(ed.page,edFailureEvidence,"documents-portal-navigation");
   await removeUiRoutes();
   throw error;
  }
  const issuePanel=ed.page.locator("section.panel").filter({hasText:"Issue an IRPA Document"});
  await expect(issuePanel.getByRole("heading",{name:"Issue an IRPA Document"})).toBeVisible();
  await issuePanel.locator("form > .form-field select").selectOption("PROCUREMENT_REQUEST");
  const uiFields=issuePanel.locator(".form-grid .form-field");
  await uiFields.nth(0).locator("input").fill("2026-12-15");
  await uiFields.nth(1).locator("input").fill("IRPA E2E Custodian");
  await uiFields.nth(2).locator("input").fill("Procurement");
  await uiFields.nth(3).locator("input").fill("Operations");
  await uiFields.nth(4).locator("input").fill("IRPA production UI canary document");
  const descriptionControl=uiFields.nth(5).locator("input,textarea");
  await expect(descriptionControl,"Procurement Request description field must render exactly one control").toHaveCount(1,{timeout:10000});
  await expect(descriptionControl,"Procurement Request description field must be editable before interaction").toBeEditable({timeout:10000});
  const descriptionTag=await descriptionControl.evaluate(element=>element.tagName.toLowerCase());
  console.log("DOCUMENT_FORM_DESCRIPTION_CONTROL="+JSON.stringify({tag:descriptionTag,editable:true,timeoutMs:15000}));
  await descriptionControl.fill("Automated production UI renderer and PDF archive contract.",{timeout:15000});
  await expect(descriptionControl,"Procurement Request description must retain the entered value").toHaveValue("Automated production UI renderer and PDF archive contract.",{timeout:10000});
  console.log("DOCUMENT_FORM_DESCRIPTION_FILL=PASS tag="+descriptionTag);
  await uiFields.nth(6).locator("input").fill("1000");
  await uiFields.nth(7).locator("select").selectOption("TZS");
  await uiFields.nth(8).locator("input").fill("Competitive quotations");
  await uiFields.nth(9).locator("input").fill("2026-12-30");
  await ed.page.evaluate(id=>{
   const url=new URL(window.location.href);url.searchParams.set("canaryDocumentId",id);
   window.history.replaceState({},document.title,url.pathname+url.search+url.hash);
  },uiId);
  await issuePanel.getByRole("button",{name:"Issue document and generate PDF"}).click();
  await expect(issuePanel.locator(".success-message")).toContainText("Document issued, PDF archived",{timeout:90000});
  console.log("DOCUMENT_FORM_RESULT="+JSON.stringify({documentId:uiId,saveAndIssue:"PASS",successMessage:"Document issued, PDF archived"}));
  expect(uiFixture.issuePayload.documentType).toBe("PROCUREMENT_REQUEST");
  expect(uiFixture.documentId).toBe(uiId);
  expect(uiFixture.pdfBase64).toBeTruthy();
  expect(uiFixture.downloadRequests).toBe(1);
  console.log("DOCUMENT_FORM_DOWNLOAD_FIXTURE=PASS requests="+uiFixture.downloadRequests+" sha256="+uiFixture.pdfSha256);
  const uiPdf=Buffer.from(uiFixture.pdfBase64,"base64");
  expect(sha(uiPdf)).toBe(uiFixture.pdfSha256);
  await PDFDocument.load(uiPdf);
  expect(amountInWords(1000,"TZS")).toMatch(/one thousand/i);
  console.log("DOCUMENT_FORM_PDF_FIXTURE_RESULT="+JSON.stringify({
   documentType:uiFixture.issuePayload.documentType,
   browserMutation:"isolated mock only",pdfGenerated:true,
   sha256:uiFixture.pdfSha256,validPdf:true
  }));
  await removeUiRoutes();


  // Main production issued-register assertions follow.
  const register=await post(request,"/api/document-lifecycle/issued-register",ed.token,edSession,{});
  expect(register.status,JSON.stringify(register.body)).toBe(200);
  for(const type of types)expect(register.body.documents.some(row=>row.documentId===canaryId(type))).toBe(true);
  expect(register.body.documents.filter(row=>types.some(type=>row.documentId===canaryId(type)))).toHaveLength(types.length);
  console.log("ISSUED_REGISTER_RESULT="+JSON.stringify({status:register.status,count:register.body.documents.length,all12DocumentTypesPresent:true}));

  const boardRegister=await post(request,"/api/document-lifecycle/issued-register",board.token,boardSession,{});
  expect(boardRegister.status,JSON.stringify(boardRegister.body)).toBe(200);
  for(const type of types)expect(boardRegister.body.documents.some(row=>row.documentId===canaryId(type))).toBe(true);
  const canaryRegisterRows=register.body.documents.filter(row=>types.some(type=>row.documentId===canaryId(type)));
  const boardCanaryRegisterRows=boardRegister.body.documents.filter(row=>types.some(type=>row.documentId===canaryId(type)));
  const registerUiPayload={...register.body,documents:canaryRegisterRows,summary:{total:canaryRegisterRows.length,byStatus:Object.fromEntries([...new Set(canaryRegisterRows.map(row=>row.status))].map(status=>[status,canaryRegisterRows.filter(row=>row.status===status).length]))}};
  const boardRegisterUiPayload={...boardRegister.body,documents:boardCanaryRegisterRows,summary:{total:boardCanaryRegisterRows.length,byStatus:Object.fromEntries([...new Set(boardCanaryRegisterRows.map(row=>row.status))].map(status=>[status,boardCanaryRegisterRows.filter(row=>row.status===status).length]))}};

  // The production API register above is the source of truth. The UI contract
  // fixture below remains isolated from both live production and staging writes.
  const installRegisterUiFixture=async(user,payload)=>{
   // The UI is explicitly in TRIAL, so its browser request targets staging.
   // The independent ED/Board Secretary API assertions above already queried
   // the production Gateway; this narrow read-only fixture feeds those exact
   // production rows to the TRIAL UI without allowing any UI writes to staging.
   user.registerUiEvidence={requests:0,responses:[],healthRequests:0};
   // Every role that enters the Documents UI needs the same isolated TRIAL
   // module-status response. Without this, Board Secretary's API read passes
   // while the lazy UI workspace stays disabled and never renders its panel.
   await user.page.unroute(trialGateway+"/health");
   await user.page.route(trialGateway+"/health",async route=>{
    if(await fulfillUiPreflight(route))return;
    user.registerUiEvidence.healthRequests++;
    await fulfillUiJson(route,200,{ok:true,documentIssuanceModuleEnabled:true});
   });
   await user.page.unroute(trialGateway+"/api/document-lifecycle/issued-register");
   await user.page.route(trialGateway+"/api/document-lifecycle/issued-register",async route=>{
    if(await fulfillUiPreflight(route))return;
    user.registerUiEvidence.requests++;
    const responseBody=payload;
    user.registerUiEvidence.responses.push({status:200,total:responseBody?.documents?.length??0});
    await fulfillUiJson(route,200,responseBody);
   });
  };
  const enterDocumentsPortal=async(user,payload)=>{
   await installRegisterUiFixture(user,payload);
   await user.page.evaluate(()=>window.dispatchEvent(new CustomEvent("irpa:navigate",{detail:"Documents"})));
   await expect(user.page.locator(".topbar h2")).toHaveText("Documents Portal",{timeout:45000});
   const gate=user.page.locator('[data-irpa-field-gate="true"]');
   if(await gate.count()){
    await expect(gate).toBeVisible({timeout:30000});
    await gate.locator('input[name="irpa-data-type"][value="documents"]').check();
    await gate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
    const confirm=gate.getByRole("button",{name:"Confirm environment and continue"});
    await expect(confirm).toBeEnabled({timeout:30000});
    await confirm.click();
    await expect(gate).toHaveCount(0,{timeout:30000});
   }
   // The module health flag may already be cached from the first Documents visit.\n   // Do not require a second /health request on a same-page portal revisit;\n   // assert the actual register UI below, which is the user-visible contract.
   const authorityContext=await user.page.evaluate(()=>({
    activeAuthority:window.sessionStorage.getItem("irpaActiveAccessAuthority"),
    accessSessionPresent:Boolean(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")),
    environment:window.sessionStorage.getItem("irpaDataEnvironment")
   }));
   console.log("DOCUMENT_REGISTER_UI_ROLE_CONTEXT="+JSON.stringify({expectedRole:user.authorityRole||null,...authorityContext,healthRequests:user.registerUiEvidence.healthRequests}));
   expect(authorityContext.activeAuthority).toBe(user.authorityRole);
   expect(authorityContext.accessSessionPresent).toBe(true);
   const registerPanel=user.page.locator("section.panel").filter({has:user.page.getByRole("heading",{name:"IRPA Issued Document Register"})});
   try{
    await expect(registerPanel.getByRole("heading",{name:"IRPA Issued Document Register"})).toBeVisible({timeout:60000});
   }catch(error){
    await logPageDiagnostics(user.page,"register-panel-missing-"+user.authorityRole);
    if(user.failureEvidence)await dumpFailureEvidence(user.page,user.failureEvidence,"register-panel-missing-"+user.authorityRole);
    throw error;
   }
   // The panel may have mounted with the original empty TRIAL response before
   // the production rows existed. Force a fresh read after the fixture swap.
   const refresh=user.page.waitForResponse(response=>response.url()===trialGateway+"/api/document-lifecycle/issued-register"&&response.request().method()==="POST",{timeout:30000});
   await registerPanel.getByRole("button",{name:"Refresh register"}).click();
   const refreshed=await refresh;
   const refreshedBody=await refreshed.json().catch(()=>({}));
   expect(refreshed.status(),JSON.stringify(refreshedBody)).toBe(200);
   expect(refreshedBody.documents?.length??0).toBe(payload.documents.length);
   expect(user.registerUiEvidence.requests).toBeGreaterThan(0);
   return registerPanel;
  };
  const edRegister=await enterDocumentsPortal(ed,registerUiPayload);
  const edIssuePanel=ed.page.locator("section.panel").filter({has:ed.page.getByRole("heading",{name:"Issue an IRPA Document"})});
  await expect(edIssuePanel.getByRole("heading",{name:"Issue an IRPA Document"})).toBeVisible();
  await expect(edIssuePanel.locator("select").first().locator('option[value="DOCUMENT_REGISTER"]')).toHaveCount(0);
  const edRegisterTable=edRegister.locator("table");
  mkdirSync("test-results/document-register",{recursive:true});
  await edRegister.screenshot({path:"test-results/document-register/executive-director-register.png"});
  for(const type of types){
   try{await expect(edRegisterTable).toContainText(references[type]);}
   catch(error){await dumpRegisterDiagnostics(ed.page,edFailureEvidence,"ED register missing "+type,edRegister);throw error;}
   const row=edRegisterTable.locator("tbody tr").filter({hasText:references[type]});
   await expect(row).toHaveCount(1);
   const screenshotPath="test-results/document-register/"+type+".png";
   await row.screenshot({path:screenshotPath});
   console.log("DOCUMENT_REGISTER_ROW_SCREENSHOT="+type+":"+screenshotPath);
  }
  const typeFilter=edRegister.getByLabel("Filter by document type");
  // Cash Receipt issuance is deliberately rejected in this canary: only its
  // supporting evidence is uploaded. The register fixture therefore contains
  // the 12 issued document types, not a synthetic Cash Receipt row.
  expect(references.CASH_RECEIPT).toBeUndefined();
  await expect(typeFilter.locator('option[value="CASH_RECEIPT"]')).toHaveCount(0);
  await typeFilter.selectOption("PROCUREMENT_REQUEST");
  await expect(edRegisterTable).toContainText(references.PROCUREMENT_REQUEST);
  await typeFilter.selectOption("ALL");
  const statusFilter=edRegister.getByLabel("Filter by status");
  await statusFilter.selectOption("ISSUED");
  for(const type of types)await expect(edRegisterTable).toContainText(references[type]);
  await statusFilter.selectOption("ALL");
  const search=edRegister.getByLabel("Search register");
  await search.fill(references.PROCUREMENT_REQUEST);
  await expect(edRegisterTable.locator("tbody tr")).toHaveCount(1);
  await expect(edRegisterTable).toContainText(references.PROCUREMENT_REQUEST);
  await search.fill("");
  for(const type of types)await expect(edRegisterTable).toContainText(references[type]);
  console.log("ED_REGISTER_UI_RESULT="+JSON.stringify({visible:true,rows:types.length,all12TypesPresent:true,registerSeparateFromIssueForm:true,documentRegisterNotIssuable:true,typeFilter:"PASS",statusFilter:"PASS",search:"PASS"}));

  // Exercise the real deep link on a fresh document load, not replaceState +
  // a synthetic portal event. The query parameter must remain before the hash.
  const directRegisterUrl=new URL(ed.page.url());
  directRegisterUrl.hash="#/documents/document-register";
  console.log("DOCUMENT_REGISTER_DEEP_LINK_REQUEST="+directRegisterUrl.toString());
  await ed.page.goto(directRegisterUrl.toString(),{waitUntil:"domcontentloaded"});
  await expect(ed.page.locator(".sidebar nav")).toBeVisible({timeout:60000});
  await expect(ed.page.getByRole("dialog",{name:"Select Your Access Authority"})).toHaveCount(0,{timeout:30000});
  await expect(ed.page.locator(".topbar h2")).toHaveText("Documents Portal",{timeout:60000});
  const directRegisterGate=ed.page.locator('[data-irpa-field-gate="true"]');
  if(await directRegisterGate.count()){
   await expect(directRegisterGate).toBeVisible({timeout:30000});
   await directRegisterGate.locator('input[name="irpa-data-type"][value="documents"]').check();
   await directRegisterGate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
   const confirm=directRegisterGate.getByRole("button",{name:"Confirm environment and continue"});
   await expect(confirm).toBeEnabled({timeout:30000});
   await confirm.click();
   await expect(directRegisterGate).toHaveCount(0,{timeout:30000});
  }
  await logPageDiagnostics(ed.page,"direct-document-register-deep-link-loaded");
  await expect(ed.page.getByRole("heading",{name:"IRPA Issued Document Register"})).toBeVisible({timeout:60000});
  await expect(ed.page.getByRole("heading",{name:"Issue an IRPA Document"})).toHaveCount(0);
  console.log("DOCUMENT_REGISTER_ROUTE_RESULT="+JSON.stringify({directLink:"#/documents/document-register",registerVisible:true,issuePanelAbsent:true}));

  const boardRegisterPanel=await enterDocumentsPortal(board,boardRegisterUiPayload);
  const boardRegisterTable=boardRegisterPanel.locator("table");
  await boardRegisterPanel.screenshot({path:"test-results/document-register/board-secretary-read-only-register.png"});
  for(const type of types)await expect(boardRegisterTable).toContainText(references[type]);
  console.log("DOCUMENT_TYPE_RESULT="+JSON.stringify({type:"DOCUMENT_REGISTER",kind:"read-only issued-document register",executiveDirector:"PASS",boardSecretary:"PASS",screenshotArtifacts:["test-results/document-register/executive-director-register.png","test-results/document-register/board-secretary-read-only-register.png"]}));
  await expect(boardRegisterPanel.getByRole("button",{name:"Approve"})).toHaveCount(0);
  await expect(boardRegisterPanel.getByRole("button",{name:"Void"})).toHaveCount(0);
  console.log("BOARD_SECRETARY_REGISTER_UI_RESULT="+JSON.stringify({visible:true,rows:types.length,readOnly:true}));

  await financeOfficer.page.route(trialGateway+"/health",route=>fulfillUiJson(route,200,{ok:true,documentIssuanceModuleEnabled:true}));
  await financeOfficer.page.evaluate(()=>window.dispatchEvent(new CustomEvent("irpa:navigate",{detail:"Documents"})));
  await expect(financeOfficer.page.locator(".topbar h2")).toHaveText("Documents Portal",{timeout:45000});
  const financeGate=financeOfficer.page.locator('[data-irpa-field-gate="true"]');
  if(await financeGate.count()){
   await expect(financeGate).toBeVisible({timeout:30000});
   await financeGate.locator('input[name="irpa-data-type"][value="documents"]').check();
   await financeGate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
   const healthRefresh=financeOfficer.page.waitForResponse(response=>response.url()===trialGateway+"/health"&&response.request().method()==="GET");
   const confirm=financeGate.getByRole("button",{name:"Confirm environment and continue"});
   await expect(confirm).toBeEnabled({timeout:30000});
   await confirm.click();
   await expect(financeGate).toHaveCount(0,{timeout:30000});
   await healthRefresh;
  }
  await expect(financeOfficer.page.getByRole("heading",{name:"IRPA Issued Document Register"})).toHaveCount(0,{timeout:30000});
  console.log("NON_ED_REGISTER_VISIBILITY_RESULT="+JSON.stringify({role:"Finance Officer",registerVisible:false}));

  const boardVoid=await post(request,"/api/document-lifecycle/void-issued",board.token,boardSession,{documentId:canaryId("CASH_RECEIPT"),reason:"Board Secretary must remain read-only."});
  expect(boardVoid.status).toBe(403);
  console.log("BOARD_SECRETARY_READ_ONLY_RESULT="+JSON.stringify({registerStatus:boardRegister.status,canRead:true,voidStatus:boardVoid.status,voidDenied:boardVoid.status===403}));

  const cashId=canaryId("CASH_RECEIPT");
  const stampTargets=[invoiceTzsId]; // Stamp a document that this run actually issued; the Cash Receipt canary was intentionally rejected because its evidence is TRIAL-only.
  for(const documentId of stampTargets){
   const original=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId});
   expect(original.status,JSON.stringify(original.body)).toBe(200);
   expect(original.body.document.fileId).toBeTruthy();
   const stamped=await post(request,"/api/documents/"+documentId+"/stamp",ed.token,edSession,{});
   expect(stamped.status,JSON.stringify(stamped.body)).toBe(200);
   expect(stamped.body.storageProvider).toBe("drive");
   expect(stamped.body.auditId).toBeTruthy();
   expect(stamped.body.originalSha256).toBe(original.body.document.sha256);
   if(documentId===invoiceTzsId){
    const refused=await post(request,"/api/documents/"+documentId+"/stamp",board.token,boardSession,{});
    expect(refused.status).toBe(403);
    const refusedRemove=await post(request,"/api/documents/"+documentId+"/remove-stamp",board.token,boardSession,{});
    expect(refusedRemove.status).toBe(403);
   }
   const stampedRecord=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId});
   expect(stampedRecord.status).toBe(200);
   expect(stampedRecord.body.document.fileId).not.toBe(original.body.document.fileId);
   const stampedDownload=await post(request,"/api/document-lifecycle/download",ed.token,edSession,{documentId,fileId:stampedRecord.body.document.fileId});
   expect(stampedDownload.status,JSON.stringify(stampedDownload.body)).toBe(200);
   const stampedBytes=Buffer.from(stampedDownload.body.base64,"base64");
   expect(sha(stampedBytes)).toBe(stamped.body.sha256);
   await PDFDocument.load(stampedBytes);
   const removed=await post(request,"/api/documents/"+documentId+"/remove-stamp",ed.token,edSession,{});
   expect(removed.status,JSON.stringify(removed.body)).toBe(200);
   expect(removed.body.verified).toBe(true);
   expect(removed.body.restoredSha256).toBe(stamped.body.originalSha256);
   const restored=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId});
   expect(restored.status).toBe(200);
   expect(restored.body.document.fileId).toBe(original.body.document.fileId);
   expect(restored.body.document.stampOriginalSha256??null).toBeNull();
   const restoredDownload=await post(request,"/api/document-lifecycle/download",ed.token,edSession,{documentId,fileId:restored.body.document.fileId});
   expect(restoredDownload.status,JSON.stringify(restoredDownload.body)).toBe(200);
   console.log("STAMP_LIFECYCLE_RESULT="+JSON.stringify({documentId,stampStatus:stamped.status,removeStatus:removed.status,originalSha256:original.body.document.sha256,restoredSha256:removed.body.restoredSha256,restoredHashMatches:removed.body.restoredSha256===original.body.document.sha256}));
   expect(sha(Buffer.from(restoredDownload.body.base64,"base64"))).toBe(original.body.document.sha256);
  }
  const voidResult=await post(request,"/api/document-lifecycle/void-issued",ed.token,edSession,{documentId:invoiceTzsId,reason:"Automated production canary cleanup validation."});
  expect(voidResult.status,JSON.stringify(voidResult.body)).toBe(200);
  expect(voidResult.body.issuanceStatus).toBe("VOID");
  const voidedRecord=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:invoiceTzsId});
  expect(voidedRecord.body.document.voidReason).toContain("Automated production canary cleanup validation.");

  const parallel=await Promise.all(Array.from({length:4},(_,index)=>{
   const type="INVOICE",id=canaryId("PARALLEL-"+index),fields=valuesFor(type,references);
   fields.invoiceNumber="INVOICE-PARALLEL-"+index;
   return post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
    documentType:type,fields,canaryDocumentId:id
   }).then(result=>{if(result.status===201)created.push(id);return{id,result};});
  }));
  for(const item of parallel)expect(item.result.status,JSON.stringify(item.result.body)).toBe(201);
  const parallelReferences=parallel.map(item=>item.result.body.reference);
  expect(new Set(parallelReferences).size).toBe(parallelReferences.length);
  expect(new Set(parallel.map(item=>item.result.body.documentId)).size).toBe(parallel.length);
  console.log("PARALLEL_UID_RESULT="+JSON.stringify({requested:parallel.length,uniqueReferences:new Set(parallelReferences).size,uniqueDocumentIds:new Set(parallel.map(item=>item.result.body.documentId)).size}));

  const afterRemove=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:invoiceTzsId});
  expect(afterRemove.status).toBe(200);
  expect(afterRemove.body.document.stampOriginalSha256??null).toBeNull();
 }catch(error){
  await dumpFailureEvidence(ed.page,edFailureEvidence,"production E2E assertion failure");
  throw error;
 }finally{
  // Do not leave route handlers attached to the page while Playwright closes
  // the test step/context. Ignore already-completed or concurrently removed routes.
  await Promise.all([ed.page,board.page,financeOfficer.page].map(async page=>{
   // Drain in-flight callbacks before the test step/context is allowed to end.
   await page.unrouteAll({behavior:"wait"});
   // Then remove any residual handler state without propagating late route errors.
   await page.unrouteAll({behavior:"ignoreErrors"});
  }));
  const cleanupFailures=[],voidedIds=[],removedEvidenceIds=[];
  for(const id of [...new Set(created)].reverse()){
   const current=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:id});
   if(current.status===404)continue;
   if(current.status!==200||current.body.document?.fixture!==true||!/^DOC-[A-Za-z0-9_-]*CANARY-[A-Za-z0-9_-]+$/.test(id)){
    cleanupFailures.push(id+": refusing cleanup because the record is not a verified canary fixture");continue;
   }
   const document=current.body.document;
   if(IRPA_DOCUMENT_TYPES[document.documentType]){
    if(String(document.issuanceStatus||document.status).toUpperCase()!=="VOID"){
     const voided=await post(request,"/api/document-lifecycle/void-issued",ed.token,edSession,{
      documentId:id,reason:"Automated production document E2E canary cleanup; run "+RUN+"."
     });
     if(voided.status!==200||voided.body.issuanceStatus!=="VOID"){
      cleanupFailures.push(id+": void HTTP "+voided.status+" "+(voided.body.error||"void failed"));continue;
     }
     voidedIds.push(id);
    }
   }else{
    const cleanup=await post(request,"/api/documents/"+id+"/cleanup-fixture",ed.token,edSession,{});
    if(cleanup.status!==200||cleanup.body.cleaned!==true)cleanupFailures.push(id+": evidence fixture cleanup HTTP "+cleanup.status+" "+(cleanup.body.error||"cleanup failed"));
    else removedEvidenceIds.push(id);
   }
  }
  console.log("DOCUMENT_CANARY_CLEANUP="+(cleanupFailures.length?"FAIL":"PASS")+" voided="+voidedIds.length+" evidenceFixturesRemoved="+removedEvidenceIds.length+" failures="+JSON.stringify(cleanupFailures));
  await ed.context.close();await board.context.close();await financeOfficer.context.close();await procurementManager.context.close();
  expect(cleanupFailures,"only DOC-*-CANARY-* production fixtures may be cleaned up").toEqual([]);
 }
});
