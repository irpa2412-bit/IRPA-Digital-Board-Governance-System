import React,{useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {
 loginWithEmail,loginWithGoogle,logout,beginPasswordResetMobileVerification,
 verifyPasswordResetMobileOtp,sendPasswordReset
} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {getMySignatureProfile} from "../firebase/signaturePlatform";
import {resolveAuthenticatedLoginContext,getAccessAuthoritySession,selectAccessAuthoritySession} from "../firebase/data";

const panel={width:"calc(100% - 24px)",maxWidth:980,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:10,border:"1px solid var(--border)",borderRadius:6,background:"var(--surface)",color:"var(--text)"};
const ACCESS_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0";
const ACCESS_DECLARATION_TEXT="I confirm that I am entering the Payment Sheet authorisation category as the selected Executive Director or current ED delegate. I understand that the Gateway verifies my signed-in identity and current authority before opening this confidential document or accepting a decision.";
const terminalStatuses=new Set(["AUTHORISED","REJECTED","PARTIALLY_AUTHORISED"]);
const selectedAuthoritySessionHeader=()=>{try{const id=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim();return id?{"x-irpa-access-session":id}:{}}catch{return{}}};

export default function PaymentSheetAuthoriserPage({sheetId="",onDocumentOpened,onExit}){
 sheetId=String(sheetId||"").trim();
 const validSheetId=/^[A-Za-z0-9_-]{8,80}$/.test(sheetId);
 const [authReady,setAuthReady]=useState(false),[user,setUser]=useState(null),[showLogin,setShowLogin]=useState(false);
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[authError,setAuthError]=useState("");
 const [recoveryStep,setRecoveryStep]=useState("idle"),[recoveryConfirmation,setRecoveryConfirmation]=useState(null),[recoveryCode,setRecoveryCode]=useState(""),[maskedPhone,setMaskedPhone]=useState("");
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [sheet,setSheet]=useState(null),[rows,setRows]=useState([]),[pdfUrl,setPdfUrl]=useState("");
 const [signatureProfile,setSignatureProfile]=useState(null),[signatureProfileError,setSignatureProfileError]=useState("");
 const [declarationRequired,setDeclarationRequired]=useState(false);
 const [authorityOptions,setAuthorityOptions]=useState([]);
 const [selectedAuthorityRole,setSelectedAuthorityRole]=useState("");
 const [authorityProfileName,setAuthorityProfileName]=useState("");
 const [authorityLoading,setAuthorityLoading]=useState(false),[authorityBusy,setAuthorityBusy]=useState(false),[authoritySessionReady,setAuthoritySessionReady]=useState(false),[authorityError,setAuthorityError]=useState("");
 const [decision,setDecision]=useState(""),[reason,setReason]=useState(""),[complete,setComplete]=useState(false),[reloadCount,setReloadCount]=useState(0);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");

 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,current=>{setUser(current||null);setAuthReady(true);});
  return()=>unsubscribe();
 },[]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);
 useEffect(()=>{
  if(!authReady||!user?.uid)return;
  let cancelled=false;
  const loadAuthorities=async()=>{
   setAuthorityLoading(true);setAuthorityError("");
   try{
    const [loginContext,session]=await Promise.all([
     resolveAuthenticatedLoginContext(),
     getAccessAuthoritySession().catch(()=>null)
    ]);
    const employeeAuthorities=(Array.isArray(loginContext?.authorities)?loginContext.authorities:[])
     .filter(entry=>entry?.active!==false&&String(entry?.source||"").trim()==="Employee Register"&&String(entry?.role||"").trim());
    const roleNames=[...new Set(employeeAuthorities.map(entry=>String(entry.role||"").trim()))].sort();
    const employeeProfile=loginContext?.employee||null;
    const options=roleNames.map(role=>({role,entry:employeeAuthorities.find(entry=>String(entry?.role||"").trim()===role)}));
    if(!cancelled)setAuthorityProfileName(String(employeeProfile?.name||employeeProfile?.fullName||employeeProfile?.displayName||"").trim());
    if(cancelled)return;
    setAuthorityOptions(options);
    const currentRole=String(session?.authorityRole||"").trim();
    // The active ED office-holder capacity takes precedence over a stale or
    // previously selected departmental role such as Finance Manager.
    const preferredRole=options.some(option=>option.role==="Executive Director")
     ?"Executive Director"
     :currentRole&&options.some(option=>option.role===currentRole)
      ?currentRole
      :options.length===1?options[0].role:"";
    setSelectedAuthorityRole(preferredRole);
    if(preferredRole){
     if(currentRole===preferredRole&&session?.uid===user.uid){
      setAuthoritySessionReady(true);
      setNotice("Gateway login and current authority confirmed. Opening the assigned Payment Sheet.");
     }else{
      // The invitation is only a route to this task. The Gateway must establish
      // a fresh, UID-bound authority session after Firebase login before any read.
      const confirmed=await selectAccessAuthoritySession(preferredRole);
      if(confirmed?.uid!==user.uid||confirmed?.authorityRole!==preferredRole){
       throw new Error("The Gateway could not confirm this signed-in account and current Payment Sheet authority. Access remains blocked.");
      }
      if(!cancelled){
       setAuthoritySessionReady(true);
       setNotice("Gateway login and current authority confirmed. Opening the assigned Payment Sheet.");
      }
     }
    }else if(!options.length){
     setAuthorityError("No active Employee Register authority is linked to this account. Payment Sheet access is blocked until the Employee Register identity is reconciled.");
    }
   }catch(error){
    if(!cancelled)setAuthorityError(error?.message||"The current Employee Register authority could not be loaded.");
   }finally{if(!cancelled)setAuthorityLoading(false);}
  };
  void loadAuthorities();
  return()=>{cancelled=true;};
 },[authReady,user?.uid]);

 useEffect(()=>{
  if(!authReady||!user||!validSheetId||!gateway||!authoritySessionReady||!selectedAuthorityRole)return;
  let cancelled=false;
  const run=async()=>{
   setLoading(true);setError("");setNotice("");
   setSignatureProfile(null);setSignatureProfileError("Verifying the saved Signature Profile for this signed-in account…");
   void getMySignatureProfile().then(ownProfile=>{
    const profileSignature=String(ownProfile?.signatureUrl||"");
    const profileValid=Boolean(ownProfile&&ownProfile.uid===user.uid&&String(ownProfile.email||"").trim().toLowerCase()===String(user.email||"").trim().toLowerCase()&&String(ownProfile.status||"").toLowerCase()==="active"&&profileSignature.startsWith("data:image/png;base64,")&&profileSignature.length>40&&/^[a-f0-9]{64}$/i.test(String(ownProfile.signatureSha256||"")));
    if(!cancelled){setSignatureProfile(profileValid?ownProfile:null);setSignatureProfileError(profileValid?"":"An active saved Signature Profile owned by this signed-in UID is required to authorise. You can still review the declaration and document.");}
   }).catch(()=>{
    if(!cancelled){setSignatureProfile(null);setSignatureProfileError("The saved Signature Profile could not be verified. You can still review the declaration and document; authorisation remains unavailable until the profile is verified.");}
   });
   const authenticatedFetch=async(path,options={})=>{
    const current=auth.currentUser;
    if(!current?.uid)throw new Error("Sign in with the assigned IRPA account before opening this Payment Sheet.");
    const idToken=await current.getIdToken(true);
    return fetch(gateway+path,{...options,headers:{...(options.headers||{}),Authorization:"Bearer "+idToken,Accept:"application/json",...selectedAuthoritySessionHeader()},credentials:"omit",cache:"no-store"});
   };
   try{
    const opened=await authenticatedFetch("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open");
    const openedData=await opened.json().catch(()=>({}));
    if(opened.status===428||openedData.code==="PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED"){
     if(!cancelled){setDeclarationRequired(true);setSheet(null);setRows([]);setComplete(false);}
     return;
    }
    if(!opened.ok||openedData.ok!==true){const code=String(openedData.code||"");if(code==="PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH"||code==="PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN")throw new Error("ACCESS REFUSED: This link belongs to a different assigned authoriser account. Sign in with the currently delegated IRPA account. This link remains available.");if(code==="PAYMENT_SHEET_AUTHORISER_REQUIRED"||code==="PAYMENT_SHEET_ED_DELEGATION_REQUIRED")throw new Error("ACCESS REFUSED: This account does not currently have delegated Payment Sheet authorisation. The link remains available if the current delegation is restored or the requester assigns you.");throw new Error(openedData.error||"ACCESS REFUSED: This account cannot open this Payment Sheet.");}
    const task=openedData.task||{};
    if(cancelled)return;
    setDeclarationRequired(false);setSheet(task);setRows(Array.isArray(task.rows)?task.rows:[]);
    setComplete(terminalStatuses.has(String(task.status||"").toUpperCase())&&(task.rows||[]).length===0);
    const pdf=await authenticatedFetch("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/document.pdf");
    if(!pdf.ok){const data=await pdf.json().catch(()=>({}));throw new Error(data.error||"The complete signed Payment Sheet could not be retrieved.");}
    if(!String(pdf.headers.get("content-type")||"").toLowerCase().includes("application/pdf"))throw new Error("The Gateway did not return the complete signed PDF.");
    const pdfBytes=new Uint8Array(await pdf.arrayBuffer());
    const digest=await crypto.subtle.digest("SHA-256",pdfBytes),hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
    if(pdf.headers.get("x-document-sha256")!==hash)throw new Error("The complete signed Payment Sheet failed its SHA-256 integrity check.");
    const blob=new Blob([pdfBytes],{type:"application/pdf"}),objectUrl=URL.createObjectURL(blob);
    if(cancelled){URL.revokeObjectURL(objectUrl);return;}
    setPdfUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return objectUrl;});
    onDocumentOpened?.();
   }catch(e){if(!cancelled){setSignatureProfile(null);setSignatureProfileError(e?.message||"The authoriser document could not be opened.");setError(e?.message||"The authoriser document could not be opened.");}}
   finally{if(!cancelled)setLoading(false);}
  };
  void run();
  return()=>{cancelled=true;};
 },[authReady,user,validSheetId,gateway,sheetId,reloadCount,authoritySessionReady,selectedAuthorityRole,onDocumentOpened]);

 const confirmAccessAuthority=async()=>{
  if(!selectedAuthorityRole){setAuthorityError("Select your current Executive Director or ED-delegated Employee Register authority.");return;}
  setAuthorityBusy(true);setAuthorityError("");setError("");setNotice("");
  try{
   const current=auth.currentUser;
   if(!current?.uid)throw new Error("Sign in to IRPA-DBGS before selecting an access authority.");
   const session=await selectAccessAuthoritySession(selectedAuthorityRole);
   if(session?.uid!==current.uid||session?.authorityRole!==selectedAuthorityRole)throw new Error("The Gateway did not verify the selected authority for this signed-in account.");
   setAuthoritySessionReady(true);
   setNotice("Selected access authority verified: "+selectedAuthorityRole+". Opening this same Payment Sheet.");
  }catch(error){
   setAuthoritySessionReady(false);
   setAuthorityError(error?.message||"The selected Payment Sheet authority could not be verified.");
  }finally{setAuthorityBusy(false);}
 };
 const selectedAuthorityEntry=authorityOptions.find(option=>option.role===selectedAuthorityRole)?.entry||null;
 const signIn=async event=>{
  event.preventDefault();setAuthBusy(true);setAuthError("");
  try{await loginWithEmail(email,password);setPassword("");}
  catch(e){setAuthError(e?.message||"IRPA sign-in failed.");}
  finally{setAuthBusy(false);}
 };
 const beginRecovery=async()=>{
  setAuthError("");setAuthBusy(true);
  try{const result=await beginPasswordResetMobileVerification(email);setRecoveryConfirmation(result.confirmation);setMaskedPhone(result.maskedPhone||"");setRecoveryStep("otp");}
  catch(e){setAuthError(e?.message||"Password setup or recovery could not start.");}
  finally{setAuthBusy(false);}
 };
 const finishRecovery=async()=>{
  setAuthError("");setAuthBusy(true);
  try{await verifyPasswordResetMobileOtp(recoveryConfirmation,recoveryCode);await sendPasswordReset(email);setRecoveryStep("sent");setRecoveryCode("");}
  catch(e){setAuthError(e?.message||"Mobile verification or password-reset email failed.");}
  finally{setAuthBusy(false);}
 };
 const acceptDeclaration=async()=>{
  setBusy(true);setError("");
  try{
   const current=auth.currentUser;if(!current?.uid)throw new Error("Sign in before accepting the access declaration.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/access-declaration",{
    method:"POST",headers:{"Authorization":"Bearer "+idToken,"content-type":"application/json","Accept":"application/json",...selectedAuthoritySessionHeader()},
    body:JSON.stringify({accepted:true,version:ACCESS_DECLARATION_VERSION,text:ACCESS_DECLARATION_TEXT}),credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway did not accept the access declaration.");
   setDeclarationRequired(false);setReloadCount(value=>value+1);
  }catch(e){setError(e?.message||"The access declaration could not be recorded.");}
  finally{setBusy(false);}
 };
 const refresh=()=>{setReloadCount(value=>value+1);};
 const submitDecision=async()=>{
  const row=rows[0];
  if(!row||!["AUTHORISED","REJECTED"].includes(decision)){setError("Choose one decision for the next signed payee row.");return;}
  if(decision==="REJECTED"&&!reason.trim()){setError("Enter a reason before rejecting this payee row.");return;}
  if(!signatureProfile||signatureProfile.uid!==auth.currentUser?.uid||String(signatureProfile.status||"").toLowerCase()!=="active"||!signatureProfile.signatureUrl){setError("The active Signature Profile owned by your signed-in UID is required.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const current=auth.currentUser;if(!current?.uid)throw new Error("Your authenticated authoriser session is required.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authorisation",{
    method:"POST",headers:{"Authorization":"Bearer "+idToken,"content-type":"application/json","Accept":"application/json",...selectedAuthoritySessionHeader()},
    body:JSON.stringify({decisions:[{signerId:row.signerId,decision,reason:reason.trim()}]}),
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway did not accept this row decision.");
   clearSignature();setDecision("");setReason("");
   if(data.allDecided===true){setComplete(true);setRows([]);setNotice("All signed payee rows have a recorded decision. This authorisation is complete.");setReloadCount(value=>value+1);}
   else{setNotice("Decision recorded and signed. The next signed payee row will appear in this same document.");setReloadCount(value=>value+1);}
  }catch(e){setError(e?.message||"The authorisation decision could not be recorded.");}
  finally{setBusy(false);}
 };

 if(!validSheetId)return <main style={panel} role="alert">This authoriser invitation is invalid. Ask the requester to resend the confidential Payment Sheet email.</main>;
 if(!authReady)return <main style={panel}><p role="status">Checking your IRPA sign-in…</p></main>;
 if(!user)return <main style={panel}>
  <h2>Sign in and continue</h2>
  <p>PLEASE LOGIN TO IRPA-DBGS BEFORE OPENING THIS LINK</p>
  {!showLogin&&<button type="button" style={button} onClick={()=>setShowLogin(true)}>Login</button>}
  {showLogin&&<>
  {authError&&<p role="alert">{authError}</p>}
  {recoveryStep==="idle"&&<form onSubmit={signIn}>
   <label htmlFor="payment-authoriser-email">IRPA registered email</label>
   <input id="payment-authoriser-email" type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required style={input}/>
   <label htmlFor="payment-authoriser-password">Password</label>
   <input id="payment-authoriser-password" type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required style={input}/>
   <button type="submit" style={{...button,marginTop:12}} disabled={authBusy}>{authBusy?"Signing in…":"Sign in"}</button>
   <button type="button" style={{...button,marginTop:8,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} disabled={authBusy} onClick={async()=>{setAuthBusy(true);setAuthError("");try{await loginWithGoogle();}catch(e){setAuthError(e?.message||"Google sign-in failed.");}finally{setAuthBusy(false);}}}>Continue with Google</button>
   <button type="button" style={{...button,background:"#4b5563",marginTop:12,marginLeft:8}} disabled={authBusy||!email.trim()} onClick={beginRecovery}>First-time setup / Forgot password</button>
  </form>}
  {recoveryStep==="otp"&&<section>
   <p>A mobile verification code was sent to {maskedPhone||"the registered mobile number"}. Enter it to continue with password setup or recovery.</p>
   <input aria-label="Mobile verification code" inputMode="numeric" autoComplete="one-time-code" value={recoveryCode} onChange={event=>setRecoveryCode(event.target.value)} style={input}/>
   <button type="button" style={{...button,marginTop:12}} disabled={authBusy||!/^\d{6}$/.test(recoveryCode)} onClick={finishRecovery}>{authBusy?"Verifying…":"Verify and email password setup link"}</button>
  </section>}
  {recoveryStep==="sent"&&<p role="status">Password setup/reset email sent. Complete it, return to this same invitation link, and sign in to continue with this Payment Sheet.</p>}
  <div id="password-reset-recaptcha"/>
  </>}
 </main>;

 return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Authoriser review — confidential Payment Sheet</h2>
  <p>Profile: <strong>{authorityProfileName||user.displayName||user.email||user.uid}</strong> · Selected authority: <strong>{selectedAuthorityRole||"Not selected"}</strong>. The Gateway rechecks this UID and current ED/delegation authority before every document read and decision.</p>
  {authorityLoading&&<p role="status">Confirming your IRPA login and current authority with the Gateway…</p>}
  {authorityError&&<p role="alert">{authorityError}</p>}
  {!authorityLoading&&!authoritySessionReady&&<section data-payment-sheet-authority-selector="true" style={{border:"1px solid var(--border)",borderRadius:8,padding:12,margin:"12px 0"}}>
   <h3 style={{marginTop:0}}>Gateway login and authority confirmation</h3>
   <p>The Gateway confirms your signed-in account and current Employee Register authority before opening this assigned Payment Sheet. If more than one eligible authority is linked, select the capacity for this task. Board-only capacities cannot authorise this document.</p>
   <label htmlFor="payment-sheet-access-authority">Access authority</label>
   <select id="payment-sheet-access-authority" value={selectedAuthorityRole} onChange={event=>{setSelectedAuthorityRole(event.target.value);setAuthoritySessionReady(false);setAuthorityError("");}} style={input} disabled={authorityBusy||!authorityOptions.length}>
    <option value="">Select an active Employee Register authority</option>
    {authorityOptions.map(option=><option key={option.role} value={option.role}>{option.role}</option>)}
   </select>
   <button type="button" style={{...button,marginTop:10}} onClick={confirmAccessAuthority} disabled={authorityBusy||!selectedAuthorityRole||!authorityOptions.length}>{authorityBusy?"Verifying authority…":"Continue with selected authority"}</button>
  </section>}
  {authoritySessionReady&&<p role="status">Verified access authority: <strong>{selectedAuthorityRole}</strong></p>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {signatureProfileError&&<p role="status">{signatureProfileError}</p>}
  {declarationRequired&&<section style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}>
   <h3>Confidential access declaration</h3>
   <p>{ACCESS_DECLARATION_TEXT}</p>
   <button type="button" style={button} onClick={acceptDeclaration} disabled={busy}>{busy?"Recording declaration…":"Accept and open this Payment Sheet"}</button>
  </section>}
  {loading&&<p role="status">Returning to the same Payment Sheet and retrieving its signed pages…</p>}
  {sheet&&!declarationRequired&&!loading&&<section>
   <p>Payment Sheet: <strong>{sheet.title||"Payment Sheet"}</strong> · {sheet.period||""} · Status: {sheet.status||"—"}</p>
   <section style={{margin:"12px 0",border:"1px solid var(--border)",borderRadius:8,overflow:"hidden"}}>
    <h3 style={{padding:"10px 12px",margin:0}}>Complete signed document</h3>
    {pdfUrl?<iframe title="Complete signed confidential Payment Sheet" src={pdfUrl} style={{display:"block",width:"100%",height:"min(72vh,760px)",border:0,background:"#fff"}}/>:<p style={{padding:12}}>The signed PDF is loading.</p>}
   </section>
   <button type="button" style={{...button,background:"#4b5563"}} onClick={refresh} disabled={busy||loading}>Refresh signed rows and document</button>
   {complete?<p role="status">All payee rows have been decided. This document remains available for your authenticated review.</p>:rows.length===0?<p role="status">No signed payee rows are currently pending. This same document remains open; refresh after another payee signs.</p>:<section style={{marginTop:16,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
    <h3>Next signed payee row — one decision at a time</h3>
    <p><strong>{rows[0].signerName||"Payee"}</strong> · {rows[0].amount} {rows[0].currency||""} · Signed: {rows[0].signedAt||"—"}</p>
    <label htmlFor="payment-row-decision">Decision</label>
    <select id="payment-row-decision" value={decision} onChange={event=>setDecision(event.target.value)} style={input} disabled={busy||complete}>
     <option value="">Choose decision</option><option value="AUTHORISED">Authorise</option><option value="REJECTED">Reject</option>
    </select>
    {decision==="REJECTED"&&<><label htmlFor="payment-row-reason">Reason for rejection</label><textarea id="payment-row-reason" value={reason} onChange={event=>setReason(event.target.value)} rows={3} style={input} disabled={busy}/></>}
    <p>Signature Profile: <strong>{signatureProfile?.displayName||user.displayName||user.email}</strong>. The Gateway will retrieve the active specimen only from this signed-in UID’s profile and verify its hash before applying it.</p>
    <button type="button" style={{...button,marginTop:8}} onClick={submitDecision} disabled={busy||!decision||!signatureProfile}>{busy?"Recording…":decision==="REJECTED"?"CONFIRM MY SIGNATURE AND REJECT":"CONFIRM MY SIGNATURE AND AUTHORIZE"}</button>
   </section>}
  </section>}
  {onExit&&<button type="button" style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)",marginTop:14,marginRight:8}} onClick={onExit} disabled={busy}>Return to IRPA Dashboard</button>}
  <button type="button" style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)",marginTop:14}} onClick={()=>{onExit?.();void logout();}} disabled={busy}>Sign out</button>
 </main>;
}
