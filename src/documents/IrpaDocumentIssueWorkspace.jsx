import React,{useEffect,useMemo,useState}from"react";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,amountInWords,IRPA_REGISTRATION_NUMBER} from "./irpaDocumentTypes.mjs";
import {issueIrpaDocument,attachIssuedIrpaDocumentPdf,approveIssuedIrpaDocument,voidIssuedIrpaDocument,listIssuedIrpaDocumentRegister,getDocumentIssuanceModuleStatus,listDocumentGovernanceInbox} from "../firebase/documentLifecycle";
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
 for(const key of spec.fields){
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

 const financeRoles=["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"];
 const procurementRoles=["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"];
 const procurementApproverRoles=["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"];
 const isFinanceAuthority=financeRoles.includes(activeAuthority);
 const isProcurementAuthority=procurementRoles.includes(activeAuthority);
 const isProcurementApprover=procurementApproverRoles.includes(activeAuthority);
 const availableEntries=entries.filter(([,spec])=>spec.issueScope==="ALL_IRPA_USERS"||isExecutiveDirector||(spec.issueScope==="FINANCE"&&isFinanceAuthority)||(spec.issueScope==="PROCUREMENT"&&isProcurementAuthority)||(spec.issueScope==="PROCUREMENT_APPROVER"&&isProcurementApprover));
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
 const [registerBusy,setRegisterBusy]=useState(false);
 const [registerActionBusy,setRegisterActionBusy]=useState("");
 const [registerError,setRegisterError]=useState("");
 const [governanceInbox,setGovernanceInbox]=useState({requests:[],notifications:[],summary:{total:0,new:0,pending:0}});
 const [governanceInboxBusy,setGovernanceInboxBusy]=useState(false);
 const [governanceInboxError,setGovernanceInboxError]=useState("");
 const [governanceInboxFilter,setGovernanceInboxFilter]=useState("ALL");
 const isGovernanceApprover=isExecutiveDirector||activeAuthority.toLowerCase().includes("director");
 const canViewGovernanceInbox=moduleEnabled&&portal==="Documents Portal"&&isGovernanceApprover;
 const filteredGovernanceRequests=useMemo(()=>governanceInbox.requests.filter(row=>governanceInboxFilter==="ALL"||(governanceInboxFilter==="NEW"&&row.status==="REQUESTED"&&!row.assigneeUid)||(governanceInboxFilter==="PENDING"&&row.status==="ASSIGNED")),[governanceInbox.requests,governanceInboxFilter]);
 const isBoardSecretary=moduleEnabled&&portal==="Documents Portal"&&activeAuthority==="Board Secretary";
 const canViewRegister=moduleEnabled&&portal==="Documents Portal"&&(isExecutiveDirector||isBoardSecretary);
 const canIssueDocuments=moduleEnabled&&availableEntries.length>0&&requestedHashType!=="DOCUMENT_REGISTER";
 useEffect(()=>{
  if(!canViewRegister)return;
  let active=true;
  listIssuedIrpaDocumentRegister().then(result=>{if(active){setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);setRegisterError("");}}).catch(err=>{if(active)setRegisterError(err?.message||"The Board Secretary register could not be loaded.");});
  return()=>{active=false;};
 },[canViewRegister]);
 useEffect(()=>{
  if(!canViewGovernanceInbox)return;
  let active=true;
  setGovernanceInboxBusy(true);
  listDocumentGovernanceInbox().then(result=>{if(active){setGovernanceInbox({requests:result.requests||[],notifications:result.notifications||[],summary:result.summary||{total:0,new:0,pending:0}});setGovernanceInboxError("");}}).catch(err=>{if(active)setGovernanceInboxError(err?.message||"The Document Governance inbox could not be loaded.");}).finally(()=>{if(active)setGovernanceInboxBusy(false);});
  return()=>{active=false;};
 },[canViewGovernanceInbox]);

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
   downloadIssuedPdf(pdfBytes,pending.result.reference);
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
 const refreshGovernanceInbox=async()=>{
  setGovernanceInboxBusy(true);setGovernanceInboxError("");
  try{const result=await listDocumentGovernanceInbox();setGovernanceInbox({requests:result.requests||[],notifications:result.notifications||[],summary:result.summary||{total:0,new:0,pending:0}});}
  catch(err){setGovernanceInboxError(err?.message||"The Document Governance inbox could not be refreshed.");}
  finally{setGovernanceInboxBusy(false);}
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
   const canaryDocumentId=new URLSearchParams(window.location.search).get("canaryDocumentId")||undefined;
   const result=await issueIrpaDocument(type,values,canaryDocumentId);
   const pending={result,spec,fields:{...values}};
   setPendingIssue(pending);
   await archivePending(pending);
  }catch(err){setError(err?.message||"Unable to issue the IRPA document.");setBusy(false);}
 };
 if(!moduleEnabled||(!canIssueDocuments&&!canViewRegister))return null;
 if(requestedHashType&&requestedHashType!=="DOCUMENT_REGISTER"&&IRPA_DOCUMENT_TYPES[requestedHashType]&&!availableEntries.some(([key])=>key===requestedHashType))return <section className="panel" role="alert"><h3>Document access not authorised</h3><p>Your current verified IRPA access authority does not permit issuing this document type. The direct link is valid, but access remains governed by the document type policy.</p></section>;
 const inboxPanel=canViewGovernanceInbox?<section className="panel" style={{marginBottom:14}} aria-labelledby="document-governance-inbox-title">
  <span className="eyebrow">DOCUMENT GOVERNANCE · PRIORITY INBOX</span>
  <h3 id="document-governance-inbox-title" style={{margin:"5px 0"}}>Requests Inbox</h3>
  <p className="panel-description">New requests awaiting assignment and pending requests assigned to you. Notifications are derived from the authoritative request status and audit history.</p>
  <div className="form-grid" style={{marginTop:12}}>
   <div className="auth-message"><strong>New requests</strong><p style={{fontSize:24,margin:"4px 0"}}>{governanceInbox.summary.new||0}</p><small>Awaiting assignment</small></div>
   <div className="auth-message"><strong>Pending requests</strong><p style={{fontSize:24,margin:"4px 0"}}>{governanceInbox.summary.pending||0}</p><small>Assigned and awaiting decision</small></div>
   <div className="auth-message"><strong>Inbox total</strong><p style={{fontSize:24,margin:"4px 0"}}>{governanceInbox.summary.total||0}</p><small>Requests requiring attention</small></div>
  </div>
  <div className="form-actions" style={{marginTop:12}}>
   <button type="button" className={governanceInboxFilter==="ALL"?"":"secondary-button"} onClick={()=>setGovernanceInboxFilter("ALL")}>All requests</button>
   <button type="button" className={governanceInboxFilter==="NEW"?"":"secondary-button"} onClick={()=>setGovernanceInboxFilter("NEW")}>New ({governanceInbox.summary.new||0})</button>
   <button type="button" className={governanceInboxFilter==="PENDING"?"":"secondary-button"} onClick={()=>setGovernanceInboxFilter("PENDING")}>Pending ({governanceInbox.summary.pending||0})</button>
   <button type="button" className="secondary-button" onClick={refreshGovernanceInbox} disabled={governanceInboxBusy}>{governanceInboxBusy?"Refreshing…":"Refresh inbox"}</button>
  </div>
  {governanceInboxError&&<div className="error-message action-feedback" role="alert">{governanceInboxError}</div>}
  <div style={{marginTop:12}}>
   <strong>Notifications</strong>
   {governanceInbox.notifications.length?governanceInbox.notifications.slice(0,8).map(note=><div className={note.kind==="EMERGENCY_APPEAL"?"error-message action-feedback":"auth-message"} key={note.id} role={note.kind==="EMERGENCY_APPEAL"?"alert":"status"} style={{marginTop:8}}><strong>{note.kind==="EMERGENCY_APPEAL"?"URGENT · ":""}{note.title}</strong><p style={{margin:"4px 0"}}>{note.message}</p><small>{note.createdAt?new Date(note.createdAt).toLocaleString("en-GB"):"Time not recorded"} · {note.status}</small></div>):<p className="muted">No new notifications. New requests and assigned work will appear here.</p>}
  </div>
  <div style={{marginTop:14}}>
   <strong>Request queue</strong>
   {filteredGovernanceRequests.length?<div style={{overflowX:"auto"}}><table><thead><tr><th>Request ID</th><th>Document type</th><th>Requester</th><th>Assigned to</th><th>Submitted</th><th>Status</th><th>Details</th></tr></thead><tbody>{filteredGovernanceRequests.map(row=><tr key={row.id}><td>{row.id}</td><td>{fieldLabel(row.type)}</td><td>{row.requesterUid||"—"}</td><td>{row.assigneeUid||"Awaiting assignment"}</td><td>{row.createdAt?new Date(row.createdAt).toLocaleDateString("en-GB"):"—"}</td><td>{row.status}</td><td><details><summary>View</summary><pre style={{whiteSpace:"pre-wrap",maxWidth:360,fontSize:12}}>{JSON.stringify(row.details||{},null,2)}</pre></details></td></tr>)}</tbody></table></div>:<p className="muted">{governanceInboxBusy?"Loading requests…":"No new or pending requests are awaiting your action. The inbox will populate when an authorised request is submitted or assigned. No request-entry form is shown in this inbox."}</p>}
  </div>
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
 return <>{inboxPanel}{registerPanel}{canIssueDocuments&&<section className="panel" style={{marginBottom:14}}>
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
