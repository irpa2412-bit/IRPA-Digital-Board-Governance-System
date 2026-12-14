import React,{useEffect,useMemo,useState}from"react";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,amountInWords,IRPA_REGISTRATION_NUMBER} from "./irpaDocumentTypes.mjs";
import {issueIrpaDocument,attachIssuedIrpaDocumentPdf,approveIssuedIrpaDocument,voidIssuedIrpaDocument,listIssuedIrpaDocumentRegister,getDocumentIssuanceModuleStatus} from "../firebase/documentLifecycle";
import {encodeQrMatrix} from "./qrCode.mjs";

const IRPA_LOGO_BASE64=[
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAA8BAMAAAAkp6FXAAAAMFBMVEX///////z9//77/fr29uPk5s3d0KbitlWsxK2Oro/DkTaN",
  "j2dilG1PfVg6bDkuRi2apgUyAAAElElEQVR42rWUXUwUVxzFz70zS9dF5M6CuFI/ZgeagIWw69aERCKLmuhDo1hsoqkm/eKh0TZp",
  "H/rx0IeW2pimJjZ9KbWWl6ZtCjbbmBqjoGitSXVxJ4LxIy47BERFGC4rypLdmduHWditlpcm/T/O/HLOuef+cwmy8+LR6W4pmP4y",
  "wZl3y2tGDGtn1gOAlP0v/2heatJ6D3DFihlxeeN1a3npVQOAnAW2qoMiOdPxMhTBL41Wv/NpJzn/WUNOQfqgAFXS6/3h0lBDqF4X",
  "X6/c5lGXd98DqAO4NsBSftaZ1OIHytqE9aE0Pv57szqXEHtvjw/+SaVDpm2apiketGHPX+3xawCI43BkA6baIq4xgUlwppBZn2tA",
  "FkVb9GwG+eB5tng/pOKinlj1nUP3L8dP2FN1syVTvVmHhmj7lcOAWvbKtT2p9pu7wgDcN03zj7mQGuRVEWD4vXPSRjmkPVgaAEk/",
  "HOzUsoC0QW+c7QXIZVU9J41jolclwvqqSC4NUAoAJFzr/RWAEm+xIjDkZgIB3GZ1A6pN4dTJewBJZbYc1h/a0DiAKLdIwLGoLOo3",
  "DWBdMaOuxWcGsuXZj3RscgD/Q2uFDrbDgI41dXXQwQBYZyWhOADrkSaA6e0JWZD3h9610ScBgI4MAWVgCIYggOdUayiOgycPZyI2",
  "QBgmCSsB5eCAEjRVVBJV1+Bt1GWV2NgExBunQWUA9FR68xUDTdOBkZrD21c93xEqpaCqbijj+20nMH0hDHxvXiC79iaEJUT7G9ga",
  "hmtnYK7qJdFeSAFUNXbVJEAB2Q8FSHfpcEKCAyAM9ECm6xcA6CLEy7K7lkIKAAihb7uxdOV3UVYPe1h3NwzfcNwdThGlAQDY3QYx",
  "+cU3JfDapIV4c1tdmS4oAgDyVp9NWtMjmeMJidGmY/MKQ0GFcQCg7eCxmH2kAlzxLplfe/VBk+V5pgoAJFWw4rR70/XEjrHF+pyC",
  "YYdYSa9Tilfzl2mtGZsgxHMh0R8mCRYBAPBL33bpwlbk2jzA4lhbmEwDgBBFHx0R4BUQeYDgLrJiaLsjsaxxHU8kWbPQ1ZxFPA3v",
  "WdeY000zSFRBJEaNHJCw9OBp8uo+AMBmjuEKS5+w80Ka/ZK0IlLQsI8DKOGFNBCwEvkPiKitx+qfWmqSHbO+RfZvI16Nlh1N5QEg",
  "Hp8YHwnWPD51rPvE46lKn3XmYr4CRj1rr9afzlSvD7mLB6Zq6xH9IZUDCIhI+mj5TDf3lJcv0ys2wrqgA/O3KSBgGi0I4nI3A9dK",
  "AJHILsz8IyM87nJaXsUXefyFAaDz7JMA7j67BqCapi0b2xXv6/I59z+XAQDuuzVHayx1JXqD8ycVMINU0geA3hmNX0zhKQsq7oIl",
  "fQBGB3v4fD95CqqB0qAfMCd7ANV4SgHTLxW+OXFy+ePuWzsL7s1J0DyAfOJu/dzvrwhSjc1/lPMAMFy/5RdD2iMouWT4x8Q4BAeD",
  "dyFg9zaDBkxlckGFZMoQpsHyDvcEcEqB6ByGQtgCQGZmNYDiPhL4t1OIjrT5cXGCy2afggWGgiggChSG/zr0qVj///wN1LPJQYF3",
  "0FsAAAAASUVORK5CYII="
].join("");
const mm=value=>value*72/25.4;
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
 const logoImage=await pdf.embedPng(Uint8Array.from(atob(IRPA_LOGO_BASE64),c=>c.charCodeAt(0)));
 page.drawImage(logoImage,{x:mm(25.4),y:mm(264.67),width:mm(22.47),height:mm(25.66)});
 page.drawText("Improvement of Rangeland in Pastoral Areas (IRPA)",{x:mm(51.06),y:mm(281),size:12,font:bold,color:ink});
 page.drawText("Sokoine Road, House No. 1, Longido, Arusha, Tanzania",{x:mm(51.06),y:mm(275),size:8.5,font:regular,color:muted});
 page.drawText("irpa.or.tz  |  info@irpa.or.tz  |  +255 784 777 760",{x:mm(51.06),y:mm(270),size:8.5,font:regular,color:muted});
 page.drawLine({start:{x:mm(25),y:mm(258)},end:{x:mm(185),y:mm(258)},thickness:.7,color:muted});
 page.drawImage(logoImage,{x:mm(63.72),y:mm(96.28),width:mm(82.55),height:mm(90.3),opacity:17/255});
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
 page.drawLine({start:{x:mm(25),y:mm(24)},end:{x:mm(185),y:mm(24)},thickness:.5,color:muted});
 page.drawText("Improvement of Rangeland in Pastoral Areas (IRPA)  |  irpa.or.tz  |  info@irpa.or.tz",{x:mm(25),y:mm(17),size:7.8,font:regular,color:muted});
 page.drawText(" +255 784 777 760  |  IRPA: ‘Pastoral Prosperity’",{x:mm(25),y:mm(12),size:7.8,font:regular,color:muted});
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
 const entries=useMemo(()=>Object.entries(IRPA_DOCUMENT_TYPES).filter(([,spec])=>portal==="Documents Portal"?["Documents Portal","All IRPA Profiles"].includes(spec.portal):!portal||spec.portal===portal),[portal]);
 const isExecutiveDirector=activeAuthority==="Executive Director";
 const profileRoles=[profile,employee].flatMap(p=>[p?.role,...(Array.isArray(p?.roles)?p.roles:[]),...(Array.isArray(p?.assignedRoles)?p.assignedRoles:[]),...(Array.isArray(p?.selectedRoles)?p.selectedRoles:[])]).filter(Boolean).map(role=>String(role).trim());
 const financeRoles=["Finance Personnel","Finance Manager","Accountant","Finance Officer","Executive Director","Director Finance & Administration","Director of Finance and Administration","Director Finance and Administration"];
 const procurementRoles=["Procurement Officer","Procurement Manager","Procurement Team Member","Executive Director"];
 const procurementApproverRoles=["Procurement Manager","Executive Director","Director Livestock","Livestock Director","Director Internal Oversight","Internal Oversight Director","Director Finance & Administration","Director Human Resources","Director Outreach","Director Community Development","Director Environment","Director Operations","Outreach Director","Community Development Director","Environment Director"];
 const isFinanceAuthority=financeRoles.includes(activeAuthority)||profileRoles.some(role=>financeRoles.includes(role))||[profile,employee].some(p=>["Finance & Administration","Finance and Administration"].includes(p?.department)&&["Finance Unit","Accounting Unit"].includes(p?.unit));
 const isProcurementAuthority=procurementRoles.includes(activeAuthority)||profileRoles.some(role=>procurementRoles.includes(role))||[profile,employee].some(p=>["Finance & Administration","Finance and Administration"].includes(p?.department)&&p?.unit==="Procurement Unit");
 const isProcurementApprover=procurementApproverRoles.includes(activeAuthority)||profileRoles.some(role=>procurementApproverRoles.includes(role));
 const availableEntries=entries.filter(([,spec])=>spec.issueScope==="ALL_IRPA_USERS"||isExecutiveDirector||(spec.issueScope==="FINANCE"&&isFinanceAuthority)||(spec.issueScope==="PROCUREMENT"&&isProcurementAuthority)||(spec.issueScope==="PROCUREMENT_APPROVER"&&isProcurementApprover));
 const [type,setType]=useState(availableEntries[0]?.[0]||"");
 const spec=IRPA_DOCUMENT_TYPES[type]||availableEntries[0]?.[1];
 const [values,setValues]=useState(()=>initialFields(spec||{fields:[]}));
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[issued,setIssued]=useState(null),[pendingIssue,setPendingIssue]=useState(null);
 const [moduleEnabled,setModuleEnabled]=useState(false);
 useEffect(()=>{
  let active=true;
  getDocumentIssuanceModuleStatus().then(enabled=>{if(active)setModuleEnabled(enabled)}).catch(()=>{if(active)setModuleEnabled(false)});
  return()=>{active=false;};
 },[]);

 const [voidReason,setVoidReason]=useState("");
 const [registerRows,setRegisterRows]=useState([]);
 const [registerSummary,setRegisterSummary]=useState(null);
 const [registerBusy,setRegisterBusy]=useState(false);
 const [registerActionBusy,setRegisterActionBusy]=useState("");
 const [registerError,setRegisterError]=useState("");
 const isBoardSecretary=moduleEnabled&&portal==="Documents Portal"&&activeAuthority==="Board Secretary";
 const canViewRegister=moduleEnabled&&portal==="Documents Portal"&&(isExecutiveDirector||isBoardSecretary);
 const canIssueDocuments=moduleEnabled&&availableEntries.length>0;
 useEffect(()=>{
  if(!canViewRegister)return;
  let active=true;
  listIssuedIrpaDocumentRegister().then(result=>{if(active){setRegisterRows(result.documents||[]);setRegisterSummary(result.summary||null);setRegisterError("");}}).catch(err=>{if(active)setRegisterError(err?.message||"The Board Secretary register could not be loaded.");});
  return()=>{active=false;};
 },[canViewRegister]);

 useEffect(()=>{if(availableEntries.length&&!availableEntries.some(([key])=>key===type)){const next=availableEntries[0][0];setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setPendingIssue(null);}},[activeAuthority,portal]);
 const updateType=next=>{setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setMessage("");setError("");};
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
   const result=await issueIrpaDocument(type,values);
   const pending={result,spec,fields:{...values}};
   setPendingIssue(pending);
   await archivePending(pending);
  }catch(err){setError(err?.message||"Unable to issue the IRPA document.");setBusy(false);}
 };
 if(!moduleEnabled||(!canIssueDocuments&&!canViewRegister))return null;
 const registerPanel=canViewRegister?<section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">{isBoardSecretary?"BOARD SECRETARY · GOVERNANCE REGISTER":"EXECUTIVE DIRECTOR · ISSUED DOCUMENT CONTROL"}</span>
  <h3 style={{margin:"5px 0"}}>IRPA Issued Document Register</h3>
  <p className="panel-description">{isBoardSecretary?"Read-only register and report. The Gateway returns only document reference, type, issue date, amount, currency and status fields.":"Review issued records, approve completed PDFs, or void a record with a reason. All actions are checked and audited by the Gateway."}</p>
  <div className="form-actions"><button type="button" onClick={refreshRegister} disabled={registerBusy}>{registerBusy?"Refreshing…":"Refresh register"}</button><button type="button" onClick={exportRegister} disabled={!registerRows.length}>Export CSV report</button></div>
  {isExecutiveDirector&&<div className="form-field"><label>Reason for voiding a selected record</label><input value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Required for a void action" /></div>}
  {registerError&&<div className="error-message action-feedback" role="alert">{registerError}</div>}
  {registerSummary&&<p role="status">Records: {registerSummary.total||0} · {Object.entries(registerSummary.byStatus||{}).map(([status,count])=>status+" "+count).join(" · ")}</p>}
  <div style={{overflowX:"auto"}}><table><thead><tr><th>Reference</th><th>Type</th><th>Issued</th><th>Amount</th><th>Status</th><th>Approval</th>{isExecutiveDirector&&<th>Actions</th>}</tr></thead><tbody>{registerRows.map(row=><tr key={row.reference}><td>{row.reference}</td><td>{fieldLabel(row.documentType)}</td><td>{row.issuedAt?new Date(row.issuedAt).toLocaleDateString("en-GB"):"—"}</td><td>{row.amount===null?"—":String(row.amount)+" "+(row.currency||"")}</td><td>{row.status||"—"}</td><td>{row.approvalStatus||"—"}</td>{isExecutiveDirector&&<td><div className="form-actions"><button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||row.approvalStatus==="APPROVED"} onClick={()=>approveRegisterRow(row)}>{registerActionBusy===row.documentId?"Saving…":"Approve"}</button><button type="button" disabled={Boolean(registerActionBusy)||row.status==="VOID"||!voidReason.trim()} onClick={()=>voidRegisterRow(row)}>Void</button></div></td>}</tr>)}</tbody></table></div>
  {!registerRows.length&&!registerError&&<p>No issued IRPA documents are recorded yet.</p>}
 </section>:null;
 return <><section className="panel" style={{marginBottom:14}}>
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
   <div className="form-actions"><button type="submit" disabled={busy||!type||Boolean(pendingIssue)}>{busy?"Issuing…":"Issue document and generate PDF"}</button></div>
  </form>
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {pendingIssue&&<div className="auth-message" style={{marginTop:10}}><strong>PDF archive pending</strong><p>Reference: {pendingIssue.result.reference}. The number is reserved and the record is not marked issued until the PDF is archived.</p><button type="button" disabled={busy} onClick={()=>archivePending(pendingIssue)}>{busy?"Archiving…":"Retry PDF archive"}</button></div>}
  {issued&&<div className="auth-message" style={{marginTop:10}}><strong>Issued record</strong><p>Reference: {issued.reference}</p><p>Status: {issued.status}</p><p>Verification URL: {issued.verificationUrl}</p><p>Approval: {issued.approvalStatus||"PENDING"}</p>{issued.status!=="VOID"&&<div className="form-actions"><button type="button" disabled={busy||issued.approvalStatus==="APPROVED"} onClick={approveIssued}>{busy?"Saving…":"Approve document"}</button><input aria-label="Reason for voiding document" value={voidReason} onChange={event=>setVoidReason(event.target.value)} placeholder="Reason required to void" /><button type="button" disabled={busy||!voidReason.trim()} onClick={voidIssued}>Void document</button></div>}</div>}
 </section>{registerPanel&&<>{registerPanel}</>}</>;
}
