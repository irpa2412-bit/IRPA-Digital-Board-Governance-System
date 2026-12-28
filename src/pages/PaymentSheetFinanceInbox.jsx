import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

export default function PaymentSheetFinanceInbox(){
 const [tasks,setTasks]=useState([]),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const user=auth.currentUser;if(!user){setTasks([]);return;}
   if(!gateway)throw new Error("The secure Payment Sheet Gateway is unavailable.");
   const response=await fetch(gateway+"/api/payment-sheets/finance-tasks",{headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Finance Payment Sheet inbox is unavailable.");
   setTasks(Array.isArray(data.tasks)?data.tasks:[]);
  }catch(e){setError(e?.message||"Unable to load authorised Payment Sheets.");}
  finally{setLoading(false);}
 },[gateway]);
 useEffect(()=>{load();},[load]);
 const downloadCompiled=async id=>{
  setBusyId(id);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before retrieving the compiled Finance archive.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/finance-compiled.pdf",{headers:{Authorization:"Bearer "+await user.getIdToken(true)},credentials:"omit",cache:"no-store"});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Final compiled pages are not yet available or access was denied.");}
   const blob=await response.blob(),url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download="IRPA-Payment-Sheet-Compiled-Authorised-"+id+".pdf";document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
   setMessage("Final compiled authorised pages downloaded from the Finance portal archive.");
  }catch(e){setError(e?.message||"Compiled authorised pages retrieval failed.");}
  finally{setBusyId("");}
 };
 const download=async id=>{
  setBusyId(id);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before retrieving the Finance document.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/finance.pdf",{headers:{Authorization:"Bearer "+await user.getIdToken(true)},credentials:"omit",cache:"no-store"});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Finance PDF retrieval was denied.");}
   const blob=await response.blob(),url=URL.createObjectURL(blob),anchor=document.createElement("a");
   anchor.href=url;anchor.download="IRPA-Payment-Sheet-"+id+".pdf";document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
   setMessage("Authorised Payment Sheet downloaded.");
  }catch(e){setError(e?.message||"Finance PDF retrieval failed.");}
  finally{setBusyId("");}
 };
 return <section className="panel" data-payment-sheet-finance-inbox="true" aria-label="Authorised Payment Sheets for Finance">
  <div className="panel-header"><div><span className="eyebrow">SIGNATURE PORTAL → FINANCE</span><h2>Authorised Payment Sheets · Finance archive</h2><p className="panel-description">Gateway-verified records are available only to the active Finance attendant assigned by UID. Final compiled pages include authorised rows only; rejected rows are listed separately and returned to the document owner. This portal does not mark payments as paid or execute payments.</p></div><button type="button" className="secondary-button" disabled={loading} onClick={load}>{loading?"Refreshing…":"Refresh"}</button></div>
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  <div className="table-wrapper"><table><thead><tr><th>Payment Sheet</th><th>Period</th><th>Authorised rows</th><th>Rejected rows</th><th>Total authorised</th><th>Documents</th></tr></thead><tbody>
   {loading?<tr><td colSpan="6">Loading Finance Payment Sheets…</td></tr>:tasks.length?tasks.map(task=><tr key={task.id}><td><strong>{task.title||"Payment Sheet"}</strong><div className="table-subtext">{task.id}</div><span className="status-badge">{task.status}</span></td><td>{task.period||"—"}</td><td>{task.authorisedRows}</td><td>{task.rejectedRows||0}</td><td>{Number(task.totalAuthorisedAmount||0).toLocaleString("en-TZ",{minimumFractionDigits:2,maximumFractionDigits:2})} {task.currency||"TZS"}</td><td><div style={{display:"grid",gap:6}}><button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={()=>download(task.id)}>{busyId===task.id?"Preparing PDF…":"Download Finance PDF"}</button>{task.compiledSheetAvailable&&<button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={()=>downloadCompiled(task.id)}>{busyId===task.id?"Preparing compiled pages…":"Download final compiled authorised pages"}</button>}</div></td></tr>):<tr><td colSpan="6">No authorised Payment Sheets are currently assigned to the Finance attendant.</td></tr>}
  </tbody></table></div>
 </section>;
}
