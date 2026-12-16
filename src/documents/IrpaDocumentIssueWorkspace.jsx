import React,{useEffect,useMemo,useState}from"react";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,amountInWords,IRPA_REGISTRATION_NUMBER,IRPA_TIN,IRPA_OTHER_INCOME_CATEGORIES,IRPA_CASH_RECEIPT_ISSUER_ROLES,IRPA_CASH_RECEIPT_RECONCILER_ROLES,IRPA_INVOICE_SIGNATORY_ROLES,IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES} from "./irpaDocumentTypes.mjs";
import {issueIrpaDocument,attachIssuedIrpaDocumentPdf,approveIssuedIrpaDocument,voidIssuedIrpaDocument,listIssuedIrpaDocumentRegister,getDocumentIssuanceModuleStatus,uploadLifecycleDocument,downloadLifecycleDocument,listCashReceiptReconciliationQueue,reconcileCashReceipt} from "../firebase/documentLifecycle";
import {encodeQrMatrix} from "./qrCode.mjs";

const mm=value=>value*72/25.4;
async function loadLetterheadPng(){
 try{
  const response=await fetch("/assets/letterhead.svg",{cache:"no-store"});
  if(!response.ok)throw new Error("HTTP "+response.status);
  const imageUrl=URL.createObjectURL(await response.blob());
  const image=new Image();
  image.decoding="async";
  try{
   image.src=imageUrl;
   await image.decode();
   const canvas=document.createElement("canvas");canvas.width=1588;canvas.height=2246;
   const context=canvas.getContext("2d");if(!context)throw new Error("Canvas unavailable");
   context.drawImage(image,0,0,1588,2246);
   const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("PNG conversion failed")),"image/png"));
   return new Uint8Array(await png.arrayBuffer());
  }finally{URL.revokeObjectURL(imageUrl);}
 }catch(error){
  throw new Error("The approved IRPA logo and letterhead are required for document issuance; PDF generation was stopped: "+(error?.message||String(error)));
 }
}

const fieldLabel=value=>String(value).replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase());
const moneyField=new Set(["amount","estimatedAmount","taxAmount"]);
const dateField=new Set(["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate"]);
const multiField=new Set(["items","travelDates","inspection","otherIncomeExplanation"]);
const cashReceiptHiddenFields=new Set(["evidenceDocumentId","evidenceSha256","evidenceFileId"]);
const cashReceiptPaymentMethods=["Cash","Bank transfer","Mobile money","Cheque","Other"];
const classificationOptions=["Public","Internal","Confidential","Restricted"];
const initialFields=spec=>Object.fromEntries(spec.fields.map(key=>[key,key==="currency"?"TZS":key==="incomeCategory"?"MEMBERSHIP":key==="classification"?"Internal":dateField.has(key)&&key==="date"?new Date().toISOString().slice(0,10):""]));

async function renderLetterheadPdf({spec,fields,issued}){
 const pdf=await PDFDocument.create(),page=pdf.addPage([mm(210),mm(297)]);
 const regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42);
 const letterheadBytes=await loadLetterheadPng();
 const letterheadImage=await pdf.embedPng(letterheadBytes);
 page.drawImage(letterheadImage,{x:0,y:0,width:mm(210),height:mm(297)});
 page.drawText(spec.label.toUpperCase(),{x:mm(25),y:mm(242),size:14,font:bold,color:ink});
 page.drawText("Reference: "+issued.reference,{x:mm(25),y:mm(232),size:9,font:bold,color:ink});
 page.drawText("Date issued: "+new Date(issued.issuedAt||Date.now()).toLocaleDateString("en-GB"),{x:mm(25),y:mm(225),size:9,font:regular,color:muted});
 const qr=encodeQrMatrix(issued.verificationUrl);
 const qrOriginX=mm(157),qrOriginY=mm(215),qrModule=mm(28)/45;
 page.drawRectangle({x:qrOriginX,y:qrOriginY,width:mm(28),height:mm(28),color:rgb(1,1,1)});
 for(let row=0;row<qr.length;row++)for(let column=0;column<qr[row].length;column++){
  if(qr[row][column])page.drawRectangle({x:qrOriginX+qrModule*(column+4),y:qrOriginY+qrModule*(qr.length+3-row),width:qrModule,height:qrModule,color:ink});
 }
 page.drawText("Scan to verify",{x:qrOriginX,y:mm(210),size:6,font:bold,color:muted});
 page.drawText("IRPA LIVE AUTHENTICITY CHECK",{x:qrOriginX-mm(132),y:mm(210),size:6,font:bold,color:ink});
 let y=mm(210);
 if(spec.code==="CR"){
  page.drawText("Issuer authority: "+String(issued.issuerAuthorityRole||fields.receivedBy||"Verified IRPA director"),{x:mm(25),y:mm(204),size:8,font:bold,color:ink});
  page.drawText("Gateway verified authority signature: "+(issued.issuerSignatureVerified===true?"VERIFIED":"NOT VERIFIED"),{x:mm(25),y:mm(199),size:8,font:bold,color:ink});
  page.drawText("Official stamp: applied and verified by the IRPA Gateway after issuance",{x:mm(25),y:mm(194),size:7,font:regular,color:muted});
 }
 let contentY=spec.code==="CR"?mm(187):mm(210);
 for(const key of spec.fields){
  if(spec.code==="CR"&&(cashReceiptHiddenFields.has(key)||(key==="otherIncomeExplanation"&&fields.incomeCategory!=="OTHER_NON_DONOR")))continue;
  const value=fields[key]??"";
  const label=fieldLabel(key);
  const text=Array.isArray(value)?value.join(", "):String(value);
  const lines=text.match(/.{1,90}(?:\s|$)/g)||[text];
  page.drawText(label+":",{x:mm(25),y:contentY,size:9,font:bold,color:ink});
  contentY-=mm(5);
  for(const line of lines){page.drawText(line.trim(),{x:mm(30),y:contentY,size:9,font:regular,color:ink});contentY-=mm(4.5);}
  contentY-=mm(2);
  if(contentY<mm(40))throw new Error("The form content exceeds the one-page letterhead layout; shorten the long text fields and issue again.");
 }
 if(fields.amount!==undefined){
  const words=amountInWords(Number(fields.amount),String(fields.currency||"TZS").toUpperCase());
  page.drawText("Amount in words: "+words,{x:mm(25),y:Math.max(mm(34),y-mm(2)),size:9,font:bold,color:ink,maxWidth:mm(160)});
 }
 if(spec.registration)page.drawText("NGO Registration No.: "+IRPA_REGISTRATION_NUMBER,{x:mm(25),y:mm(31),size:8,font:regular,color:muted});
 if(spec.code==="CR"||spec.code==="INV"){
  page.drawText("TIN: "+IRPA_TIN,{x:mm(25),y:mm(26),size:8,font:bold,color:ink});
  page.drawText("Sokoine Road, House No. 1, Longido, Arusha, Tanzania · info@irpa.or.tz · +255 784 777 760 · irpa.or.tz",{x:mm(25),y:mm(20),size:6,font:regular,color:muted,maxWidth:mm(160)});
 }
 page.drawText("Verify: "+issued.verificationUrl,{x:mm(25),y:mm(6),size:5.5,font:regular,color:muted,maxWidth:mm(160)});
 return await pdf.save();
}

function downloadIssuedPdf(bytes,reference){
 const blob=new Blob([bytes],{type:"application/pdf"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=reference+".pdf";document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}

export default function IrpaDocumentIssueWorkspace({portal,profile,employee}){
 const [activeAuthority]=useState(()=>{try{return String(window.sessionStorage.getItem("irpaActiveAccessAuthority")||"").trim()}catch{return ""}});
 const entries=useMemo(()=>Object.entries(IRPA_DOCUMENT_TYPES).filter(([key,spec])=>key!=="DOCUMENT_REGISTER"&&(!portal||spec.portal===portal)),[portal]);
 const isExecutiveDirector=activeAuthority==="Executive Director";
 const isCashReceiptIssuer=IRPA_CASH_RECEIPT_ISSUER_ROLES.includes(activeAuthority);
 const isCashReceiptReconciler=IRPA_CASH_RECEIPT_RECONCILER_ROLES.includes(activeAuthority);

 const financeRoles=["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"];
 const procurementRoles=["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"];
 const procurementApproverRoles=["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"];
 const isFinanceAuthority=financeRoles.includes(activeAuthority);
 const isProcurementAuthority=procurementRoles.includes(activeAuthority);
 const isProcurementApprover=procurementApproverRoles.includes(activeAuthority);
 const availableEntries=entries.filter(([,spec])=>spec.issueScope==="ALL_IRPA_USERS"||isExecutiveDirector||(spec.issueScope==="DONOR_INVOICE_SIGNATORY"&&IRPA_INVOICE_SIGNATORY_ROLES.includes(activeAuthority))||(spec.issueScope==="FINANCE"&&isFinanceAuthority)||(spec.issueScope==="FINANCE_DIRECTORS"&&IRPA_FINANCE_DOCUMENT_DIRECTOR_ROLES.includes(activeAuthority))||(spec.issueScope==="CASH_RECEIPT_DIRECTORATE"&&isCashReceiptIssuer)||(spec.issueScope==="PROCUREMENT"&&isProcurementAuthority)||(spec.issueScope==="PROCUREMENT_APPROVER"&&isProcurementApprover));
 const requestedHashType=(()=>{const match=window.location.hash.match(/^#\/documents\/([a-z0-9-]+)$/i);return match?match[1].toUpperCase().replace(/-/g,"_"):"";})();
 const [type,setType]=useState(()=>requestedHashType&&availableEntries.some(([key])=>key===requestedHashType)?requestedHashType:(availableEntries[0]?.[0]||""));
 const spec=IRPA_DOCUMENT_TYPES[type]||availableEntries[0]?.[1];
 const [values,setValues]=useState(()=>initialFields(spec||{fields:[]}));
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[issued,setIssued]=useState(null),[pendingIssue,setPendingIssue]=useState(null);
 const [moduleEnabled,setModuleEnabled]=useState(false);
 useEffect(()=>{
  if(moduleEnabled)return;
  let active=true,attempts=0,retryTimer=null;
  const refreshModuleStatus=()=>{
   let environment="";
   try{environment=window.sessionStorage.getItem("irpaDataEnvironment")||""}catch{}
   if(!environment)return;
   getDocumentIssuanceModuleStatus().then(enabled=>{if(active&&enabled)setModuleEnabled(true)}).catch(()=>{});
  };
  // Initial route loads can mount this lazy workspace just before the data
  // gate writes the selected environment. Listen for the gate event and also
  // retry briefly so a late lazy mount cannot miss that one-shot event.
  refreshModuleStatus();
  window.addEventListener("irpa:data-environment-changed",refreshModuleStatus);
  retryTimer=window.setInterval(()=>{
   if(!active||attempts>=12){window.clearInterval(retryTimer);return;}
   attempts++;
   refreshModuleStatus();
  },500);
  return()=>{active=false;if(retryTimer)window.clearInterval(retryTimer);window.removeEventListener("irpa:data-environment-changed",refreshModuleStatus);};
 },[moduleEnabled]);

 const [voidReason,setVoidReason]=useState("");
 const [registerRows,setRegisterRows]=useState([]);
 const [registerSummary,setRegisterSummary]=useState(null);
 const [registerSearch,setRegisterSearch]=useState("");
 const [registerTypeFilter,setRegisterTypeFilter]=useState("ALL");
 const [registerStatusFilter,setRegisterStatusFilter]=useState("ALL");
 const filteredRegisterRows=useMemo(()=>{const query=registerSearch.trim().toLowerCase();return registerRows.filter(row=>{const type=String(row.documentType||"").toUpperCase(),status=String(row.status||"").toUpperCase();const searchable=[row.reference,row.documentType,row.issuedAt,row.amount,row.currency,row.status,row.approvalStatus].join(" ").toLowerCase();return(!query||searchable.includes(query))&&(registerTypeFilter==="ALL"||type===registerTypeFilter)&&(registerStatusFilter==="ALL"||status===registerStatusFilter);});},[registerRows,registerSearch,registerTypeFilter,registerStatusFilter]);
 const registerBuckets=useMemo(()=>({PENDING:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="ISSUED"&&String(row.approvalStatus||"PENDING").toUpperCase()!=="APPROVED"),AWAITING_PDF:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="PENDING_PDF"),COMPLETED:filteredRegisterRows.filter(row=>String(row.approvalStatus||"").toUpperCase()==="APPROVED"&&String(row.status||"").toUpperCase()!=="VOID"),VOIDED:filteredRegisterRows.filter(row=>String(row.status||"").toUpperCase()==="VOID")}),[filteredRegisterRows]);
 const registerPageSize=10,registerViewRows=registerBuckets[registerView]||[],registerPageCount=Math.max(1,Math.ceil(registerViewRows.length/registerPageSize));
 const pagedRegisterRows=registerViewRows.slice((registerPage-1)*registerPageSize,registerPage*registerPageSize);
 useEffect(()=>{setRegisterPage(1)},[registerView,registerSearch,registerTypeFilter,registerStatusFilter]);
 const openRegisterReview=async row=>{
  if(!row?.documentId||!row?.fileId){setRegisterError("The registered PDF file reference is unavailable. This record cannot be reviewed until its archived PDF is verified.");return;}
  setReviewLoading(true);setRegisterError("");setReviewConfirmed(false);
  try{const result=await downloadLifecycleDocument(row.documentId,row.fileId);if(!result?.bytes?.length)throw new Error("The archive returned an empty document.");const blob=new Blob([result.bytes],{type:result.contentType||row.contentType||"application/pdf"});const url=URL.createObjectURL(blob);setReviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url});setReviewDocument(row);}
  catch(error){setRegisterError(error?.message||"Unable to open the archived document for review.");}
  finally{setReviewLoading(false);}
 };
 const closeRegisterReview=()=>{setReviewDocument(null);setReviewConfirmed(false);setReviewUrl(old=>{if(old)URL.revokeObjectURL(old);return ""});};
 useEffect(()=>()=>{if(reviewUrl)URL.revokeObjectURL(reviewUrl)},[reviewUrl]);
 const [registerView,setRegisterView]=useState("PENDING");
 const [registerPage,setRegisterPage]=useState(1);
 const [reviewDocument,setReviewDocument]=useState(null);
 const [reviewUrl,setReviewUrl]=useState("");
 const [reviewLoading,setReviewLoading]=useState(false);
 const [reviewConfirmed,setReviewConfirmed]=useState(false);
 const [registerBusy,setRegisterBusy]=useState(false);
 const [registerActionBusy,setRegisterActionBusy]=useState("");
 const [registerError,setRegisterError]=useState("");
 const [cashReceiptEvidence,setCashReceiptEvidence]=useState(null);
 const [cashReceiptEvidenceBusy,setCashReceiptEvidenceBusy]=useState(false);
 const [cashReceiptQueue,setCashReceiptQueue]=useState([]);
 const [cashReceiptQueueBusy,setCashReceiptQueueBusy]=useState(false);
 const [cashReceiptQueueError,setCashReceiptQueueError]=useState("");
 const [cashReceiptActionBusy,setCashReceiptActionBusy]=useState("");
 const [cashReceiptNotes,setCashReceiptNotes]=useState({});
 const isBoardSecretary=moduleEnabled&&portal==="Documents Portal"&&activeAuthority==="Board Secretary";
 const canViewRegister=moduleEnabled&&portal==="Documents Portal"&&(isExecutiveDirector||isBoardSecretary);
 const canReconcileCashReceipt=moduleEnabled&&portal==="Finance Portfolio"&&isCashReceiptReconciler;
 const canIssueDocuments=moduleEnabled&&availableEntries.length>0&&requestedHashType!=="DOCUMENT_REGISTER";
 useEffect(()=>{
  if(!canViewRegister)return;
  let active=true;
  listIssuedIrpaDocumentRegister().then(result=>{if(active){setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);setRegisterError("");}}).catch(err=>{if(active)setRegisterError(err?.message||"The Board Secretary register could not be loaded.");});
  return()=>{active=false;};
 },[canViewRegister]);

 useEffect(()=>{if(availableEntries.length&&!availableEntries.some(([key])=>key===type)){const next=availableEntries[0][0];setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setPendingIssue(null);}},[activeAuthority,portal]);
 const updateType=next=>{setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setMessage("");setError("");try{window.history.replaceState({},document.title,window.location.pathname+window.location.search+"#/documents/"+next.toLowerCase().replaceAll("_","-"));}catch{}};
 const setField=(key,value)=>setValues(old=>({...old,[key]:value}));
 const words=(values.amount!==undefined||values.estimatedAmount!==undefined)&&(values.amount??values.estimatedAmount)!==""?(()=>{try{return amountInWords(Number(values.amount??values.estimatedAmount),String(values.currency||"TZS").toUpperCase())}catch{return "Enter a valid amount and currency."}})():"";
 const archivePending=async pending=>{
  if(!pending)return;
  setBusy(true);setError("");setMessage("");
  try{
   const pdfBytes=await renderLetterheadPdf({spec:pending.spec,fields:pending.fields,issued:{...pending.result}});
   const attachment=await attachIssuedIrpaDocumentPdf(pending.result.documentId,pdfBytes);
   if(pending.spec.code==="CR"&&attachment.officialStampApplied!==true)throw new Error("Gateway did not confirm application of the official IRPA stamp; this Cash Receipt remains pending and is not reported as issued.");
   const archived=await downloadLifecycleDocument(pending.result.documentId,attachment.fileId);
   downloadIssuedPdf(archived.bytes,pending.result.reference);
   setIssued({...pending.result,status:attachment.issuanceStatus||"ISSUED",approvalStatus:"PENDING",officialStampApplied:attachment.officialStampApplied===true,reconciliationStatus:pending.result.reconciliationStatus||null});
   setPendingIssue(null);
   setMessage(pending.spec.code==="CR"?"Issued "+pending.result.reference+"; Gateway official stamp verified and applied. Independent reconciliation is pending.":"Document issued, PDF archived in the controlled Drive register, and letterhead PDF generated. Reference: "+pending.result.reference);
  }catch(err){setError(err?.message||"PDF archival failed. The allocated reference remains pending; retry the archive step.");}
  finally{setBusy(false);}
 };
 const refreshCashReceiptQueue=async()=>{
  setCashReceiptQueueBusy(true);setCashReceiptQueueError("");
  try{const result=await listCashReceiptReconciliationQueue();setCashReceiptQueue(result.documents||[]);}
  catch(err){setCashReceiptQueueError(err?.message||"The Cash Receipt reconciliation queue could not be loaded.");}
  finally{setCashReceiptQueueBusy(false);}
 };
 useEffect(()=>{
  if(!canReconcileCashReceipt)return;
  let active=true;
  listCashReceiptReconciliationQueue().then(result=>{if(active){setCashReceiptQueue(result.documents||[]);setCashReceiptQueueError("");}}).catch(err=>{if(active)setCashReceiptQueueError(err?.message||"The Cash Receipt reconciliation queue could not be loaded.");});
  return()=>{active=false;};
 },[canReconcileCashReceipt]);
 const uploadCashReceiptEvidence=async event=>{
  const file=event.target.files?.[0];if(!file)return;
  const mime=file.type||(/\\.pdf$/i.test(file.name)?"application/pdf":/\\.png$/i.test(file.name)?"image/png":/\\.(jpe?g)$/i.test(file.name)?"image/jpeg":"");
  if(!["application/pdf","image/png","image/jpeg"].includes(mime)){setError("Cash Receipt evidence must be a PDF, PNG or JPEG file.");event.target.value="";return;}
  if(file.size>10*1024*1024){setError("Cash Receipt evidence must not exceed 10 MB.");event.target.value="";return;}
  setCashReceiptEvidenceBusy(true);setError("");setMessage("");
  try{
   const result=await uploadLifecycleDocument({file,contentType:mime,title:"Cash Receipt supporting evidence",documentType:"CASH_RECEIPT_EVIDENCE",archiveCategory:"Finance Documents",classification:"Confidential"});
   setCashReceiptEvidence(result);
   setValues(old=>({...old,evidenceDocumentId:result.documentId,evidenceReference:result.reference,evidenceSha256:result.sha256,evidenceFileName:result.fileName||file.name,evidenceFileId:result.fileId}));
   setMessage("Supporting evidence uploaded to the controlled Finance archive: "+(result.reference||result.fileName||file.name)+".");
  }catch(err){setError(err?.message||"Cash Receipt evidence upload failed.");event.target.value="";}
  finally{setCashReceiptEvidenceBusy(false);}
 };
 const downloadCashReceiptFile=async(documentId,fileId,fallbackName,errorLabel)=>{
  try{
   if(!documentId||!fileId)throw new Error("The controlled file reference is unavailable.");
   const result=await downloadLifecycleDocument(documentId,fileId);
   const blob=new Blob([result.bytes],{type:result.contentType||"application/octet-stream"});
   const url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download=result.fileName||fallbackName||"cash-receipt-file";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  }catch(err){setCashReceiptQueueError(err?.message||errorLabel);}
 };
 const reconcileCashReceiptRow=async row=>{
  const note=String(cashReceiptNotes[row.documentId]||"").trim();
  if(!note)return;
  setCashReceiptActionBusy(row.documentId);setCashReceiptQueueError("");
  try{
   await reconcileCashReceipt(row.documentId,note);
   setCashReceiptNotes(old=>({...old,[row.documentId]:""}));
   await refreshCashReceiptQueue();
  }catch(err){setCashReceiptQueueError(err?.message||"Cash Receipt reconciliation failed.");}
  finally{setCashReceiptActionBusy("");}
 };
 const refreshRegister=async()=>{
  setRegisterBusy(true);setRegisterError("");
  try{const result=await listIssuedIrpaDocumentRegister();setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);}
  catch(err){setRegisterError(err?.message||"The Board Secretary register could not be refreshed.");}
  finally{setRegisterBusy(false);}
 };
 const exportRegister=()=>{
  const columns=["reference","documentType","issuedAt","amount","currency","status","approvalStatus"];
  const csv=[columns.join(","),...registerRows.map(row=>columns.map(key=>{const value=row[key]??"";return '"'+String(value).replaceAll('"','""')+'"';}).join(","))].join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download="IRPA-issued-document-register.csv";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 };
 const approveRegisterRow=async row=>{
  if(!row?.documentId)return;
  setRegisterActionBusy(row.documentId);setRegisterError("");
  try{await approveIssuedIrpaDocument(row.documentId);await refreshRegister();if(reviewDocument?.documentId===row.documentId){closeRegisterReview();setRegisterView("COMPLETED");}}
  catch(err){setRegisterError(err?.message||"The document could not be approved.");}
  finally{setRegisterActionBusy("");}
 };
 const voidRegisterRow=async row=>{
  if(!row?.documentId||!voidReason.trim())return;
  setRegisterActionBusy(row.documentId);setRegisterError("");
  try{await voidIssuedIrpaDocument(row.documentId,voidReason);setVoidReason("");await refreshRegister();}
  catch(err){setRegisterError(err?.message||"The document could not be voided.");}
  finally{setRegisterActionBusy("");}
 };
 const approveIssued=async()=>{
  if(!issued?.documentId)return;
  setBusy(true);setError("");setMessage("");
  try{const result=await approveIssuedIrpaDocument(issued.documentId);setIssued(old=>({...old,approvalStatus:result.approvalStatus||"APPROVED"}));setMessage("Executive Director approval recorded for "+issued.reference+".");}
  catch(err){setError(err?.message||"The issued document could not be approved.");}
  finally{setBusy(false);}
 };
 const voidIssued=async()=>{
  if(!issued?.documentId)return;
  setBusy(true);setError("");setMessage("");
  try{const result=await voidIssuedIrpaDocument(issued.documentId,voidReason);setIssued(old=>({...old,status:"VOID",approvalStatus:"VOID"}));setMessage("Document "+(result.reference||issued.reference)+" was voided and audited.");setVoidReason("");}
  catch(err){setError(err?.message||"The issued document could not be voided.");}
  finally{setBusy(false);}
 };
 const submit=async event=>{
  event.preventDefault();
  if(pendingIssue){setError("Complete the pending PDF archive before issuing another document.");return;}
  setBusy(true);setError("");setMessage("");setIssued(null);
  try{
   const canaryDocumentId=new URLSearchParams(window.location.search).get("canaryDocumentId")||undefined;
   const fields={...values};
   if(type==="CASH_RECEIPT"){
    if(!cashReceiptEvidence?.documentId||!cashReceiptEvidence?.fileId||!cashReceiptEvidence?.sha256)throw new Error("Upload the mandatory supporting evidence before issuing a Cash Receipt.");
    for(const key of ["payer","amount","paymentMethod","sourceReference","incomeCategory","purpose"])if(!String(fields[key]||"").trim())throw new Error("Complete the required Cash Receipt field: "+fieldLabel(key)+".");
    if(fields.incomeCategory==="OTHER_NON_DONOR"&&!String(fields.otherIncomeExplanation||"").trim())throw new Error("Explain the other non-donor income source.");
    fields.receivedBy=activeAuthority;
    fields.evidenceDocumentId=cashReceiptEvidence.documentId;
    fields.evidenceReference=cashReceiptEvidence.reference;
    fields.evidenceSha256=cashReceiptEvidence.sha256;
    fields.evidenceFileName=cashReceiptEvidence.fileName||fields.evidenceFileName;
    fields.evidenceFileId=cashReceiptEvidence.fileId;
   }
   const result=await issueIrpaDocument(type,fields,canaryDocumentId);
   const pending={result,spec,fields};
   setPendingIssue(pending);
   await archivePending(pending);
  }catch(err){setError(err?.message||"Unable to issue the IRPA document.");setBusy(false);}
 };
 if(!moduleEnabled||(!canIssueDocuments&&!canViewRegister))return null;
 if(requestedHashType&&requestedHashType!=="DOCUMENT_REGISTER"&&IRPA_DOCUMENT_TYPES[requestedHashType]&&!availableEntries.some(([key])=>key===requestedHashType))return <section className="panel" role="alert"><h3>Document access not authorised</h3><p>Your current verified IRPA access authority does not permit issuing this document type. The direct link is valid, but access remains governed by the document type policy.</p></section>;
 const registerPanel=canViewRegister?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">{isBoardSecretary?"BOARD SECRETARY · GOVERNANCE REGISTER":"EXECUTIVE DIRECTOR · ISSUED DOCUMENT CONTROL"}</span>
  <h3 style={{margin:"5px 0"}}>IRPA Documents Inbox</h3>
  <p className="panel-description">{isBoardSecretary?"Read-only governance register. Open each archived PDF for inspection; approval actions remain unavailable in this authority.":"Review the complete archived PDF before approving. Pending, completed and voided records are separated into dedicated inboxes."}</p>
  <div className="form-grid" style={{marginTop:12}}><div className="form-field"><label htmlFor="irpa-issued-register-search">Search register</label><input id="irpa-issued-register-search" type="search" value={registerSearch} onChange={event=>setRegisterSearch(event.target.value)} placeholder="Search reference, type, amount or status" /></div><div className="form-field"><label htmlFor="irpa-issued-register-type-filter">Filter by document type</label><select id="irpa-issued-register-type-filter" value={registerTypeFilter} onChange={event=>setRegisterTypeFilter(event.target.value)}><option value="ALL">All document types</option>{Array.from(new Set(registerRows.map(row=>String(row.documentType||"").toUpperCase()).filter(Boolean))).sort().map(type=><option key={type} value={type}>{fieldLabel(type)}</option>)}</select></div><div className="form-field"><label htmlFor="irpa-issued-register-status-filter">Filter by status</label><select id="irpa-issued-register-status-filter" value={registerStatusFilter} onChange={event=>setRegisterStatusFilter(event.target.value)}><option value="ALL">All statuses</option>{Array.from(new Set(registerRows.map(row=>String(row.status||"").toUpperCase()).filter(Boolean))).sort().map(status=><option key={status} value={status}>{fieldLabel(status)}</option>)}</select></div></div>
  <div className="form-actions" role="tablist" aria-label="Document inbox">
   <button type="button" role="tab" aria-selected={registerView==="PENDING"} className={registerView==="PENDING"?"":"secondary-button"} onClick={()=>setRegisterView("PENDING")}>Pending review ({registerBuckets.PENDING.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="AWAITING_PDF"} className={registerView==="AWAITING_PDF"?"":"secondary-button"} onClick={()=>setRegisterView("AWAITING_PDF")}>Awaiting PDF ({registerBuckets.AWAITING_PDF.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="COMPLETED"} className={registerView==="COMPLETED"?"":"secondary-button"} onClick={()=>setRegisterView("COMPLETED")}>Completed ({registerBuckets.COMPLETED.length})</button>
   <button type="button" role="tab" aria-selected={registerView==="VOIDED"} className={registerView==="VOIDED"?"":"secondary-button"} onClick={()=>setRegisterView("VOIDED")}>Voided ({registerBuckets.VOIDED.length})</button>
  </div>
  <p role="status">Showing {pagedRegisterRows.length} of {registerViewRows.length} {registerView.toLowerCase()} records · page {registerPage} of {registerPageCount}.</p>
  <div style={{display:"grid",gap:10}}>
   {pagedRegisterRows.map(row=><article key={row.documentId||row.reference} className="panel" style={{margin:0}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"flex-start"}}>
     <div><strong>{row.reference}</strong><div>{fieldLabel(row.documentType)} · {row.issuedAt?new Date(row.issuedAt).toLocaleDateString("en-GB"):"Date unavailable"}</div><div>{row.amount===null?"—":String(row.amount)+" "+(row.currency||"")}</div><small>Issuance: {row.status||"—"} · Approval: {row.approvalStatus||"PENDING"}</small></div>
     <div className="form-actions">{isExecutiveDirector&&<button type="button" className="secondary-button" onClick={()=>openRegisterReview(row)} disabled={reviewLoading||!row.fileId}>{reviewLoading?"Opening…":"Review document"}</button> }
     {isExecutiveDirector&&registerView==="PENDING"&&<button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||row.approvalStatus==="APPROVED"||!row.fileId} onClick={()=>{if(reviewDocument?.documentId===row.documentId&&reviewConfirmed)approveRegisterRow(row);else openRegisterReview(row)}}>{registerActionBusy===row.documentId?"Saving…":"Approve after review"}</button>}
     {isExecutiveDirector&&registerView!=="VOIDED"&&<button type="button" className="secondary-button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||!voidReason.trim()} onClick={()=>voidRegisterRow(row)}>Void</button>}</div>
    </div>
   </article>)}
  </div>
  <div className="form-actions" style={{justifyContent:"space-between"}}><button type="button" className="secondary-button" disabled={registerPage<=1} onClick={()=>setRegisterPage(page=>Math.max(1,page-1))}>Previous</button><span>Page {registerPage} / {registerPageCount}</span><button type="button" className="secondary-button" disabled={registerPage>=registerPageCount} onClick={()=>setRegisterPage(page=>Math.min(registerPageCount,page+1))}>Next</button></div>
  {!registerViewRows.length&&!registerError&&<p>{registerRows.length?"No records in this inbox match the selected search and filters.":"No issued IRPA documents are recorded yet."}</p>}
  {reviewDocument&&<div role="dialog" aria-modal="true" aria-label={"Review "+reviewDocument.reference} className="panel" style={{position:"relative",marginTop:14,border:"2px solid var(--border-color, #64748b)"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><div><h3>Document review</h3><strong>{reviewDocument.reference}</strong><div>{fieldLabel(reviewDocument.documentType)} · {reviewDocument.fileName||"Archived PDF"}</div></div><button type="button" className="secondary-button" onClick={closeRegisterReview}>Close review</button></div>
   <iframe title={"Archived PDF "+reviewDocument.reference} src={reviewUrl} style={{width:"100%",height:"min(72vh,760px)",minHeight:420,border:"1px solid var(--border-color, #64748b)",borderRadius:8,marginTop:12}}/>
   {isExecutiveDirector&&<div className="form-actions" style={{marginTop:12}}><label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={reviewConfirmed} onChange={event=>setReviewConfirmed(event.target.checked)}/>I have opened and reviewed the complete document.</label><button type="button" disabled={!reviewConfirmed||Boolean(registerActionBusy)||reviewDocument.approvalStatus==="APPROVED"||reviewDocument.status==="VOID"} onClick={()=>approveRegisterRow(reviewDocument)}>{registerActionBusy===reviewDocument.documentId?"Approving…":"Approve reviewed document"}</button></div>}
  </div>}
 </section>:null;
 return <>{registerPanel}{canIssueDocuments&&<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">IRPA CONTROLLED DOCUMENT FORMS</span>
  <h3 style={{margin:"5px 0"}}>Issue an IRPA Document</h3>
  <p className="panel-description">Create a type-specific institutional record with a transactional sequence and public verification token.</p>
  <form onSubmit={submit}>
   <div className="form-field"><label>Document form</label><select value={type} disabled={busy||Boolean(pendingIssue)} onChange={event=>updateType(event.target.value)}>{availableEntries.map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>
   <div className="form-grid" style={{marginTop:12}}>
    {spec?.fields.map(key=><div className={"form-field "+(multiField.has(key)?"form-field-wide":"")} key={key}>
     <label>{fieldLabel(key)}</label>
     {multiField.has(key)?<textarea rows={3} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>:key==="currency"?<select value={values[key]||"TZS"} onChange={event=>setField(key,event.target.value)}><option value="TZS">TZS — Tanzanian shillings</option><option value="USD">USD — US dollars</option></select>:key==="classification"?<select value={values[key]||"Internal"} onChange={event=>setField(key,event.target.value)}>{classificationOptions.map(option=><option key={option} value={option}>{option}</option>)}</select>:
      <input type={dateField.has(key)?"date":moneyField.has(key)?"number":"text"} min={moneyField.has(key)?"0":undefined} step={moneyField.has(key)?"0.01":undefined} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>}
    </div>)}
   </div>
   {(values.amount!==undefined||values.estimatedAmount!==undefined)&&<div className="panel" style={{marginTop:10,padding:12}}><strong>Amount in words</strong><p style={{margin:"5px 0"}}>{words||"Enter an amount to calculate its wording."}</p></div>}
   <div className="form-actions"><button type="submit" disabled={busy||!type||Boolean(pendingIssue)}>{busy?"Issuing…":"Issue document and generate PDF"}</button><button type="button" className="secondary-button" onClick={async()=>{const link=window.location.origin+window.location.pathname+window.location.search+"#/documents/"+type.toLowerCase().replaceAll("_","-");try{await navigator.clipboard.writeText(link);setMessage("Direct form link copied: "+link);}catch{setError("Clipboard access is unavailable. Copy this link manually: "+link);}}}>Copy link</button></div>
  </form>
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {pendingIssue&&<div className="auth-message" style={{marginTop:10}}><strong>PDF archive pending</strong><p>Reference: {pendingIssue.result.reference}. The number is reserved and the record is not marked issued until the PDF is archived.</p><button type="button" disabled={busy} onClick={()=>archivePending(pendingIssue)}>{busy?"Archiving…":"Retry PDF archive"}</button></div>}
  {issued&&<div className="auth-message" style={{marginTop:10}}><strong>Issued record</strong><p>Reference: {issued.reference}</p><p>Status: {issued.status}</p><p>Verification URL: {issued.verificationUrl}</p><p>Approval: {issued.approvalStatus||"PENDING"}</p>{issued.status!=="VOID"&&<div className="form-actions"><button type="button" disabled={busy||issued.approvalStatus==="APPROVED"} onClick={approveIssued}>{busy?"Saving…":"Approve document"}</button><input aria-label="Reason for voiding document" value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Reason required to void" /><button type="button" disabled={busy||!voidReason.trim()} onClick={voidIssued}>Void document</button></div>}</div>}
 </section>}</>;
}
