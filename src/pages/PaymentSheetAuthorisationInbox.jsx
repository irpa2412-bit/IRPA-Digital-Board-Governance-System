import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";

const panel={width:"calc(100% - 24px)",maxWidth:1100,boxSizing:"border-box",margin:"14px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:7,background:"var(--surface)",color:"var(--text)"};
const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
const money=value=>Number(value||0).toLocaleString("en-TZ",{minimumFractionDigits:2,maximumFractionDigits:2});

export default function PaymentSheetAuthorisationInbox(){
 const [available,setAvailable]=useState(false),[authority,setAuthority]=useState(null),[tasks,setTasks]=useState([]),[availabilityReason,setAvailabilityReason]=useState("Sign in to check whether you have Payment Sheet authorisation tasks.");
 const [overview,setOverview]=useState(null),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [rejectionReasons,setRejectionReasons]=useState({}),[signatureRow,setSignatureRow]=useState(null),[showSignaturePad,setShowSignaturePad]=useState(false),[financeAttendants,setFinanceAttendants]=useState([]),[financeAttendantUid,setFinanceAttendantUid]=useState(""),[financeAttendantBusy,setFinanceAttendantBusy]=useState(false),[financeAttendantMessage,setFinanceAttendantMessage]=useState("");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");setMessage("");
  try{
   const user=auth.currentUser;
   if(!user)throw new Error("Sign in to check pending Payment Sheet authorisations.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify the registered email address before authorising Payment Sheets.");
   const response=await fetch(gateway+"/api/payment-sheets/authorisation-tasks",{headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(response.status===403){setAvailable(false);setAuthority(null);setTasks([]);setOverview(null);setAvailabilityReason("No authorisation items are assigned to this account: only the current Executive Director or an active ED delegate can decide signed Payment Sheet rows.");return;}
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Pending Payment Sheet authorisations are unavailable.");
   setAvailable(true);setAvailabilityReason("");setAuthority(data.authority||null);setTasks(Array.isArray(data.tasks)?data.tasks:[]);
  }catch(e){const reason=e?.message||"Unable to retrieve Payment Sheet authorisations.";setAvailable(false);setAuthority(null);setTasks([]);setOverview(null);setAvailabilityReason("No authorisation items are shown: "+reason);setError(reason);}
  finally{setLoading(false);}
 },[]);
 useEffect(()=>{const unsubscribe=onAuthStateChanged(auth,()=>{void refresh();});return unsubscribe;},[refresh]);
 const openTask=async id=>{
  setError("");setMessage("");setOverview(null);
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before opening authorisation details.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify the registered email address before reviewing signed rows.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/authorisation",{headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway could not verify this assigned authorisation.");
   setOverview(data);setFinanceAttendantUid(String(data.financeAttendantUid||""));setFinanceAttendantMessage("");
   if(authority?.role==="Executive Director"){
    const listResponse=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/finance-attendants",{headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
    const listData=await listResponse.json().catch(()=>({}));
    if(!listResponse.ok||listData.ok!==true)throw new Error(listData.error||"The active Finance attendant register list is unavailable to the Executive Director.");
    setFinanceAttendants(Array.isArray(listData.attendants)?listData.attendants:[]);
   }else setFinanceAttendants([]);
  }catch(e){setError(e?.message||"Unable to open the authorisation details.");}
 };
 const assignFinanceAttendant=async()=>{
  if(!overview||!financeAttendantUid||!financeAttendants.some(item=>item.uid===financeAttendantUid)){setError("Select an active Finance attendant from the register.");return;}
  setFinanceAttendantBusy(true);setError("");setFinanceAttendantMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before assigning the Finance attendant.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify the Executive Director email before assigning the Finance attendant.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(overview.id)+"/finance-attendant",{method:"POST",headers:{Authorization:"Bearer "+await user.getIdToken(true),"content-type":"application/json",Accept:"application/json"},credentials:"omit",cache:"no-store",body:JSON.stringify({financeAttendantUid})});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The Finance attendant assignment failed.");
   setOverview(previous=>({...previous,financeAttendantUid:data.financeAttendant?.uid||financeAttendantUid,financeAttendant:data.financeAttendant||null}));
   setFinanceAttendantMessage("Finance attendant assignment recorded and active register role revalidated.");
  }catch(e){setError(e?.message||"The Finance attendant assignment failed.");}
  finally{setFinanceAttendantBusy(false);}
 };
 const decide=async(signatureValue)=>{
  const pending=signatureRow;if(!pending||!overview)return;
  const reason=String(rejectionReasons[pending.row.signerId]||"").trim();
  if(pending.decision==="REJECTED"&&reason.length<5){setError("Enter a rejection reason of at least five characters.");return;}
  setBusyId(pending.row.signerId);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before submitting authorisation.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify the registered email address before submitting authorisation.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(overview.id)+"/authorisation",{method:"POST",headers:{Authorization:"Bearer "+await user.getIdToken(true),"content-type":"application/json",Accept:"application/json"},credentials:"omit",cache:"no-store",body:JSON.stringify({decisions:[{signerId:pending.row.signerId,decision:pending.decision,reason}],signature:{type:"drawn",value:signatureValue}})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The signed authorisation decision was not accepted.");
   setMessage("Signed row decision recorded: "+pending.decision+".");
   setSignatureRow(null);setShowSignaturePad(false);setOverview(null);
   await refresh();
  }catch(e){setError(e?.message||"The authorisation decision failed.");}
  finally{setBusyId("");}
 };
 return <section style={panel} data-testid="payment-sheet-authorisation-pane" data-payment-sheet-authorisation-inbox="true" aria-label="Payment Sheet authorisation pane">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
   <div><span className="eyebrow">PAYMENT SHEET</span><h2 style={{margin:"4px 0"}}>Pending signer-row authorisations</h2>
    {authority&&<p style={{margin:"4px 0",opacity:.8}}>Gateway-verified authority: <strong>{authority.role}</strong> · {authority.capacity}</p>}
   </div>
   <button type="button" style={button} onClick={()=>void refresh()} disabled={loading||Boolean(busyId)}>Refresh</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {loading&&<p role="status">Checking current ED/delegation authority…</p>}
  {!loading&&!available&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">{availabilityReason}</p>}
  {!loading&&available&&!overview&&tasks.length===0&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">No signed signer rows are currently awaiting your decision. This authorisation pane remains open; refresh to check again.</p>}
  {!overview&&tasks.map(task=><article key={task.id} style={{marginTop:14,padding:12,border:"1px solid var(--border)",borderRadius:9,background:"var(--surface)"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><div><h3 style={{margin:"0 0 4px"}}>{task.title}</h3><p style={{margin:"0 0 10px",opacity:.78}}>{task.period} · Reference {task.id} · {task.status}</p></div><button type="button" style={button} onClick={()=>void openTask(task.id)}>Review signed particulars</button></div>
   <p>{task.rows?.length||0} signed row(s) awaiting decision.</p>
  </article>)}
  {overview&&<article style={{marginTop:14,padding:12,border:"1px solid var(--border)",borderRadius:9,background:"var(--surface)"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><div><h3 style={{margin:"0 0 4px"}}>{overview.title}</h3><p style={{margin:"0 0 10px",opacity:.78}}>{overview.period} · Reference {overview.id} · {overview.status}</p><p>Current authoriser: <strong>{overview.authoriser?.displayName}</strong> · {overview.authoriser?.authorityRole}{overview.authoriser?.delegated?" · active ED delegation":""}</p></div><button type="button" className="secondary-button" onClick={()=>setOverview(null)}>Back to inbox</button></div>
   {authority?.role==="Executive Director"&&<section aria-label="Assign Finance attendant" style={{display:"grid",gap:8,padding:12,border:"1px solid var(--border)",borderRadius:8,marginBottom:12}}>
    <strong>Finance attendant assignment</strong>
    <p>Current attendant: {overview.financeAttendant?.displayName||overview.financeAttendantUid||"Not assigned"}{overview.financeAttendant?.role?" · "+overview.financeAttendant.role:""}. Only an active Finance role in the Employee Register or Member Register can be assigned.</p>
    <label>Active Finance attendant<select aria-label="ED Finance attendant" style={input} value={financeAttendantUid} onChange={event=>setFinanceAttendantUid(event.target.value)}><option value="">Select Finance attendant</option>{financeAttendants.map(item=><option key={item.uid} value={item.uid}>{item.displayName} · {item.role} · {item.sourceCollection==="employees"?"Employee Register":"Member Register"}</option>)}</select></label>
    <button type="button" style={button} disabled={financeAttendantBusy||!financeAttendantUid||financeAttendants.length===0} onClick={()=>void assignFinanceAttendant()}>{financeAttendantBusy?"Checking active register…":"Assign / replace Finance attendant"}</button>
    {financeAttendantMessage&&<p role="status">{financeAttendantMessage}</p>}
   </section>}
   <div style={{display:"grid",gap:10}}>
    {(overview.rows||[]).map(row=><section key={row.signerId} style={{padding:10,border:"1px solid var(--border)",borderRadius:8}}>
     <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><strong>{row.signerName}</strong><span>{row.currency||"TZS"} {money(row.amount)} · Signed {row.signedAt?new Date(row.signedAt).toLocaleString("en-GB"):"—"}</span></div>
     <p>Method: {row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"}{row.paymentMethod==="mobile_money"?" · Mobile number verified: "+(row.mobileNumberVerified?"Yes":"No"):""}</p>
     <strong>Receiving particulars</strong><p>{row.paymentMethod==="mobile_money"?[row.particulars?.provider,row.particulars?.mobileNumber,row.particulars?.registeredName].filter(Boolean).join(" · "):[row.particulars?.bankName,row.particulars?.accountName,row.particulars?.accountNumber,row.particulars?.branch,row.particulars?.swiftCode].filter(Boolean).join(" · ")}</p>
     {row.flagged&&<p role="alert">This row is flagged and cannot be authorised.</p>}
     {!row.confirmed&&<p role="alert">This row is not confirmed and cannot be authorised.</p>}
     {!row.flagged&&row.confirmed&&<div style={{display:"grid",gap:8}}>
      <label>Reason for rejection (required when rejecting)<textarea aria-label={"Rejection reason for "+row.signerName} style={{...input,minHeight:42,resize:"vertical"}} value={rejectionReasons[row.signerId]||""} onChange={event=>setRejectionReasons(previous=>({...previous,[row.signerId]:event.target.value}))} maxLength={2000}/></label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
       <button type="button" style={button} disabled={Boolean(busyId)} onClick={()=>{setSignatureRow({row,decision:"AUTHORISED"});setShowSignaturePad(true)}}>AUTHORISE & SIGN</button>
       <button type="button" style={{...button,background:"#8b1e1e"}} disabled={Boolean(busyId)||String(rejectionReasons[row.signerId]||"").trim().length<5} onClick={()=>{setSignatureRow({row,decision:"REJECTED"});setShowSignaturePad(true)}}>REJECT & SIGN</button>
      </div>
     </div>}
    </section>)}
   </div>
  </article>}
  {showSignaturePad&&signatureRow&&<SignatureFieldConfirmationPad field={{type:"Signature",fieldId:"payment-sheet-authoriser-signature",page:1,x:0,y:0,width:100,height:100}} allowTyped={true} onConfirm={dataUrl=>{void decide(dataUrl)}} onCancel={()=>{setSignatureRow(null);setShowSignaturePad(false)}}/>}
 </section>;
}
