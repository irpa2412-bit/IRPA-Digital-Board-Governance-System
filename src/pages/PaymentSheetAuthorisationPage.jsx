import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";

const panel={border:"1px solid var(--border)",borderRadius:12,padding:16,margin:"14px 0",background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
const money=value=>Number(value||0).toLocaleString("en-TZ",{minimumFractionDigits:2,maximumFractionDigits:2});

export default function PaymentSheetAuthorisationPage(){
 const [tasks,setTasks]=useState([]),[overview,setOverview]=useState(null),[loading,setLoading]=useState(true),[busyRow,setBusyRow]=useState("");
 const [error,setError]=useState(""),[message,setMessage]=useState(""),[rejectionReasons,setRejectionReasons]=useState({});
 const [signatureRow,setSignatureRow]=useState(null),[showSignaturePad,setShowSignaturePad]=useState(false);
 const currentUser=auth.currentUser;
 const token=useCallback(async()=>{const user=auth.currentUser;if(!user)throw new Error("Sign in with the registered Executive Director or active ED delegate account.");await user.reload();if(user.emailVerified!==true)throw new Error("Verify the registered email address before authorising Payment Sheets.");return user.getIdToken(true)},[]);
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   if(!gateway)throw new Error("The secure Payment Sheet Gateway is unavailable.");
   const idToken=await token();
   const response=await fetch(gateway+"/api/payment-sheets/authorisation-tasks",{headers:{Authorization:"Bearer "+idToken,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This account is not the currently assigned Payment Sheet authoriser.");
   setTasks(Array.isArray(data.tasks)?data.tasks:[]);
  }catch(e){setTasks([]);setError(e?.message||"The authorisation inbox could not be loaded.");}
  finally{setLoading(false);}
 },[token]);
 useEffect(()=>{const unsubscribe=onAuthStateChanged(auth,user=>{if(user)void refresh();else{setTasks([]);setOverview(null);setLoading(false)}});return()=>unsubscribe()},[refresh]);
 const openTask=async id=>{
  setError("");setMessage("");setOverview(null);
  try{
   const idToken=await token();
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/authorisation",{headers:{Authorization:"Bearer "+idToken,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway could not verify this assigned authorisation.");
   setOverview(data);
  }catch(e){setError(e?.message||"The authorisation details could not be opened.");}
 };
 const decide=async(row,decision,signatureValue)=>{
  const reason=String(rejectionReasons[row.signerId]||"").trim();
  if(decision==="REJECTED"&&reason.length<5){setError("Enter a rejection reason of at least five characters.");return}
  setBusyRow(row.signerId);setError("");setMessage("");
  try{
   const idToken=await token();
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(overview.id)+"/authorisation",{method:"POST",headers:{Authorization:"Bearer "+idToken,"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({decisions:[{signerId:row.signerId,decision,reason}],signature:{type:"drawn",value:signatureValue}}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The signed authorisation decision was not accepted.");
   setMessage("Signed row decision recorded: "+decision+".");
   setSignatureRow(null);setShowSignaturePad(false);setOverview(null);
   await refresh();
  }catch(e){setError(e?.message||"The authorisation decision failed.");}
  finally{setBusyRow("")}
 };
 return <section style={panel} data-payment-sheet-authorisation-inbox="true" aria-label="Payment Sheet authorisation inbox">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><span className="eyebrow">GATEWAY-VERIFIED ED AUTHORITY</span><h2>Payment Sheet authorisation</h2><p className="panel-description">Only the currently assigned Executive Director or active ED delegate can open and decide these signed rows. Authority is rechecked by the Gateway when each decision is submitted.</p></div>
   <button type="button" className="secondary-button" disabled={loading} onClick={refresh}>{loading?"Refreshing…":"Refresh"}</button>
  </div>
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {overview&&<section style={{border:"1px solid var(--border)",borderRadius:9,padding:12,marginTop:12}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><div><h3>{overview.title||"Payment Sheet"} · {overview.period||""}</h3><p>Gateway authority confirmed: <strong>{overview.authoriser?.authorityRole||"—"}</strong>{overview.authoriser?.delegated?" · active ED delegation":""}</p></div><button type="button" className="secondary-button" onClick={()=>setOverview(null)}>Back to inbox</button></div>
   {(overview.rows||[]).map(row=><article key={row.signerId} style={{borderTop:"1px solid var(--border)",paddingTop:12,marginTop:12}} data-testid={"payment-sheet-authorisation-row-"+row.signerId}>
    <h4>{row.signerName}</h4>
    <p>Signed: {row.signedAt||"—"} · Amount: <strong>{row.currency||"TZS"} {money(row.amount)}</strong> · Method: {row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"}</p>
    {row.paymentMethod==="mobile_money"?<p>Mobile number verified: <strong>{row.mobileNumberVerified?"Yes":"No"}</strong></p>:null}
    <div><strong>Receiving particulars</strong><p>{row.paymentMethod==="mobile_money"?[row.particulars?.provider,row.particulars?.mobileNumber,row.particulars?.registeredName].filter(Boolean).join(" · "):[row.particulars?.bankName,row.particulars?.accountName,row.particulars?.accountNumber,row.particulars?.branch,row.particulars?.swiftCode].filter(Boolean).join(" · ")}</p></div>
    {row.flagged&&<p role="alert">This row is flagged and cannot be authorised.</p>}
    {!row.confirmed&&<p role="alert">This row is not confirmed and cannot be authorised.</p>}
    {!row.flagged&&row.confirmed&&<div style={{display:"grid",gap:8}}>
     <label>Reason for rejection (required when rejecting)<textarea aria-label={"Rejection reason for "+row.signerName} rows={2} value={rejectionReasons[row.signerId]||""} onChange={e=>setRejectionReasons(previous=>({...previous,[row.signerId]:e.target.value}))} style={{width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:6,background:"var(--surface)",color:"var(--text)"}}/></label>
     <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
      <button type="button" style={button} disabled={Boolean(busyRow)} onClick={()=>{setSignatureRow({row,decision:"AUTHORISED"});setShowSignaturePad(true)}}>AUTHORISE & SIGN</button>
      <button type="button" style={{...button,background:"#8b1e1e"}} disabled={Boolean(busyRow)||String(rejectionReasons[row.signerId]||"").trim().length<5} onClick={()=>{setSignatureRow({row,decision:"REJECTED"});setShowSignaturePad(true)}}>REJECT & SIGN</button>
     </div>
    </div>}
   </article>)}
   {!(overview.rows||[]).length&&<p>No signed rows are awaiting a decision on this sheet.</p>}
  </section>}
  {!overview&&<div className="table-wrapper"><table><thead><tr><th>Payment Sheet</th><th>Period</th><th>Signed rows awaiting decision</th><th>Open</th></tr></thead><tbody>
   {loading?<tr><td colSpan="4">Resolving current ED/delegation authority…</td></tr>:tasks.length?tasks.map(task=><tr key={task.id}><td><strong>{task.title||"Payment Sheet"}</strong><div className="table-subtext">{task.id}</div></td><td>{task.period||"—"}</td><td>{task.rows?.length||0}</td><td><button type="button" className="secondary-button" onClick={()=>openTask(task.id)}>Review signed rows</button></td></tr>):<tr><td colSpan="4">No Payment Sheet rows are currently awaiting your authorisation.</td></tr>}
  </tbody></table></div>}
  {showSignaturePad&&signatureRow&&<SignatureFieldConfirmationPad field={{type:"Signature",fieldId:"payment-sheet-authoriser-signature",page:1,x:0,y:0,width:100,height:100}} allowTyped={true} onConfirm={dataUrl=>{void decide(signatureRow.row,signatureRow.decision,dataUrl)}} onCancel={()=>{setSignatureRow(null);setShowSignaturePad(false)}}/>}
 </section>;
}
