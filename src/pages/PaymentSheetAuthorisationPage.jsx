import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {onAuthStateChanged,sendEmailVerification,signOut} from "firebase/auth";
import {loginWithEmail,loginWithGoogle} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:980,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:6,background:"var(--surface)",color:"var(--text)"};

export default function PaymentSheetAuthorisationPage({sheetId=""}){
 const [overview,setOverview]=useState(null),[loading,setLoading]=useState(true),[busyRow,setBusyRow]=useState("");
 const [error,setError]=useState(""),[message,setMessage]=useState(""),[email,setEmail]=useState(String(auth.currentUser?.email||""));
 const [password,setPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[verificationRequired,setVerificationRequired]=useState(false),[rejectionReasons,setRejectionReasons]=useState({});
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");setMessage("");
  try{
   const user=auth.currentUser;
   if(!user){setOverview(null);return;}
   await user.reload();
   if(user.emailVerified!==true){setVerificationRequired(true);setOverview(null);return;}
   setVerificationRequired(false);
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const token=await user.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authorisation",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This account is not the currently resolved Payment Sheet AUTHORISER.");
   setOverview(data);
  }catch(e){setError(e?.message||"The payment authorisation register could not be loaded.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,user=>{
   if(user){setEmail(String(user.email||""));void refresh();}
   else{setOverview(null);setLoading(false);}
  });
  return()=>unsubscribe();
 },[refresh]);
 const signInEmail=async()=>{
  setAuthBusy(true);setError("");setMessage("");
  try{
   const normalized=String(email||"").trim().toLowerCase();
   if(!normalized||!password)throw new Error("Enter the registered Employee Register email and password.");
   const user=await loginWithEmail(normalized,password);
   await user.reload();
   setPassword("");
   if(String(user.email||"").trim().toLowerCase()!==normalized)throw new Error("Use the exact email recorded in the Employee Register.");
   if(user.emailVerified!==true){setVerificationRequired(true);setMessage("Verify this registered email address, then return and refresh.");}
   else await refresh();
  }catch(e){setError(e?.message||"Unable to sign in with the registered Employee Register account.");}
  finally{setAuthBusy(false);}
 };
 const signInGoogle=async()=>{
  setAuthBusy(true);setError("");setMessage("");
  try{
   const normalized=String(email||"").trim().toLowerCase();
   if(!normalized)throw new Error("Enter the registered Employee Register email address.");
   const user=await loginWithGoogle(normalized);
   await user.reload();
   if(String(user.email||"").trim().toLowerCase()!==normalized)throw new Error("Use the Google account matching the Employee Register email.");
   if(user.emailVerified!==true){setVerificationRequired(true);setMessage("Verify the registered email address before authorising payment rows.");}
   else await refresh();
  }catch(e){setError(e?.message||"Google sign-in failed.");}
  finally{setAuthBusy(false);}
 };
 const verifyEmail=async()=>{
  setAuthBusy(true);setError("");
  try{const user=auth.currentUser;if(!user)throw new Error("Sign in with the registered Employee Register account.");await sendEmailVerification(user);setMessage("A verification email has been sent. Verify this account, then return and refresh.");}
  catch(e){setError(e?.message||"The verification email could not be sent.");}
  finally{setAuthBusy(false);}
 };
 const decide=async(row,decision)=>{
  const reason=String(rejectionReasons[row.signerId]||"").trim();
  if(decision==="REJECTED"&&reason.length<5){setError("Enter a reason of at least five characters before rejecting this row.");return;}
  setBusyRow(row.signerId);setError("");setMessage("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in with the current Employee Register authoriser account.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify the registered email address before making an authorisation decision.");
   const token=await user.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/authorisation",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({decision,rejectionReason:decision==="REJECTED"?reason:""}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The payment-row decision was not accepted.");
   setMessage("Payment-row decision recorded: "+decision+".");
   await refresh();
  }catch(e){setError(e?.message||"Unable to record the payment-row decision.");}
  finally{setBusyRow("");}
 };
 const currentUser=auth.currentUser;
 return <main style={panel} data-payment-sheet-authorisation-page="true">
  <h2>Payment Sheet — authorisation</h2>
  <p>This email link is a route to the authorisation workspace; it does not itself grant authority. Current eligibility is checked against the Employee Register and active ED delegations by the Gateway whenever this page is opened and whenever a decision is saved.</p>
  {loading&&<p role="status">Resolving current Employee Register and delegation authority…</p>}
  {!currentUser&&!loading&&<section style={{display:"grid",gap:10,maxWidth:520}}>
   <label>Registered Employee Register email<input style={input} type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label>Password<input style={input} type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
   <button type="button" style={button} disabled={authBusy||!email.trim()||!password} onClick={signInEmail}>{authBusy?"Signing in…":"Sign in with registered account"}</button>
   <button type="button" style={{...button,background:"#4b5563"}} disabled={authBusy||!email.trim()} onClick={signInGoogle}>Continue with registered Google account</button>
  </section>}
  {verificationRequired&&<section><p role="alert">Verify the email address of the registered Employee Register account before continuing.</p><button type="button" style={button} disabled={authBusy} onClick={verifyEmail}>Send verification email</button></section>}
  {message&&<p role="status">{message}</p>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {currentUser&&!overview&&error&&<button type="button" style={{...button,background:"#4b5563"}} onClick={()=>signOut(auth)}>Sign out and use the current registered AUTHORISER account</button>}
  {overview&&<>
   <h3>{overview.title} · {overview.period}</h3>
   <p>Current AUTHORISER: <strong>{overview.authoriser?.displayName}</strong> · {overview.authoriser?.authorityRole}{overview.authoriser?.delegated?" · active ED delegation":""}</p>
   <p>Payment Sheet status: <strong>{overview.status}</strong></p>
   <div style={{display:"grid",gap:12}}>
    {(overview.rows||[]).map(row=><section key={row.signerId} data-testid={"authorisation-row-"+row.signerId} style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}>
     <h4 style={{marginTop:0}}>{row.signerName||row.email}</h4>
     <p>Workflow: <strong>{row.workflowStatus||row.status}</strong> · Decision: <strong>{row.authorisationStatus||"PENDING"}</strong></p>
     <p>Amount: <strong>{row.currency||"TZS"} {Number(row.amount||0).toLocaleString()}</strong> · {row.days||0} day(s) at {Number(row.dailyAmount||0).toLocaleString()} per day</p>
     <p>Payment method: {row.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"} · Signed: {row.signedAt||"—"}</p>
     {row.particulars&&<div><strong>Receiving particulars</strong><p>{row.paymentMethod==="mobile_money"?[row.particulars.provider,row.particulars.mobileNumber,row.particulars.registeredName].filter(Boolean).join(" · "):[row.particulars.bankName,row.particulars.accountName,row.particulars.accountNumber,row.particulars.branch,row.particulars.swiftCode].filter(Boolean).join(" · ")}</p>{row.paymentMethod==="mobile_money"&&<p>Mobile number verified: {row.mobileNumberVerified?"Yes":"No"}</p>}</div>}
     {row.rejectionReason&&<p role="note">Rejection reason: {row.rejectionReason}</p>}
     {row.flagged&&<p role="alert">This row is flagged and cannot be authorised. It may be rejected with a recorded reason.</p>}
     {row.workflowStatus==="SIGNED"&&row.authorisationStatus==="PENDING"&&<div style={{display:"grid",gap:8}}>
      <label>Reason for rejection (required when rejecting)<textarea aria-label={"Rejection reason for "+row.signerName} rows={2} style={input} value={rejectionReasons[row.signerId]||""} onChange={e=>setRejectionReasons(previous=>({...previous,[row.signerId]:e.target.value}))}/></label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
       {!row.flagged&&<button type="button" style={button} disabled={busyRow===row.signerId||row.paymentMethod==="mobile_money"&&!row.mobileNumberVerified} onClick={()=>decide(row,"AUTHORISED")}>{busyRow===row.signerId?"Saving…":"AUTHORISE"}</button>}
       <button type="button" style={{...button,background:"#8b1e1e"}} disabled={busyRow===row.signerId||String(rejectionReasons[row.signerId]||"").trim().length<5} onClick={()=>decide(row,"REJECTED")}>REJECT</button>
      </div>
     </div>}
    </section>)}
   </div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}><button type="button" style={button} onClick={refresh} disabled={loading||Boolean(busyRow)}>Refresh current authority and rows</button><button type="button" style={{...button,background:"#4b5563"}} onClick={()=>signOut(auth)}>Sign out</button></div>
  </>}
 </main>;
}
