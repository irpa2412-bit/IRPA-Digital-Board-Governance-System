import React,{useCallback,useEffect,useRef,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {buildPaymentRequesterRouteUrl} from "../utils/signature/paymentSheetRoute.mjs";

const panel={width:"calc(100% - 24px)",maxWidth:1100,boxSizing:"border-box",margin:"14px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"9px 13px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};

export default function PaymentSheetRequesterInbox(){
 const [tasks,setTasks]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState(""),[busySigner,setBusySigner]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const sequence=useRef(0);
 const refresh=useCallback(async()=>{
  const currentSequence=++sequence.current;
  setLoading(true);setError("");setMessage("");
  try{
   const current=auth.currentUser;
   if(!current)throw new Error("Sign in to view Payment Sheets returned to your requester register.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const response=await fetch(gateway+"/api/payment-sheets/requester-tasks",{
    headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Payment Sheet requester inbox is unavailable.");
   if(currentSequence!==sequence.current)return;
   setTasks(Array.isArray(data.tasks)?data.tasks:[]);
  }catch(e){
   if(currentSequence!==sequence.current)return;
   setTasks([]);setError(e?.message||"The requester inbox could not be loaded.");
  }finally{
   if(currentSequence===sequence.current)setLoading(false);
  }
 },[gateway]);
 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,user=>{
   if(user)void refresh();
   else{sequence.current++;setTasks([]);setError("Sign in to view Payment Sheets returned to your requester register.");setLoading(false);}
  });
  return()=>{unsubscribe();sequence.current++;};
 },[refresh]);
 const retryNotice=async(task,row)=>{
  setError("");setMessage("");setBusySigner(task.id+":"+row.signerId);
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the Payment Sheet requester.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(task.id)+"/requester-notices/"+encodeURIComponent(row.signerId)+"/retry",{
    method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The requester return email could not be resent.");
   await refresh();
   setMessage("The requester return email was accepted for "+row.signerName+".");
  }catch(e){setError(e?.message||"The requester return email could not be resent.");}
  finally{setBusySigner("");}
 };
 const openRegister=task=>{window.location.assign(buildPaymentRequesterRouteUrl(task.id));};
 return <section className="payment-sheet-requester-inbox" style={panel} aria-label="Payment Sheet requester inbox" data-payment-sheet-requester-inbox="true">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
 fix/viewport-and-gateway-safe-noop-20270101
   <div><span className="eyebrow">PAYMENT SHEET · REQUESTER RETURN</span><h2 style={{margin:"4px 0",color:"#ffffff"}}>Returned signed Payment Sheets</h2><p style={{margin:"4px 0",opacity:.8}}>Signed payee rows are listed here even when the return email is delayed or not accepted by the mail service.</p></div>

   <div><span className="eyebrow">PAYMENT SHEET · REQUESTER RETURN</span><h2 className="payment-sheet-requester-inbox-heading" style={{margin:"4px 0",color:"inherit"}}>Returned signed Payment Sheets</h2><p style={{margin:"4px 0",opacity:.8}}>Signed payee rows are listed here even when the return email is delayed or not accepted by the mail service.</p></div>
 main
   <button type="button" style={button} onClick={()=>void refresh()} disabled={loading||Boolean(busySigner)}>Refresh inbox</button>
  </div>
  {loading&&<p role="status">Checking signed Payment Sheets returned to this requester…</p>}
  {error&&<p role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {!loading&&!error&&tasks.length===0&&<p role="status">No signed payee rows are currently awaiting or recorded in this requester register. This inbox is independent of email delivery; refresh after a payee signs.</p>}
  {tasks.map(task=><article key={task.id} style={{marginTop:12,padding:12,border:"1px solid var(--border)",borderRadius:9,background:"var(--surface)"}}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10,flexWrap:"wrap"}}>
    <div><h3 style={{margin:"0 0 4px"}}>{task.title}</h3><p style={{margin:0,opacity:.78}}>{task.period} · Reference {task.id} · {task.status}</p></div>
    <button type="button" style={button} onClick={()=>openRegister(task)}>Open requester register</button>
   </div>
   <p style={{margin:"9px 0 6px"}}><strong>Authoriser:</strong> {task.authoriserStatus==="ASSIGNED"?task.authoriserEmail:"Not yet selected"} · <strong>Signed rows awaiting decision:</strong> {task.pendingAuthorisationRows}</p>
   {task.authoriserLinkDeliveryStatus==="SENT"
    ? <p role="status" style={{margin:"4px 0 8px"}}>Sent to the selected authoriser. The approver must sign in and complete the confidential access declaration before reviewing.</p>
    : task.authoriserStatus==="ASSIGNED"
     ? <p role="note" style={{margin:"4px 0 8px"}}>Selected authoriser: {task.authoriserEmail}. Requester action required: open the requester register and explicitly choose SEND FOR AUTHORIZATION. The approver has not been emailed yet.</p>
     : <p role="note" style={{margin:"4px 0 8px"}}>Requester action required: select the current Executive Director or an active ED delegate, then explicitly send the sheet for authorisation. The system does not select or email an approver before that requester action.</p>}
   <div style={{display:"grid",gap:7}}>
    {task.rows.map(row=><div key={row.signerId} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap",padding:"8px 0",borderTop:"1px solid var(--border)"}}>
     <div><strong>{row.signerName}</strong><p style={{margin:"2px 0",fontSize:12,opacity:.8}}>{row.status} · {row.signedAt?new Date(row.signedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"}):"Signed time unavailable"} · Return email: {row.requesterNoticeStatus}</p></div>
     {row.canRetryRequesterNotice&&<button type="button" style={{...button,background:"#4b5563"}} disabled={busySigner===task.id+":"+row.signerId||Boolean(busySigner)} onClick={()=>void retryNotice(task,row)}>{busySigner===task.id+":"+row.signerId?"Resending…":"Resend requester return email"}</button>}
    </div>)}
   </div>
  </article>)}
 </section>;
}
