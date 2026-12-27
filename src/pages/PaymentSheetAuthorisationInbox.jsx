import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:1100,boxSizing:"border-box",margin:"14px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:7,background:"var(--surface)",color:"var(--text)"};

export default function PaymentSheetAuthorisationInbox(){
 const [available,setAvailable]=useState(false),[authority,setAuthority]=useState(null),[tasks,setTasks]=useState([]),[availabilityReason,setAvailabilityReason]=useState("Sign in to check whether you have Payment Sheet authorisation tasks.");
 const [decisions,setDecisions]=useState({}),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");setMessage("");
  try{
   const user=auth.currentUser;
   if(!user)throw new Error("Sign in to check pending Payment Sheet authorisations.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const response=await fetch(gateway+"/api/payment-sheets/authorisation-tasks",{
    headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json"},
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(response.status===403){setAvailable(false);setAuthority(null);setTasks([]);setAvailabilityReason("No authorisation items are assigned to this account: only the current Executive Director or an active ED delegate can decide signed Payment Sheet rows.");return;}
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Pending Payment Sheet authorisations are unavailable.");
   setAvailable(true);setAvailabilityReason("");setAuthority(data.authority||null);setTasks(Array.isArray(data.tasks)?data.tasks:[]);
   setDecisions(old=>{
    const next={};
    for(const task of data.tasks||[]){
     next[task.id]={};
     for(const row of task.rows||[])next[task.id][row.signerId]=old[task.id]?.[row.signerId]||{decision:"",reason:""};
    }
    return next;
   });
  }catch(e){const reason=e?.message||"Unable to retrieve Payment Sheet authorisations.";setAvailable(false);setAuthority(null);setTasks([]);setAvailabilityReason("No authorisation items are shown: "+reason);setError(reason);}
  finally{setLoading(false);}
 },[gateway]);
 useEffect(()=>{const unsubscribe=onAuthStateChanged(auth,()=>{void refresh();});return unsubscribe;},[refresh]);
 const update=(sheetId,signerId,field,value)=>setDecisions(old=>({
  ...old,[sheetId]:{...(old[sheetId]||{}),[signerId]:{...(old[sheetId]?.[signerId]||{decision:"",reason:""}),[field]:value}}
 }));
 const submit=async task=>{
  setError("");setMessage("");
  const selected=(task.rows||[]).map(row=>({signerId:row.signerId,...(decisions[task.id]?.[row.signerId]||{})})).filter(row=>row.decision);
  if(!selected.length){setError("Select AUTHORISED or REJECTED for at least one signed row.");return;}
  if(selected.some(row=>row.decision==="REJECTED"&&!String(row.reason||"").trim())){setError("Every rejected row requires a reason.");return;}
  setBusyId(task.id);
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before submitting authorisation.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(task.id)+"/authorisation",{
    method:"POST",headers:{Authorization:"Bearer "+await user.getIdToken(true),"content-type":"application/json",Accept:"application/json"},
    credentials:"omit",cache:"no-store",body:JSON.stringify({decisions:selected.map(row=>({signerId:row.signerId,decision:row.decision,reason:row.reason||""}))})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The authorisation decision was not accepted.");
   setMessage("The selected signer-row decisions were recorded.");
   await refresh();
  }catch(e){setError(e?.message||"The authorisation decision failed.");}
  finally{setBusyId("");}
 };
 return <section style={panel} data-testid="payment-sheet-authorisation-pane" data-payment-sheet-authorisation-inbox="true" aria-label="Payment Sheet authorisation pane">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
   <div><span className="eyebrow">PAYMENT SHEET</span><h2 style={{margin:"4px 0"}}>Pending signer-row authorisations</h2>
    {authority&&<p style={{margin:"4px 0",opacity:.8}}>Verified authority: <strong>{authority.role}</strong> · {authority.capacity}</p>}
   </div>
   <button type="button" style={button} onClick={()=>void refresh()} disabled={loading||Boolean(busyId)}>Refresh</button>
  </div>
  {loading&&<p role="status">Checking pending authorisations…</p>}
  {error&&<p role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {!loading&&!available&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">{availabilityReason}</p>}
  {!loading&&available&&tasks.length===0&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">No signed signer rows are currently awaiting your decision. This authorisation pane remains open; refresh to check again.</p>}
  {tasks.map(task=><article key={task.id} style={{marginTop:14,padding:12,border:"1px solid var(--border)",borderRadius:9,background:"var(--surface)"}}>
   <h3 style={{margin:"0 0 4px"}}>{task.title}</h3>
   <p style={{margin:"0 0 10px",opacity:.78}}>{task.period} · Reference {task.id} · {task.status}</p>
   <div style={{display:"grid",gap:10}}>
    {task.rows.map(row=>{
     const value=decisions[task.id]?.[row.signerId]||{decision:"",reason:""};
     return <div key={row.signerId} style={{padding:10,border:"1px solid var(--border)",borderRadius:8}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
       <strong>{row.signerName}</strong>
       <span>{row.currency||"TZS"} {Number(row.amount||0).toLocaleString("en-TZ")} · Signed {row.signedAt?new Date(row.signedAt).toLocaleString("en-GB"):"—"}</span>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"minmax(190px,.45fr) minmax(220px,1fr)",gap:9,marginTop:9}}>
       <label>Decision
        <select aria-label={"Decision for "+row.signerName} style={input} value={value.decision} onChange={event=>update(task.id,row.signerId,"decision",event.target.value)}>
         <option value="">Select decision</option><option value="AUTHORISED">AUTHORISE</option><option value="REJECTED">REJECT</option>
        </select>
       </label>
       {value.decision==="REJECTED"&&<label>Reason for rejection
        <textarea aria-label={"Rejection reason for "+row.signerName} style={{...input,minHeight:42,resize:"vertical"}} value={value.reason} onChange={event=>update(task.id,row.signerId,"reason",event.target.value)} maxLength={2000}/>
       </label>}
      </div>
     </div>;
    })}
   </div>
   <div style={{display:"flex",justifyContent:"flex-end",marginTop:10}}>
    <button type="button" style={button} onClick={()=>void submit(task)} disabled={loading||busyId===task.id||Boolean(busyId)}>{busyId===task.id?"Recording…":"Submit selected decisions"}</button>
   </div>
  </article>)}
 </section>;
}
