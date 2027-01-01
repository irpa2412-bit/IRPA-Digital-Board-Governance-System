import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {onAuthStateChanged} from "firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {navigateWorkflow} from "../firebase/workflowLinks";

function money(value,currency){
 const amount=Number(value||0);
 return amount.toLocaleString("en-TZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" "+String(currency||"TZS");
}
function handoffLabel(status){
 if(status==="READY_FOR_PAYMENT")return "READY FOR PAYMENT";
 if(status==="PARTIALLY_READY")return "PARTIALLY READY";
 if(status==="AWAITING_MOBILE_VERIFICATION")return "AWAITING MOBILE VERIFICATION";
 if(status==="BLOCKED_IDENTITY_REFERENCE")return "BLOCKED — IDENTITY REFERENCE REQUIRED";
 return String(status||"ROUTING CHECK");
}
function identityReferenceLabel(reason){
 if(reason==="REQUESTER_IDENTITY_REFERENCE_MISSING")return "Requester name, official title or register reference is missing.";
 if(reason==="REQUESTER_SIGNATURE_REFERENCE_INVALID")return "Requester saved signature is missing or failed integrity verification.";
 if(reason==="AUTHORISER_IDENTITY_REFERENCE_MISSING")return "Authoriser name, official title or Signature Profile reference is missing.";
 if(reason==="AUTHORISER_SIGNATURE_REFERENCE_INVALID")return "Authoriser saved signature is missing or failed integrity verification.";
 return "Requester or authoriser identity/signature evidence is incomplete; payment is held.";
}
export default function PaymentSheetFinanceInbox(){
 const [tasks,setTasks]=useState([]),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/, "");
 const load=useCallback(async({silent=false}={})=>{
  if(!silent)setLoading(true);
  setError("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Firebase sign-in is not ready. Wait for your IRPA account session to load, then refresh.");
   if(!gateway)throw new Error("The secure Payment Sheet Gateway is unavailable.");
   const request=async token=>fetch(gateway+"/api/payment-sheets/finance-tasks",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   let response=await request(await user.getIdToken());
   if(response.status===401)response=await request(await user.getIdToken(true));
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Finance Payment Sheet inbox is unavailable.");
   setTasks(Array.isArray(data.tasks)?data.tasks:[]);
  }catch(e){setError(e?.code==="auth/network-request-failed"?"Firebase could not reach the Authentication service to restore or refresh this session. Check the device connection, allow access to identitytoolkit.googleapis.com and securetoken.googleapis.com, then retry. The Finance assignment list has not been verified.":e?.message||"Unable to load authorised Payment Sheets.");}
  finally{if(!silent)setLoading(false);}
 },[gateway]);
 useEffect(()=>{
  let active=true,authenticated=false;
  const refresh=()=>{if(active&&authenticated&&document.visibilityState==="visible")void load({silent:true});};
  const unsubscribe=onAuthStateChanged(auth,user=>{
   if(!active)return;
   authenticated=Boolean(user);
   if(user)void load();
   else{setTasks([]);setLoading(false);setError("Sign in to the IRPA account authorised for Finance. The inbox has not been checked, so an empty list must not be treated as confirmation that no payments are assigned.");}
  },error=>{if(active){setTasks([]);setLoading(false);setError(error?.message||"Firebase could not restore the signed-in account. Check the network and sign in again.");}});
  const timer=window.setInterval(refresh,15000);
  window.addEventListener("focus",refresh);
  document.addEventListener("visibilitychange",refresh);
  return()=>{active=false;unsubscribe();window.clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
 },[load]);
 const downloadArchive=async(task,row)=>{
  const key=task.id+"::"+row.signerId;setBusyId(key);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before retrieving the signed Finance archive.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(task.id)+"/finance-archive/"+encodeURIComponent(row.signerId)+".pdf",{headers:{Authorization:"Bearer "+await user.getIdToken(true)},credentials:"omit",cache:"no-store"});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Signed Finance archive retrieval was denied.");}
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=="%PDF-")throw new Error("The Finance archive did not return a valid PDF.");
   const digest=await window.crypto.subtle.digest("SHA-256",bytes),actual=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
   const supplied=String(response.headers.get("x-document-sha256")||"").toLowerCase(),expected=String(row.archiveHash||"").toLowerCase();
   if(!/^[a-f0-9]{64}$/.test(expected)||actual!==expected||supplied!==expected)throw new Error("The retrieved signed PDF does not match the Finance archive SHA-256. The file was not downloaded.");
   const blob=new Blob([bytes],{type:"application/pdf"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download="IRPA-Authorised-Signed-Payment-Row-"+row.signerId+".pdf";document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMessage("Exact signed PDF retrieved from the verified Finance archive. SHA-256 matched the archived record; the read was audited.");
   await load({silent:true});
  }catch(e){setError(e?.message||"Signed Finance archive retrieval failed.");}
  finally{setBusyId("");}
 };
 const download=async id=>{
  setBusyId(id);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before retrieving the Finance document.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/finance.pdf",{headers:{Authorization:"Bearer "+await user.getIdToken(true)},credentials:"omit",cache:"no-store"});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Finance PDF retrieval was denied.");}
   const blob=await response.blob(),url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download="IRPA-Authorised-Payment-Sheet-"+id+".pdf";document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
   setMessage("Gateway-verified authorised Payment Sheet downloaded. The document does not post or execute a payment.");
   await load({silent:true});
  }catch(e){setError(e?.message||"Finance PDF retrieval failed.");}
  finally{setBusyId("");}
 };
 return <section className="panel" data-irpa-no-collapse data-payment-sheet-finance-inbox="true" aria-label="Authorised Payment Sheets for Finance">
  <div className="panel-header"><div><span className="eyebrow">SIGNATURE PORTAL → FINANCE</span><h2>Authorised Payment Sheets</h2><p className="panel-description">Gateway-verified, authorised payee rows routed to the registered Finance office. The PDF is generated from current signed and authorised records.</p><p className="panel-description">Each authorised payee row is tracked independently. Mobile-money rows remain held until the payer verifies the registered name and number.</p></div><button type="button" className="secondary-button" disabled={loading} onClick={()=>load()}>{loading?"Refreshing…":"Refresh"}</button></div>
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  <div className="table-wrapper"><table><thead><tr><th>Payment Sheet</th><th>Period</th><th>Authorised / ready rows</th><th>Authorised amount</th><th>Ready amount</th><th>Finance handoff</th><th>Document</th><th>Central Authorization</th><th>Signed archive copies</th></tr></thead><tbody>
   {loading?<tr><td colSpan="9">Loading Finance Payment Sheets…</td></tr>:error&&!tasks.length?<tr><td colSpan="9">Inbox unavailable — resolve the authentication or Gateway error above before treating this register as empty.</td></tr>:tasks.length?tasks.map(task=><tr key={task.id}><td><strong>{task.title||"Payment Sheet"}</strong><div className="table-subtext">{task.id}</div><span className="status-badge">{task.status}</span></td><td>{task.period||"—"}</td><td><strong>{Number(task.readyRows||0)} / {Number(task.authorisedRows||0)}</strong><div className="table-subtext">{task.identityReferenceComplete===false?identityReferenceLabel(task.identityReferenceBlockReason):`${Number(task.awaitingMobileVerificationRows||0)} awaiting mobile verification`}</div></td><td>{money(task.totalAuthorisedAmount,task.currency)}</td><td>{money(task.totalReadyAmount,task.currency)}</td><td><span className="status-badge">{handoffLabel(task.financeHandoffStatus||task.handoffStatus)}</span><div className="table-subtext">{task.identityReferenceComplete===false?"No payment action is allowed until the audit references are restored.":`${task.destinationOffice||"Finance"} · ${task.destinationQueue||"AUTHORISED_PAYMENT_SHEETS"}`}</div></td><td><button type="button" className="secondary-button" disabled={Boolean(busyId)||Number(task.readyRows||0)===0} onClick={()=>download(task.id)}>{busyId===task.id?"Preparing PDF…":Number(task.readyRows||0)===0?"Awaiting verification":"Download authorised PDF"}</button></td><td><button type="button" className="secondary-button" onClick={()=>navigateWorkflow("Authorization & Approvals",{sourcePortal:"Finance Portal — Confidential Payment Sheets",sourceRecordType:"Finance",sourceRecordId:task.id,sourceRecordReference:task.reference||task.id,sourceTitle:task.title||"Confidential Payment Sheet",requestCategory:"Payment / Expense Authorization"})}>Open authorization</button></td><td>{Array.isArray(task.archivedRows)&&task.archivedRows.length?task.archivedRows.map(row=><div key={row.signerId} style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:6}}><span className="table-subtext">{row.signerId} · {row.financeHandoffStatus||"ARCHIVED"}</span><button type="button" className="secondary-button" disabled={Boolean(busyId)||!row.archiveHash} onClick={()=>downloadArchive(task,row)}>{busyId===task.id+"::"+row.signerId?"Verifying…":"Download signed archive"}</button></div>):"No verified archive copies"}</td></tr>):<tr><td colSpan="9">No authorised Payment Sheets are currently assigned to the Finance office.</td></tr>}
  </tbody></table></div>
 </section>;
}
