import React,{useEffect,useMemo,useState}from"react";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE,IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,IRPA_OTHER_INCOME_CATEGORIES,IRPA_CASH_RECEIPT_ISSUER_ROLES,IRPA_CASH_RECEIPT_RECONCILER_ROLES,amountInWords,IRPA_REGISTRATION_NUMBER} from "./irpaDocumentTypes.mjs";
import {issueIrpaDocument,createDocumentRequest,listDocumentGovernanceTasks,assignDocumentGovernanceRequest,decideDocumentGovernanceRequest,resubmitDocumentGovernanceRequest,attachIssuedIrpaDocumentPdf,downloadLifecycleDocument,approveIssuedIrpaDocument,voidIssuedIrpaDocument,listIssuedIrpaDocumentRegister,getDocumentIssuanceModuleStatus,uploadLifecycleDocument,listCashReceiptReconciliationQueue,reconcileCashReceiptDocument} from "../firebase/documentLifecycle";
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
  console.warn("IRPA_LETTERHEAD_IMAGE_FALLBACK",error?.message||error);
  return null;
 }
}

const fieldLabel=value=>String(value).replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase());
const moneyField=new Set(["amount","estimatedAmount","taxAmount"]);
const dateField=new Set(["date","closingDate","retirementDate","periodStart","periodEnd","requiredByDate","paymentDueDate"]);
const multiField=new Set(["items","travelDates","inspection"]);
const classificationOptions=["Public","Internal","Confidential","Restricted"];
const cashReceiptHiddenFields=new Set(["evidenceDocumentId","evidenceReference","evidenceSha256","evidenceFileName","evidenceFileId"]);
const cashReceiptPaymentMethods=["Cash","Bank transfer","Mobile money","Cheque","Other"];
const initialFields=spec=>Object.fromEntries(spec.fields.map(key=>[key,key==="currency"?"TZS":key==="classification"?"Internal":dateField.has(key)&&key==="date"?new Date().toISOString().slice(0,10):""]));

async function renderLetterheadPdf({spec,fields,issued}){
 const pdf=await PDFDocument.create(),page=pdf.addPage([mm(210),mm(297)]);
 const regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42);
 const letterheadBytes=await loadLetterheadPng();
 if(letterheadBytes){
  const letterheadImage=await pdf.embedPng(letterheadBytes);
  page.drawImage(letterheadImage,{x:0,y:0,width:mm(210),height:mm(297)});
 }else{
  // Image assets are decorative: a text-only institutional header must never block PDF archival.
  page.drawText("IMPROVEMENT OF RANGELAND",{x:mm(25),y:mm(276),size:16,font:bold,color:rgb(.09,.39,.22)});
  page.drawText("IN PASTORAL AREAS (IRPA)",{x:mm(25),y:mm(268),size:16,font:bold,color:rgb(.09,.39,.22)});
  page.drawText("Sokoine Road, House No. 1, Longido, Arusha, Tanzania",{x:mm(25),y:mm(260),size:8,font:regular,color:muted});
  page.drawText("irpa.or.tz  |  info@irpa.or.tz  |  +255 784 777 760",{x:mm(25),y:mm(255),size:8,font:regular,color:muted});
  page.drawLine({start:{x:mm(25),y:mm(251)},end:{x:mm(185),y:mm(251)},thickness:1,color:rgb(.09,.39,.22)});
 }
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
 let y=mm(210);
 for(const key of spec.fields.filter(key=>!cashReceiptHiddenFields.has(key)&&(key!=="otherIncomeExplanation"||fields.incomeCategory==="OTHER_NON_DONOR"))){
  const value=fields[key]??"";
  const label=fieldLabel(key);
  const text=Array.isArray(value)?value.join(", "):String(value);
  const lines=text.match(/.{1,90}(?:\s|$)/g)||[text];
  page.drawText(label+":",{x:mm(25),y,size:9,font:bold,color:ink});
  y-=mm(5);
  for(const line of lines){page.drawText(line.trim(),{x:mm(30),y,size:9,font:regular,color:ink});y-=mm(4.5);}
  y-=mm(2);
  if(y<mm(40))throw new Error("The form content exceeds the one-page letterhead layout; shorten the long text fields and issue again.");
 }
 if(fields.amount!==undefined){
  const words=amountInWords(Number(fields.amount),String(fields.currency||"TZS").toUpperCase());
  page.drawText("Amount in words: "+words,{x:mm(25),y:Math.max(mm(34),y-mm(2)),size:9,font:bold,color:ink,maxWidth:mm(160)});
 }
 if(spec.registration)page.drawText("NGO Registration No.: "+IRPA_REGISTRATION_NUMBER,{x:mm(25),y:mm(31),size:8,font:regular,color:muted});
 if(spec.code==="CR"){
  const issuerRole=String(issued.issuerAuthorityRole||fields.receivedBy||"");
  const verified=issued.issuerSignatureVerified===true;
  page.drawText("Issuing authority: "+issuerRole,{x:mm(25),y:mm(29),size:8,font:regular,color:ink,maxWidth:mm(160)});
  page.drawText("Gateway authority signature: "+(verified?"VERIFIED":"PENDING"),{x:mm(25),y:mm(24),size:7,font:regular,color:verified?rgb(0.1,0.35,0.2):muted,maxWidth:mm(160)});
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
 const entries=useMemo(()=>Object.entries(IRPA_DOCUMENT_TYPES).filter(([key])=>key!=="DOCUMENT_REGISTER"),[]);
 const isExecutiveDirector=activeAuthority==="Executive Director";

 const financeRoles=["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"];
 const procurementRoles=["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"];
 const procurementApproverRoles=["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"];
 const isFinanceAuthority=financeRoles.includes(activeAuthority);
 const isCashReceiptIssuer=IRPA_CASH_RECEIPT_ISSUER_ROLES.includes(activeAuthority);
 const isProcurementAuthority=procurementRoles.includes(activeAuthority);
 const isProcurementApprover=procurementApproverRoles.includes(activeAuthority);
 const availableEntries=entries.filter(([key,spec])=>{
  const tier=IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[key];
  const rights=employee?.documentRequestRights||profile?.documentRequestRights||{};
  if((tier==="tier1"||tier==="tier2")&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(key))return rights[key]===true;
  if(key==="CASH_RECEIPT")return isCashReceiptIssuer;
  return spec.issueScope==="ALL_IRPA_USERS"||isExecutiveDirector||(spec.issueScope==="FINANCE"&&isFinanceAuthority)||(spec.issueScope==="PROCUREMENT"&&isProcurementAuthority)||(spec.issueScope==="PROCUREMENT_APPROVER"&&isProcurementApprover);
 });
 const currentUid=String(employee?.uid||profile?.uid||"");
 const requestedHashType=(()=>{const match=window.location.hash.match(/^#\/documents\/([a-z0-9-]+)$/i);return match?match[1].toUpperCase().replace(/-/g,"_"):"";})();
 const [type,setType]=useState(()=>requestedHashType&&availableEntries.some(([key])=>key===requestedHashType)?requestedHashType:(availableEntries[0]?.[0]||""));
 const spec=IRPA_DOCUMENT_TYPES[type]||availableEntries[0]?.[1];
 const [values,setValues]=useState(()=>initialFields(spec||{fields:[]}));
 const [cashReceiptEvidence,setCashReceiptEvidence]=useState(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[issued,setIssued]=useState(null),[pendingIssue,setPendingIssue]=useState(null);
 const [moduleEnabled,setModuleEnabled]=useState(false),[moduleStatusError,setModuleStatusError]=useState("");
 useEffect(()=>{
  if(moduleEnabled)return;
  let active=true,attempts=0,retryTimer=null;
  const refreshModuleStatus=()=>{
   let environment="";
   try{environment=window.sessionStorage.getItem("irpaDataEnvironment")||""}catch{}
   if(!environment)return;
   getDocumentIssuanceModuleStatus().then(enabled=>{if(active){setModuleEnabled(enabled);setModuleStatusError(enabled?"":"The Gateway reports that document issuance is disabled.")}}).catch(error=>{if(active)setModuleStatusError(error?.message||"The Gateway health check could not be completed.");});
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

 const [governanceTasks,setGovernanceTasks]=useState([]);
 const [governanceError,setGovernanceError]=useState("");
 const [governanceBusy,setGovernanceBusy]=useState("");
 const [decisionReason,setDecisionReason]=useState("");
 const refreshGovernanceTasks=async()=>{
  try{const result=await listDocumentGovernanceTasks();setGovernanceTasks(result.tasks||[]);setGovernanceError("");}
  catch(err){setGovernanceError(err?.message||"Document request tasks could not be loaded.");}
 };
 useEffect(()=>{if(moduleEnabled){refreshGovernanceTasks();}},[moduleEnabled,activeAuthority]);
 const isGovernanceEd=moduleEnabled&&activeAuthority==="Executive Director";
 const [voidReason,setVoidReason]=useState("");
 const [registerRows,setRegisterRows]=useState([]);
 const [registerSummary,setRegisterSummary]=useState(null);
 const [registerSearch,setRegisterSearch]=useState("");
 const [registerTypeFilter,setRegisterTypeFilter]=useState("ALL");
 const [registerStatusFilter,setRegisterStatusFilter]=useState("ALL");
 const filteredRegisterRows=useMemo(()=>{const query=registerSearch.trim().toLowerCase();return registerRows.filter(row=>{const type=String(row.documentType||"").toUpperCase(),status=String(row.status||"").toUpperCase();const searchable=[row.reference,row.documentType,row.issuedAt,row.amount,row.currency,row.status,row.approvalStatus].join(" ").toLowerCase();return(!query||searchable.includes(query))&&(registerTypeFilter==="ALL"||type===registerTypeFilter)&&(registerStatusFilter==="ALL"||status===registerStatusFilter);});},[registerRows,registerSearch,registerTypeFilter,registerStatusFilter]);
 const [registerBusy,setRegisterBusy]=useState(false);
 const [registerActionBusy,setRegisterActionBusy]=useState("");
 const [registerError,setRegisterError]=useState("");
 const isBoardSecretary=moduleEnabled&&portal==="Documents Portal"&&activeAuthority==="Board Secretary";
 const canViewRegister=moduleEnabled&&portal==="Documents Portal"&&(isExecutiveDirector||isBoardSecretary);
 const canReconcileCashReceipts=moduleEnabled&&IRPA_CASH_RECEIPT_RECONCILER_ROLES.includes(activeAuthority);
 const [cashReceiptQueue,setCashReceiptQueue]=useState([]);
 const [cashReceiptQueueError,setCashReceiptQueueError]=useState("");
 const [cashReceiptQueueBusy,setCashReceiptQueueBusy]=useState(false);
 const [cashReceiptActionBusy,setCashReceiptActionBusy]=useState("");
 const [cashReceiptReconcileNotes,setCashReceiptReconcileNotes]=useState({});
 const refreshCashReceiptQueue=async()=>{
  if(!canReconcileCashReceipts)return;
  setCashReceiptQueueBusy(true);setCashReceiptQueueError("");
  try{const result=await listCashReceiptReconciliationQueue();setCashReceiptQueue(result.documents||[]);}
  catch(err){setCashReceiptQueueError(err?.message||"The Cash Receipt reconciliation queue could not be loaded.");}
  finally{setCashReceiptQueueBusy(false);}
 };
 useEffect(()=>{if(canReconcileCashReceipts)refreshCashReceiptQueue();},[canReconcileCashReceipts,activeAuthority]);
 const reconcileCashReceipt=async row=>{
  const note=String(cashReceiptReconcileNotes[row.documentId]||"").trim();
  if(!note){setCashReceiptQueueError("Enter a reconciliation note before confirming.");return;}
  setCashReceiptActionBusy(row.documentId);setCashReceiptQueueError("");
  try{await reconcileCashReceiptDocument(row.documentId,note);setCashReceiptReconcileNotes(old=>({...old,[row.documentId]:""}));await refreshCashReceiptQueue();}
  catch(err){setCashReceiptQueueError(err?.message||"Cash Receipt reconciliation failed.");}
  finally{setCashReceiptActionBusy("");}
 };
 const downloadCashReceiptFile=async(documentId,fileId,fallbackName,errorLabel)=>{
  try{
   const result=await downloadLifecycleDocument(documentId,fileId);
   const blob=new Blob([result.bytes],{type:result.contentType||"application/octet-stream"});
   const url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download=result.fileName||fallbackName||"cash-receipt-file";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  }catch(err){setCashReceiptQueueError(err?.message||errorLabel);}
 };
 const cashReceiptReconciliationPanel=canReconcileCashReceipts?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">INDEPENDENT FINANCE CONTROL</span>
  <h3 style={{margin:"5px 0"}}>Cash Receipt reconciliation</h3>
  <p className="panel-description">Only Gateway-stamped receipts issued by another user appear here. The Gateway rejects reconciliation by the original issuer.</p>
  {cashReceiptQueueError&&<div className="error-message action-feedback" role="alert">{cashReceiptQueueError}</div>}
  {cashReceiptQueueBusy?<p>Loading pending Cash Receipts…</p>:cashReceiptQueue.length===0?<p>No Cash Receipts are pending independent reconciliation.</p>:cashReceiptQueue.map(row=><article key={row.documentId} className="auth-message" style={{marginTop:10}}>
   <strong>{row.reference} · {row.payer}</strong>
   <p>{row.incomeCategory} · {row.amount} {row.currency} · Source: {row.sourceReference}</p>
   <p>Issued by: {row.issuerAuthorityRole||"Verified director"} · Evidence: {row.evidenceReference||row.evidenceFileName||"Attached"}</p>
   <div className="form-actions"><button type="button" className="secondary-button" disabled={cashReceiptActionBusy===row.documentId} onClick={()=>downloadCashReceiptFile(row.documentId,row.fileId,row.fileName,"The stamped Cash Receipt could not be downloaded.")}>Download stamped receipt</button><button type="button" className="secondary-button" disabled={cashReceiptActionBusy===row.documentId} onClick={()=>downloadCashReceiptFile(row.evidenceDocumentId,row.evidenceFileId,row.evidenceFileName,"The Cash Receipt evidence could not be downloaded.")}>Download evidence</button></div>
   <div className="form-field"><label>Reconciliation note</label><textarea rows={2} value={cashReceiptReconcileNotes[row.documentId]||""} onChange={event=>setCashReceiptReconcileNotes(old=>({...old,[row.documentId]:event.target.value}))} placeholder="Record the reconciliation check and any variance."/></div>
   <button type="button" disabled={Boolean(cashReceiptActionBusy)||!String(cashReceiptReconcileNotes[row.documentId]||"").trim()} onClick={()=>reconcileCashReceipt(row)}>{cashReceiptActionBusy===row.documentId?"Reconciling…":"Confirm reconciliation"}</button>
  </article>)}
 </section>:null;
 const canIssueDocuments=moduleEnabled&&availableEntries.length>0&&requestedHashType!=="DOCUMENT_REGISTER";
 useEffect(()=>{
  if(!canViewRegister)return;
  let active=true;
  listIssuedIrpaDocumentRegister().then(result=>{if(active){setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);setRegisterError("");}}).catch(err=>{if(active)setRegisterError(err?.message||"The Board Secretary register could not be loaded.");});
  return()=>{active=false;};
 },[canViewRegister]);

 useEffect(()=>{if(availableEntries.length&&!availableEntries.some(([key])=>key===type)){const next=availableEntries[0][0];setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setPendingIssue(null);}},[activeAuthority,portal]);
 const updateType=next=>{setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setCashReceiptEvidence(null);setIssued(null);setMessage("");setError("");try{window.history.replaceState({},document.title,window.location.pathname+window.location.search+"#/documents/"+next.toLowerCase().replaceAll("_","-"));}catch{}};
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
   setIssued({...pending.result,status:attachment.issuanceStatus||"ISSUED",approvalStatus:"PENDING"});
   setPendingIssue(null);
   setMessage("Document issued, PDF archived in the controlled Drive register, and letterhead PDF generated. Reference: "+pending.result.reference);
  }catch(err){setError(err?.message||"PDF archival failed. The allocated reference remains pending; retry the archive step.");}
  finally{setBusy(false);}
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
 const decideGovernanceTask=async(row,decision)=>{
  if(!row?.id)return;
  if(["REJECTED","RETURNED"].includes(decision)&&!decisionReason.trim()){setGovernanceError("A reason is required to reject or return a request.");return;}
  setGovernanceBusy(row.id);setGovernanceError("");
  try{
   if(row.status==="REQUESTED")await assignDocumentGovernanceRequest(row.id);
   await decideDocumentGovernanceRequest(row.id,decision,decisionReason);
   setDecisionReason("");
   await refreshGovernanceTasks();
  }catch(err){setGovernanceError(err?.message||"The request decision could not be recorded.");}
  finally{setGovernanceBusy("");}
 };
 const issueApprovedRequest=async row=>{
  const targetSpec=IRPA_DOCUMENT_TYPES[row.type];
  if(!targetSpec||row.status!=="APPROVED")return;
  setGovernanceBusy(row.id);setError("");setMessage("");
  try{
   const result=await issueIrpaDocument(row.type,row.details||{},undefined,row.id);
   setType(row.type);setValues(initialFields(targetSpec));
   const pending={result,spec:targetSpec,fields:row.details||{}};
   setPendingIssue(pending);
   await archivePending(pending);
   await refreshGovernanceTasks();
  }catch(err){setError(err?.message||"Approved request issuance failed.");}
  finally{setGovernanceBusy("");}
 };
 const resubmitGovernanceRequest=async row=>{
  if(!row?.id||row.status!=="RETURNED")return;
  setGovernanceBusy(row.id);setGovernanceError("");
  try{await resubmitDocumentGovernanceRequest(row.id,row.details||{});await refreshGovernanceTasks();}
  catch(err){setGovernanceError(err?.message||"The returned request could not be resubmitted.");}
  finally{setGovernanceBusy("");}
 };
 const approveRegisterRow=async row=>{
  if(!row?.documentId)return;
  setRegisterActionBusy(row.documentId);setRegisterError("");
  try{await approveIssuedIrpaDocument(row.documentId);await refreshRegister();}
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
   const tier=IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[type];
   if((tier==="tier1"||tier==="tier2")&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type)){
    const result=await createDocumentRequest(type,{...values});
    setMessage("Approval request submitted. Request ID: "+result.request.id+". The Executive Director must approve it before issue.");
    await refreshGovernanceTasks();
   }else{
    let issueValues={...values};
    if(type==="CASH_RECEIPT"&&!issueValues.evidenceDocumentId){
     if(!cashReceiptEvidence)throw new Error("Attach supporting evidence before issuing this Cash Receipt.");
     const evidence=await uploadLifecycleDocument({file:cashReceiptEvidence,title:"Cash Receipt supporting evidence",documentType:"CASH_RECEIPT_EVIDENCE",archiveCategory:"Finance Documents",classification:"Confidential"});
     issueValues={...issueValues,evidenceDocumentId:evidence.documentId,evidenceReference:evidence.reference,evidenceSha256:evidence.sha256,evidenceFileName:evidence.fileName||cashReceiptEvidence.name,evidenceFileId:evidence.fileId};
     setValues(issueValues);
    }
    const canaryDocumentId=new URLSearchParams(window.location.search).get("canaryDocumentId")||undefined;
    const result=await issueIrpaDocument(type,issueValues,canaryDocumentId);
    const pending={result,spec,fields:issueValues};
    setPendingIssue(pending);
    await archivePending(pending);
   }
  }catch(err){setError(err?.message||"Unable to issue the IRPA document.");setBusy(false);}
 };
 if(!moduleEnabled)return <section className="panel" role="status"><h3>Documents Gateway status unavailable</h3><p>Document forms are not enabled until the production Gateway confirms the issuance module is active. {moduleStatusError}</p><p>Selected record environment: {(()=>{try{return window.sessionStorage.getItem("irpaDataEnvironment")||"not selected"}catch{return "unavailable"}})()}</p><button type="button" onClick={()=>{setModuleStatusError("Checking Gateway health…");getDocumentIssuanceModuleStatus().then(enabled=>{setModuleEnabled(enabled);setModuleStatusError(enabled?"":"The Gateway reports that document issuance is disabled.")}).catch(error=>setModuleStatusError(error?.message||"Gateway health check failed."));}}>Retry Gateway check</button></section>;
 if(!canIssueDocuments&&!canViewRegister&&!canReconcileCashReceipts)return <section className="panel"><h3>No document forms available</h3><p>Your current verified access authority has no create permission for the registered document types. Ask the system administrator to review your per-type document request rights.</p></section>;
 if(requestedHashType&&requestedHashType!=="DOCUMENT_REGISTER"&&IRPA_DOCUMENT_TYPES[requestedHashType]&&!availableEntries.some(([key])=>key===requestedHashType))return <section className="panel" role="alert"><h3>Document access not authorised</h3><p>Your current verified IRPA access authority does not permit issuing this document type. The direct link is valid, but access remains governed by the document type policy.</p></section>;
 const governancePanel=governanceTasks.length||governanceError||isGovernanceEd?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">DOCUMENT GOVERNANCE WORKFLOW</span>
  <h3 style={{margin:"5px 0"}}>{isGovernanceEd?"Executive Director approval queue":"My document requests"}</h3>
  <p className="panel-description">Tier 1 and Tier 2 requests require a separate Executive Director decision before document issue. Self-approval is blocked by the Gateway.</p>
  {governanceError&&<div className="error-message action-feedback" role="alert">{governanceError}</div>}
  {(governanceTasks||[]).map(row=><article key={row.id} className="auth-message" style={{marginTop:10}}>
   <strong>{IRPA_DOCUMENT_TYPES[row.type]?.label||row.type}</strong>
   <p>Request: {row.id} · Status: {row.status}</p>
   <p>Submitted: {row.createdAt?new Date(row.createdAt).toLocaleString("en-GB"):"—"}</p>
   {row.decisionReason&&<p>Decision note: {row.decisionReason}</p>}
   {row.requesterUid===currentUid&&row.status==="APPROVED"&&<button type="button" disabled={Boolean(governanceBusy)} onClick={()=>issueApprovedRequest(row)}>{governanceBusy===row.id?"Issuing…":"Issue approved document"}</button>}
   {row.requesterUid===currentUid&&row.status==="RETURNED"&&<button type="button" disabled={Boolean(governanceBusy)} onClick={()=>resubmitGovernanceRequest(row)}>{governanceBusy===row.id?"Resubmitting…":"Resubmit returned request"}</button>}
   {isGovernanceEd&&row.requesterUid!==currentUid&&["REQUESTED","ASSIGNED"].includes(row.status)&&<div className="form-actions">
    <button type="button" disabled={Boolean(governanceBusy)} onClick={()=>decideGovernanceTask(row,"APPROVED")}>Approve</button>
    <button type="button" disabled={Boolean(governanceBusy)||!decisionReason.trim()} onClick={()=>decideGovernanceTask(row,"REJECTED")}>Reject</button>
    <button type="button" className="secondary-button" disabled={Boolean(governanceBusy)||!decisionReason.trim()} onClick={()=>decideGovernanceTask(row,"RETURNED")}>Return</button>
   </div>}
  </article>)}
  {isGovernanceEd&&<div className="form-field" style={{marginTop:10}}><label>Reason for rejection or return</label><textarea rows={2} value={decisionReason} onChange={event=>setDecisionReason(event.target.value)} placeholder="Required for Reject and Return"/></div>}
  {isGovernanceEd&&<button type="button" className="secondary-button" onClick={refreshGovernanceTasks}>Refresh approval queue</button>}
 </section>:null;
 const registerPanel=canViewRegister?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">{isBoardSecretary?"BOARD SECRETARY · GOVERNANCE REGISTER":"EXECUTIVE DIRECTOR · ISSUED DOCUMENT CONTROL"}</span>
  <h3 style={{margin:"5px 0"}}>IRPA Issued Document Register</h3>
  <p className="panel-description">{isBoardSecretary?"Read-only register and report. The Gateway returns only document reference, type, issue date, amount, currency and status fields.":"Review issued records, approve completed PDFs, or void a record with a reason. All actions are checked and audited by the Gateway."}</p>
  <div className="form-grid" style={{marginTop:12}}><div className="form-field"><label htmlFor="irpa-issued-register-search">Search register</label><input id="irpa-issued-register-search" type="search" value={registerSearch} onChange={event=>setRegisterSearch(event.target.value)} placeholder="Search reference, type, amount or status" /></div><div className="form-field"><label htmlFor="irpa-issued-register-type-filter">Filter by document type</label><select id="irpa-issued-register-type-filter" value={registerTypeFilter} onChange={event=>setRegisterTypeFilter(event.target.value)}><option value="ALL">All document types</option>{Array.from(new Set(registerRows.map(row=>String(row.documentType||"").toUpperCase()).filter(Boolean))).sort().map(type=><option key={type} value={type}>{fieldLabel(type)}</option>)}</select></div><div className="form-field"><label htmlFor="irpa-issued-register-status-filter">Filter by status</label><select id="irpa-issued-register-status-filter" value={registerStatusFilter} onChange={event=>setRegisterStatusFilter(event.target.value)}><option value="ALL">All statuses</option>{Array.from(new Set(registerRows.map(row=>String(row.status||"").toUpperCase()).filter(Boolean))).sort().map(status=><option key={status} value={status}>{fieldLabel(status)}</option>)}</select></div></div>
  <p role="status">Showing {filteredRegisterRows.length} of {registerRows.length} issued records.</p>
  <div className="form-actions"><button type="button" onClick={refreshRegister} disabled={registerBusy}>{registerBusy?"Refreshing…":"Refresh register"}</button><button type="button" onClick={exportRegister} disabled={!registerRows.length}>Export CSV report</button><button type="button" className="secondary-button" onClick={async()=>{const link=window.location.origin+window.location.pathname+window.location.search+"#/documents/document-register";try{await navigator.clipboard.writeText(link);setRegisterError("Document Register link copied: "+link);}catch{setRegisterError("Clipboard unavailable. Copy manually: "+link);}}}>Copy register link</button></div>
  {isExecutiveDirector&&<div className="form-field"><label>Reason for voiding a selected record</label><input value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Required for a void action" /></div>}
  {registerError&&<div className="error-message action-feedback" role="alert">{registerError}</div>}
  {registerSummary&&<p role="status">Records: {registerSummary.total||0} · {Object.entries(registerSummary.byStatus||{}).map(([status,count])=>status+" "+count).join(" · ")}</p>}
  <div style={{overflowX:"auto"}}><table><thead><tr><th>Reference</th><th>Type</th><th>Issued</th><th>Amount</th><th>Status</th><th>Approval</th>{isExecutiveDirector&&<th>Actions</th>}</tr></thead><tbody>{filteredRegisterRows.map(row=><tr key={row.reference}><td>{row.reference}</td><td>{fieldLabel(row.documentType)}</td><td>{row.issuedAt?new Date(row.issuedAt).toLocaleDateString("en-GB"):"—"}</td><td>{row.amount===null?"—":String(row.amount)+" "+(row.currency||"")}</td><td>{row.status||"—"}</td><td>{row.approvalStatus||"—"}</td>{isExecutiveDirector&&<td><div className="form-actions"><button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||row.approvalStatus==="APPROVED"} onClick={()=>approveRegisterRow(row)}>{registerActionBusy===row.documentId?"Saving…":"Approve"}</button><button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||!voidReason.trim()} onClick={()=>voidRegisterRow(row)}>Void</button></div></td>}</tr>)}</tbody></table></div>
  {!filteredRegisterRows.length&&!registerError&&<p>{registerRows.length?"No issued records match the selected search and filters.":"No issued IRPA documents are recorded yet."}</p>}
 </section>:null;
 return <>{governancePanel}{cashReceiptReconciliationPanel}{registerPanel}{canIssueDocuments&&<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">IRPA CONTROLLED DOCUMENT FORMS</span>
  <h3 style={{margin:"5px 0"}}>Issue an IRPA Document</h3>
  <p className="panel-description">Tier 1 and Tier 2 forms submit an approval request first. Other eligible types follow their existing direct-issue workflow.</p>
  <form onSubmit={submit}>
   <div className="form-field"><label>Document form</label><select value={type} disabled={busy||Boolean(pendingIssue)} onChange={event=>updateType(event.target.value)}>{availableEntries.map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>
   <div className="form-grid" style={{marginTop:12}}>
    {spec?.fields.filter(key=>!cashReceiptHiddenFields.has(key)&&(key!=="otherIncomeExplanation"||values.incomeCategory==="OTHER_NON_DONOR")).map(key=><div className={"form-field "+(multiField.has(key)?"form-field-wide":"")} key={key}>
     <label>{key==="sourceReference"?"Source / transaction reference":fieldLabel(key)}</label>
     {multiField.has(key)||key==="otherIncomeExplanation"?<textarea rows={3} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>:key==="incomeCategory"?<select value={values[key]||""} onChange={event=>setField(key,event.target.value)} required><option value="">Select Other Income category</option>{IRPA_OTHER_INCOME_CATEGORIES.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>:key==="paymentMethod"?<select value={values[key]||""} onChange={event=>setField(key,event.target.value)} required><option value="">Select payment method</option>{cashReceiptPaymentMethods.map(option=><option key={option} value={option}>{option}</option>)}</select>:key==="currency"?<select value={values[key]||"TZS"} onChange={event=>setField(key,event.target.value)}><option value="TZS">TZS — Tanzanian shillings</option><option value="USD">USD — US dollars</option></select>:key==="classification"?<select value={values[key]||"Internal"} onChange={event=>setField(key,event.target.value)}>{classificationOptions.map(option=><option key={option} value={option}>{option}</option>)}</select>:
      <input type={dateField.has(key)?"date":moneyField.has(key)?"number":"text"} min={moneyField.has(key)?"0":undefined} step={moneyField.has(key)?"0.01":undefined} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>}
    </div>)}
    {type==="CASH_RECEIPT"&&<div className="form-field form-field-wide"><label>Supporting evidence attachment (PDF, JPEG or PNG; maximum 10 MB)</label><input type="file" accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" onChange={event=>setCashReceiptEvidence(event.target.files?.[0]||null)} required={!values.evidenceDocumentId}/><small>{values.evidenceFileName||cashReceiptEvidence?.name||"A supporting attachment is mandatory."}</small></div>}
   </div>
   {(values.amount!==undefined||values.estimatedAmount!==undefined)&&<div className="panel" style={{marginTop:10,padding:12}}><strong>Amount in words</strong><p style={{margin:"5px 0"}}>{words||"Enter an amount to calculate its wording."}</p></div>}
   <div className="form-actions"><button type="submit" disabled={busy||!type||Boolean(pendingIssue)}>{busy?"Submitting…":((["tier1","tier2"].includes(IRPA_DOCUMENT_GOVERNANCE_TIER_BY_TYPE[type])&&!IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))?"Submit for Executive Director approval":"Issue document and generate PDF")}</button><button type="button" className="secondary-button" onClick={async()=>{const link=window.location.origin+window.location.pathname+window.location.search+"#/documents/"+type.toLowerCase().replaceAll("_","-");try{await navigator.clipboard.writeText(link);setMessage("Direct form link copied: "+link);}catch{setError("Clipboard access is unavailable. Copy this link manually: "+link);}}}>Copy link</button></div>
  </form>
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {pendingIssue&&<div className="auth-message" style={{marginTop:10}}><strong>PDF archive pending</strong><p>Reference: {pendingIssue.result.reference}. The number is reserved and the record is not marked issued until the PDF is archived.</p><button type="button" disabled={busy} onClick={()=>archivePending(pendingIssue)}>{busy?"Archiving…":"Retry PDF archive"}</button></div>}
  {issued&&<div className="auth-message" style={{marginTop:10}}><strong>Issued record</strong><p>Reference: {issued.reference}</p><p>Status: {issued.status}</p><p>Verification URL: {issued.verificationUrl}</p><p>Approval: {issued.approvalStatus||"PENDING"}</p>{issued.status!=="VOID"&&<div className="form-actions"><button type="button" disabled={busy||issued.approvalStatus==="APPROVED"} onClick={approveIssued}>{busy?"Saving…":"Approve document"}</button><input aria-label="Reason for voiding document" value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Reason required to void" /><button type="button" disabled={busy||!voidReason.trim()} onClick={voidIssued}>Void document</button></div>}</div>}
 </section>}</>;
}
