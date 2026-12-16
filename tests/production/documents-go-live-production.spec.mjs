import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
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
 "INVOICE","PAYMENT_VOUCHER","DONOR_INVOICE_FUND_REQUEST","CASH_RECEIPT","EXPENSE_CLAIM_TRAVEL_AUTHORISATION",
 "PETTY_CASH_IMPREST_VOUCHER","DONOR_FINANCIAL_REPORT"
]);
const documentCheckAccounting=Object.freeze({registered:13,apiIssued:12,uiRegisterType:"DOCUMENT_REGISTER",totalChecks:13});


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
 const context=await browser.newContext({viewport:{width:1440,height:960}});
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
async function put(request,path,token,sessionId,body){
 const response=await request.put(GATEWAY_URL+path,{timeout:90_000,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(sessionId?{"x-irpa-access-session":sessionId}:{})},data:body});
 return {status:response.status(),body:await response.json().catch(()=>({}))};
}
function valuesFor(type,refs){
 const spec=IRPA_DOCUMENT_TYPES[type],values={};
 for(const field of spec.fields){
  if(["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate","travelDates"].includes(field))values[field]="2026-12-15";
  else if(["amount","estimatedAmount","taxAmount","openingBalance","fundsReceived","expenditure","closingBalance"].includes(field))values[field]=1000;
  else if(field==="currency")values[field]="TZS";
  else if(field==="items")values[field]="IRPA canary item";
  else if(field==="documentType")values[field]="CASH_RECEIPT";
  else if(field==="procurementRequestReference")values[field]=refs.PROCUREMENT_REQUEST;
  else if(field==="requestForQuotationReference")values[field]=refs.REQUEST_FOR_QUOTATION;
  else if(field==="purchaseOrderReference")values[field]=refs.PURCHASE_ORDER;
  else if(field==="deliveryNoteReference")values[field]=refs.DELIVERY_NOTE;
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

test("production E2E: 12 issued document types plus Document Register, role access, QR, UID, void and ED stamp lifecycle",async({browser,request})=>{
 expect(Object.keys(IRPA_DOCUMENT_TYPES)).toHaveLength(13);
 const ed=await signIn(browser,request,process.env.IRPA_E2E_ED_EMAIL,process.env.IRPA_E2E_ED_PASSWORD,"executive-director","Executive Director");
 const edFailureEvidence=attachFailureDiagnostics(ed.page);
 const board=await signIn(browser,request,process.env.IRPA_E2E_BOARD_SECRETARY_EMAIL,process.env.IRPA_E2E_BOARD_SECRETARY_PASSWORD,"board-secretary","Board Secretary");
 const financeOfficer=await signIn(browser,request,process.env.IRPA_E2E_FINANCE_OFFICER_EMAIL,process.env.IRPA_E2E_FINANCE_OFFICER_PASSWORD,"finance-officer","Finance Officer");
 const governanceRequester=await signIn(browser,request,process.env.IRPA_E2E_GOVERNANCE_REQUESTER_EMAIL,process.env.IRPA_E2E_GOVERNANCE_REQUESTER_PASSWORD,"governance-requester","Programme Officer");
 const secondDirector=await signIn(browser,request,process.env.IRPA_E2E_SECOND_DIRECTOR_EMAIL,process.env.IRPA_E2E_SECOND_DIRECTOR_PASSWORD,"second-director","Director Internal Oversight");
 board.failureEvidence=attachFailureDiagnostics(board.page);
 financeOfficer.failureEvidence=attachFailureDiagnostics(financeOfficer.page);
 governanceRequester.failureEvidence=attachFailureDiagnostics(governanceRequester.page);
 secondDirector.failureEvidence=attachFailureDiagnostics(secondDirector.page);
 const edSession=await authoritySession(request,ed.token,"Executive Director");
 const boardSession=await authoritySession(request,board.token,"Board Secretary");
 const requesterSession=await authoritySession(request,governanceRequester.token,"Programme Officer");
 const secondDirectorSession=await authoritySession(request,secondDirector.token,"Director Internal Oversight");
 await captureRoleMenu(ed,"executive-director","Executive Director",edSession);
 await captureRoleMenu(board,"board-secretary","Board Secretary",boardSession);
 const created=[];
 try{
  const healthResponse=await request.get(GATEWAY_URL+"/health");
  const health=await healthResponse.json();
  const governanceEnforced=health.documentGovernanceEnforced===true;
  const testRunId=RUN,requesterProfileUid="zz-document-e2e-"+RUN+"-governance-requester",secondDirectorProfileUid="zz-document-e2e-"+RUN+"-second-director",thirdDirectorProfileUid="zz-document-e2e-"+RUN+"-third-director",edProfileUid="zz-document-e2e-"+RUN+"-ed";
  for(const uid of [requesterProfileUid,edProfileUid]){
   const rights=await put(request,"/api/document-governance/rights",ed.token,edSession,{uid,testRunId,rights:{PAYMENT_VOUCHER:true,PURCHASE_ORDER:true,EXPENSE_CLAIM_TRAVEL_AUTHORISATION:true,PETTY_CASH_IMPREST_VOUCHER:true,PROCUREMENT_REQUEST:true,DONOR_FINANCIAL_REPORT:true,DONOR_INVOICE_FUND_REQUEST:true,REQUEST_FOR_QUOTATION:true,CASH_RECEIPT:true,INVOICE:true}});
   expect(rights.status,JSON.stringify(rights.body)).toBe(200);
  }
  for(const [type,tag] of [["PAYMENT_VOUCHER","UNAPPROVED-T1"],["INVOICE","UNAPPROVED-T2"]]){
   const unapprovedId=canaryId("GOVERNANCE-"+tag);
   const unapproved=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{documentType:type,fields:valuesFor(type,{}),canaryDocumentId:unapprovedId});
   if(governanceEnforced){expect(unapproved.status,JSON.stringify(unapproved.body)).toBe(409);expect(unapproved.body.code).toBe("DOCUMENT_REQUEST_APPROVAL_REQUIRED");}
   else{expect(unapproved.status,JSON.stringify(unapproved.body)).toBe(201);created.push(unapprovedId);}
  }
  const requestResult=await post(request,"/api/document-governance/requests",governanceRequester.token,requesterSession,{documentType:"PAYMENT_VOUCHER",testRunId});
  expect(requestResult.status,JSON.stringify(requestResult.body)).toBe(201);
  const requestId=requestResult.body.request.id;
  expect((await post(request,"/api/document-governance/requests/"+requestId+"/assign",governanceRequester.token,requesterSession,{assigneeUid:edProfileUid})).status).toBe(200);
  const selfApproval=await post(request,"/api/document-governance/requests/"+requestId+"/approve",governanceRequester.token,requesterSession,{});
  expect(selfApproval.status).toBe(403);
  const approved=await post(request,"/api/document-governance/requests/"+requestId+"/approve",ed.token,edSession,{});
  expect(approved.status).toBe(200);
  const governanceDocId=canaryId("GOVERNANCE-PV");
  const governanceIssue=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{documentType:"PAYMENT_VOUCHER",fields:valuesFor("PAYMENT_VOUCHER",{}),canaryDocumentId:governanceDocId,governanceRequestId:requestId});
  expect(governanceIssue.status,JSON.stringify(governanceIssue.body)).toBe(201);created.push(governanceDocId);
  const issuedTimelineResponse=await request.get(GATEWAY_URL+"/api/document-governance/requests/"+requestId+"/timeline",{headers:{Authorization:"Bearer "+governanceRequester.token,"x-irpa-access-session":requesterSession}});
  expect((await issuedTimelineResponse.json()).request.status).toBe("ISSUED");
  const rejectedRequest=await post(request,"/api/document-governance/requests",governanceRequester.token,requesterSession,{documentType:"INVOICE",testRunId});
  const rejectedId=rejectedRequest.body.request.id;
  expect((await post(request,"/api/document-governance/requests/"+rejectedId+"/assign",governanceRequester.token,requesterSession,{assigneeUid:edProfileUid})).status).toBe(200);
  const rejected=await post(request,"/api/document-governance/requests/"+rejectedId+"/reject",ed.token,edSession,{reason:"Canary rejection reason"});
  expect(rejected.status).toBe(200);expect(rejected.body.request.decisionReason).toBe("Canary rejection reason");
  const boardDenied=await post(request,"/api/document-governance/requests",board.token,boardSession,{documentType:"PAYMENT_VOUCHER",testRunId});
  expect(boardDenied.status).toBe(403);
  const boardReportsResponse=await request.get(GATEWAY_URL+"/api/document-governance/board-reports",{headers:{Authorization:"Bearer "+board.token,"x-irpa-access-session":boardSession}});
  const boardReports=await boardReportsResponse.json();expect(boardReportsResponse.status()).toBe(200);expect(Array.isArray(boardReports.reports)).toBe(true);
  const waiting=await post(request,"/api/document-governance/requests",governanceRequester.token,requesterSession,{documentType:"CASH_RECEIPT",testRunId});
  const waitingId=waiting.body.request.id;
  expect((await post(request,"/api/document-governance/requests/"+waitingId+"/assign",governanceRequester.token,requesterSession,{assigneeUid:secondDirectorProfileUid})).status).toBe(200);
  const taskInboxResponse=await request.get(GATEWAY_URL+"/api/document-governance/my-tasks",{headers:{Authorization:"Bearer "+secondDirector.token,"x-irpa-access-session":secondDirectorSession}});
  const taskInbox=await taskInboxResponse.json();expect(taskInbox.tasks.some(item=>item.id===waitingId)).toBe(true);
  const earlyWithdraw=await post(request,"/api/document-governance/requests/"+waitingId+"/withdraw",governanceRequester.token,requesterSession,{nextAssigneeUid:edProfileUid});
  expect(earlyWithdraw.status).toBe(409);
  expect((await post(request,"/api/document-governance/requests/"+waitingId+"/remind",governanceRequester.token,requesterSession,{})).status).toBe(200);
  expect((await post(request,"/api/document-governance/requests/"+waitingId+"/appeal",governanceRequester.token,requesterSession,{authorityUid:edProfileUid,reason:"Emergency deadline test"})).status).toBe(200);
  const waitingTimelineResponse=await request.get(GATEWAY_URL+"/api/document-governance/requests/"+waitingId+"/timeline",{headers:{Authorization:"Bearer "+governanceRequester.token,"x-irpa-access-session":requesterSession}});
  const waitingTimeline=await waitingTimelineResponse.json();
  expect(waitingTimeline.request.audit.map(item=>item.action)).toEqual(expect.arrayContaining(["REMINDER_SENT","EMERGENCY_APPEAL"]));
  const edRequest=await post(request,"/api/document-governance/requests",ed.token,edSession,{documentType:"PURCHASE_ORDER",testRunId,candidateUids:[thirdDirectorProfileUid,secondDirectorProfileUid]});
  expect(edRequest.status,JSON.stringify(edRequest.body)).toBe(201);
  expect(edRequest.body.autoAssigned).toBe(true);expect(edRequest.body.request.assigneeUid).toBe(secondDirectorProfileUid);
  const directTier3Id=canaryId("GOVERNANCE-GRN");
  const directTier3=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{documentType:"GOODS_SERVICES_RECEIVED_NOTE",fields:valuesFor("GOODS_SERVICES_RECEIVED_NOTE",{}),canaryDocumentId:directTier3Id});
  expect(directTier3.status,JSON.stringify(directTier3.body)).toBe(201);created.push(directTier3Id);
  console.log("DOCUMENT_GOVERNANCE_SCENARIOS_RESULT="+JSON.stringify({requestToApprovalAndIssue:governanceIssue.status,rejection:rejected.body.request.status,selfApprovalDenied:selfApproval.status===403,boardSecretaryDenied:boardDenied.status===403,withdrawalBlocked:earlyWithdraw.status===409,reminderAndAppealRecorded:true,edAutoAssignee:edRequest.body.request.assigneeUid,tier3Direct:directTier3.status}));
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

  const types=apiIssuedTypes;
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
  for(const type of types){
   const id=canaryId(type);
   const fields=valuesFor(type,references);
   let governanceRequestId="";
   const tierOneOrTwo=["PAYMENT_VOUCHER","PURCHASE_ORDER","EXPENSE_CLAIM_TRAVEL_AUTHORISATION","PETTY_CASH_IMPREST_VOUCHER","PROCUREMENT_REQUEST","DONOR_FINANCIAL_REPORT","DONOR_INVOICE_FUND_REQUEST","REQUEST_FOR_QUOTATION","CASH_RECEIPT","INVOICE"].includes(type);
   if(tierOneOrTwo){
    const governanceRequest=await post(request,"/api/document-governance/requests",ed.token,edSession,{documentType:type,testRunId,candidateUids:[thirdDirectorProfileUid,secondDirectorProfileUid],details:{description:"Approved request linked to production issue E2E."}});
    expect(governanceRequest.status,JSON.stringify(governanceRequest.body)).toBe(201);
    expect(governanceRequest.body.autoAssigned).toBe(true);
    const taskApproval=await post(request,"/api/document-governance/requests/"+governanceRequest.body.request.id+"/approve",secondDirector.token,secondDirectorSession,{});
    expect(taskApproval.status,JSON.stringify(taskApproval.body)).toBe(200);
    governanceRequestId=governanceRequest.body.request.id;
   }
   const issued=await post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
    documentType:type,fields,canaryDocumentId:id,...(governanceRequestId?{governanceRequestId}:{})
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
   const attached=await post(request,"/api/document-lifecycle/attach-issued-pdf",ed.token,edSession,{documentId:id,base64:pdf.toString("base64")});
   expect(attached.status,JSON.stringify(attached.body)).toBe(200);
   expect(attached.body.sha256).toBe(sha(pdf));
   const downloaded=await post(request,"/api/document-lifecycle/download",ed.token,edSession,{documentId:id,fileId:attached.body.fileId});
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
  const uiFixture={issuePayload:null,pdfBase64:"",pdfSha256:"",documentId:uiId,registerPayload:{ok:true,documents:[],summary:{total:0}},registerRequests:0,registerResponses:[]};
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
  const uiRoutePatterns=[trialGateway+"/health",trialGateway+"/api/document-lifecycle/issued-register",trialGateway+"/api/document-lifecycle/issue",trialGateway+"/api/document-lifecycle/attach-issued-pdf"];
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
  await typeFilter.selectOption("CASH_RECEIPT");
  await expect(edRegisterTable).toContainText(references.CASH_RECEIPT);
  await typeFilter.selectOption("ALL");
  const statusFilter=edRegister.getByLabel("Filter by status");
  await statusFilter.selectOption("ISSUED");
  for(const type of types)await expect(edRegisterTable).toContainText(references[type]);
  await statusFilter.selectOption("ALL");
  const search=edRegister.getByLabel("Search register");
  await search.fill(references.CASH_RECEIPT);
  await expect(edRegisterTable.locator("tbody tr")).toHaveCount(1);
  await expect(edRegisterTable).toContainText(references.CASH_RECEIPT);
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
  const stampTargets=[cashId]; // One representative issued PDF exercises the complete ED stamp/restore lifecycle; all 12 types are independently issued, archived, downloaded and verified above.
  for(const documentId of stampTargets){
   const original=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId});
   expect(original.status,JSON.stringify(original.body)).toBe(200);
   expect(original.body.document.fileId).toBeTruthy();
   const stamped=await post(request,"/api/documents/"+documentId+"/stamp",ed.token,edSession,{});
   expect(stamped.status,JSON.stringify(stamped.body)).toBe(200);
   expect(stamped.body.storageProvider).toBe("drive");
   expect(stamped.body.auditId).toBeTruthy();
   expect(stamped.body.originalSha256).toBe(original.body.document.sha256);
   if(documentId===cashId){
    const refused=await post(request,"/api/documents/"+cashId+"/stamp",board.token,boardSession,{});
    expect(refused.status).toBe(403);
    const refusedRemove=await post(request,"/api/documents/"+cashId+"/remove-stamp",board.token,boardSession,{});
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
  const voidResult=await post(request,"/api/document-lifecycle/void-issued",ed.token,edSession,{documentId:canaryId("CASH_RECEIPT"),reason:"Automated production canary cleanup validation."});
  expect(voidResult.status,JSON.stringify(voidResult.body)).toBe(200);
  expect(voidResult.body.issuanceStatus).toBe("VOID");
  const voidedRecord=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:canaryId("CASH_RECEIPT")});
  expect(voidedRecord.body.document.voidReason).toContain("Automated production canary cleanup validation.");

  const parallel=await Promise.all(Array.from({length:4},(_,index)=>{
   const type="CASH_RECEIPT",id=canaryId("PARALLEL-"+index);
   return post(request,"/api/document-lifecycle/issue",ed.token,edSession,{
    documentType:type,fields:valuesFor(type,references),canaryDocumentId:id
   }).then(result=>{if(result.status===201)created.push(id);return{id,result};});
  }));
  for(const item of parallel)expect(item.result.status,JSON.stringify(item.result.body)).toBe(201);
  const parallelReferences=parallel.map(item=>item.result.body.reference);
  expect(new Set(parallelReferences).size).toBe(parallelReferences.length);
  expect(new Set(parallel.map(item=>item.result.body.documentId)).size).toBe(parallel.length);
  console.log("PARALLEL_UID_RESULT="+JSON.stringify({requested:parallel.length,uniqueReferences:new Set(parallelReferences).size,uniqueDocumentIds:new Set(parallel.map(item=>item.result.body.documentId)).size}));

  const afterRemove=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:cashId});
  expect(afterRemove.status).toBe(200);
  expect(afterRemove.body.document.stampOriginalSha256??null).toBeNull();
 }catch(error){
  await dumpFailureEvidence(ed.page,edFailureEvidence,"production E2E assertion failure");
  throw error;
 }finally{
  // Do not leave route handlers attached to the page while Playwright closes
  // the test step/context. Ignore already-completed or concurrently removed routes.
  await Promise.all([ed.page,board.page,financeOfficer.page,governanceRequester.page,secondDirector.page].map(async page=>{
   // Drain in-flight callbacks before the test step/context is allowed to end.
   await page.unrouteAll({behavior:"wait"});
   // Then remove any residual handler state without propagating late route errors.
   await page.unrouteAll({behavior:"ignoreErrors"});
  }));
  const cleanupFailures=[];
  for(const id of [...new Set(created)].reverse()){
   const cleanup=await post(request,"/api/documents/"+id+"/cleanup-fixture",ed.token,edSession,{});
   if(cleanup.status===404){
    const remaining=await post(request,"/api/document-lifecycle/get",ed.token,edSession,{documentId:id});
    if(remaining.status!==404)cleanupFailures.push(id+": cleanup route unavailable while fixture still exists");
   }else if(cleanup.status!==200||cleanup.body.cleaned!==true)cleanupFailures.push(id+": HTTP "+cleanup.status+" "+(cleanup.body.error||"cleanup failed"));
  }
  const governanceCleanup=await post(request,"/api/document-governance/canary-cleanup",ed.token,edSession,{testRunId:RUN});
  if(governanceCleanup.status!==200||governanceCleanup.body.ok!==true)cleanupFailures.push("Document Governance canary cleanup: HTTP "+governanceCleanup.status);
  console.log("DOCUMENT_GOVERNANCE_CANARY_CLEANUP="+JSON.stringify(governanceCleanup.body));
  console.log("DOCUMENT_CANARY_CLEANUP="+(cleanupFailures.length?"FAIL":"PASS")+" count="+(created.length-cleanupFailures.length)+" prefix=DOC-GOLIVE-CANARY-");
  await ed.context.close();await board.context.close();await financeOfficer.context.close();await governanceRequester.context.close();await secondDirector.context.close();
  expect(cleanupFailures,"only DOC-*-CANARY-* production fixtures may be cleaned up").toEqual([]);
 }
});
