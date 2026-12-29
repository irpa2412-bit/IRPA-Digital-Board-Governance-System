 fix/payment-bearer-full-document-lifecycle-20261228
import React,{useCallback,useEffect,useRef,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {loginWithEmail} from "../firebase/auth";

import React,{useEffect,useRef,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {
 loginWithEmail,logout,beginPasswordResetMobileVerification,
 verifyPasswordResetMobileOtp,sendPasswordReset
} from "../firebase/auth";
 main
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import PaymentSheetCompletePdfViewer from "./PaymentSheetCompletePdfViewer.jsx";

const panel={width:"calc(100% - 24px)",maxWidth:980,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:10,border:"1px solid var(--border)",borderRadius:6,background:"var(--surface)",color:"var(--text)"};
const ACCESS_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0";
const ACCESS_DECLARATION_TEXT="I confirm that I am entering the Payment Sheet authorisation category as the selected Executive Director or current ED delegate. I understand that the Gateway verifies my signed-in identity and current authority before opening this confidential document or accepting a decision.";
const terminalStatuses=new Set(["AUTHORISED","REJECTED","PARTIALLY_AUTHORISED"]);

 fix/payment-bearer-full-document-lifecycle-20261228
export default function PaymentSheetAuthoriserPage({token=""}){
 const [authReady,setAuthReady]=useState(false),[user,setUser]=useState(null),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[authError,setAuthError]=useState("");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[sheet,setSheet]=useState(null),[sessionToken,setSessionToken]=useState(""),[decisions,setDecisions]=useState({}),[busy,setBusy]=useState(false),[complete,setComplete]=useState(false),[notice,setNotice]=useState(""),[documentUrl,setDocumentUrl]=useState("");
 const canvasRef=useRef(null),drawingRef=useRef(false),inkRef=useRef(false);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 useEffect(()=>{const unsubscribe=onAuthStateChanged(auth,current=>{setUser(current||null);setAuthReady(true);});return()=>unsubscribe();},[]);
 const clearSignature=useCallback(()=>{const canvas=canvasRef.current;if(canvas){const context=canvas.getContext("2d");context.clearRect(0,0,canvas.width,canvas.height);}inkRef.current=false;},[]);
 const loadSignedDocument=useCallback(async(id,activeSession)=>{
  const current=auth.currentUser;if(!current?.uid)throw new Error("Sign in with the assigned IRPA account before opening this Payment Sheet.");
  const idToken=await current.getIdToken(true);
  const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(id)+"/authoriser/document.pdf",{headers:{Authorization:"Bearer "+idToken,"X-Payment-Session":activeSession,Accept:"application/pdf"},credentials:"omit",cache:"no-store"});
  if(response.status===404){setDocumentUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return "";});return;}
  if(!response.ok)throw new Error("The complete signed payment-sheet document could not be rendered. Gateway returned "+response.status+".");
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("The Gateway did not return a valid complete signed payment-sheet PDF.");
  const digest=await crypto.subtle.digest("SHA-256",bytes),hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
  if(response.headers.get("x-document-sha256")!==hash)throw new Error("The complete signed payment-sheet document failed its SHA-256 integrity check.");
  const next=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  setDocumentUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return next;});
 },[gateway]);
 useEffect(()=>()=>{if(documentUrl)URL.revokeObjectURL(documentUrl);},[documentUrl]);
 useEffect(()=>{
  if(!authReady||!user)return;

export default function PaymentSheetAuthoriserPage({sheetId=""}){
 sheetId=String(sheetId||"").trim();
 const validSheetId=/^[A-Za-z0-9_-]{8,80}$/.test(sheetId);
 const [authReady,setAuthReady]=useState(false),[user,setUser]=useState(null);
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[authError,setAuthError]=useState("");
 const [recoveryStep,setRecoveryStep]=useState("idle"),[recoveryConfirmation,setRecoveryConfirmation]=useState(null),[recoveryCode,setRecoveryCode]=useState(""),[maskedPhone,setMaskedPhone]=useState("");
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [sheet,setSheet]=useState(null),[rows,setRows]=useState([]),[pdfUrl,setPdfUrl]=useState("");
 const [declarationRequired,setDeclarationRequired]=useState(false);
 const [decision,setDecision]=useState(""),[reason,setReason]=useState(""),[complete,setComplete]=useState(false),[reloadCount,setReloadCount]=useState(0),[signatureDrawn,setSignatureDrawn]=useState(false);
 const canvasRef=useRef(null),drawingRef=useRef(false),inkRef=useRef(false);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");

 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,current=>{setUser(current||null);setAuthReady(true);});
  return()=>unsubscribe();
 },[]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);

 useEffect(()=>{
  if(!authReady||!user||!validSheetId||!gateway)return;
 main
  let cancelled=false;
  const run=async()=>{
   setLoading(true);setError("");setNotice("");
   const authenticatedFetch=async(path,options={})=>{
    const current=auth.currentUser;
    if(!current?.uid)throw new Error("Sign in with the assigned IRPA account before opening this Payment Sheet.");
    const idToken=await current.getIdToken(true);
    return fetch(gateway+path,{...options,headers:{...(options.headers||{}),Authorization:"Bearer "+idToken,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   };
   try{
 fix/payment-bearer-full-document-lifecycle-20261228
    const parts=String(token||"").split(".");
    if(parts.length!==2||!/^[A-Za-z0-9_-]{8,80}$/.test(parts[0])||!/^[a-f0-9]{64}$/i.test(parts[1]))throw new Error("This authoriser invitation link is invalid.");
    if(!gateway)throw new Error("The secure Gateway is unavailable.");
    const current=auth.currentUser;if(!current?.uid)throw new Error("Sign in with the assigned IRPA account before opening this Payment Sheet.");
    const idToken=await current.getIdToken(true);
    const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(parts[0])+"/authoriser/open",{method:"POST",headers:{Authorization:"Bearer "+idToken,"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({token:parts.join(".")}),credentials:"omit",cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true)throw new Error(data.error||"This authoriser invitation is unavailable, expired or already used.");
    if(cancelled)return;
    if(!data.sessionToken||!Array.isArray(data.rows))throw new Error("The Gateway did not return a valid item-scoped authorisation session.");
    setSheet(data);setSessionToken(data.sessionToken);
    if(data.rows.length){await loadSignedDocument(parts[0],data.sessionToken);}else{setDocumentUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return "";});}
   }catch(e){if(!cancelled)setError(e?.message||"The authoriser invitation could not be opened.");}

    const opened=await authenticatedFetch("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open");
    const openedData=await opened.json().catch(()=>({}));
    if(opened.status===428||openedData.code==="PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED"){
     if(!cancelled){setDeclarationRequired(true);setSheet(null);setRows([]);setComplete(false);}
     return;
    }
    if(!opened.ok||openedData.ok!==true)throw new Error(openedData.error||"The signed-in account is not the selected current authoriser for this Payment Sheet.");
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
   }catch(e){if(!cancelled)setError(e?.message||"The authoriser document could not be opened.");}
 main
   finally{if(!cancelled)setLoading(false);}
  };
  void run();
  return()=>{cancelled=true;};
 fix/payment-bearer-full-document-lifecycle-20261228
 },[authReady,user,gateway,token,loadSignedDocument]);
 const refreshRows=async()=>{
  if(!sheet?.id||!sessionToken||!gateway||complete)return;
  setError("");
  try{
   const current=auth.currentUser;if(!current?.uid)throw new Error("Your authenticated authoriser session is required.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheet.id)+"/authoriser/rows",{headers:{Authorization:"Bearer "+idToken,"X-Payment-Session":sessionToken,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The assigned authoriser session is no longer valid.");
   setSheet(previous=>({...previous,rows:data.rows||[]}));
   if((data.rows||[]).length)await loadSignedDocument(sheet.id,sessionToken);
   else setDocumentUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return "";});
  }catch(e){setError(e?.message||"The signed payee rows or complete signed document could not be refreshed.");}

 },[authReady,user,validSheetId,gateway,sheetId,reloadCount]);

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
    method:"POST",headers:{"Authorization":"Bearer "+idToken,"content-type":"application/json","Accept":"application/json"},
    body:JSON.stringify({accepted:true,version:ACCESS_DECLARATION_VERSION,text:ACCESS_DECLARATION_TEXT}),credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway did not accept the access declaration.");
   setDeclarationRequired(false);setReloadCount(value=>value+1);
  }catch(e){setError(e?.message||"The access declaration could not be recorded.");}
  finally{setBusy(false);}
 };
 const refresh=()=>{setReloadCount(value=>value+1);};
 const point=event=>{
  const canvas=canvasRef.current,rect=canvas.getBoundingClientRect();
  return{x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};
 main
 };
 const pointerDown=event=>{
  const canvas=canvasRef.current;if(!canvas||complete)return;
  drawingRef.current=true;canvas.setPointerCapture?.(event.pointerId);
  const p=point(event),context=canvas.getContext("2d");context.beginPath();context.moveTo(p.x,p.y);context.lineWidth=3;context.lineCap="round";context.lineJoin="round";context.strokeStyle="#111827";
 };
 const pointerMove=event=>{
  if(!drawingRef.current)return;
  const p=point(event),context=canvasRef.current?.getContext("2d");if(!context)return;
  context.lineTo(p.x,p.y);context.stroke();inkRef.current=true;setSignatureDrawn(true);
 };
 const pointerUp=()=>{drawingRef.current=false;};
 const clearSignature=()=>{
  const canvas=canvasRef.current;if(canvas)canvas.getContext("2d").clearRect(0,0,canvas.width,canvas.height);
  inkRef.current=false;setSignatureDrawn(false);
 };
 const submitDecision=async()=>{
  const row=rows[0];
  if(!row||!["AUTHORISED","REJECTED"].includes(decision)){setError("Choose one decision for the next signed payee row.");return;}
  if(decision==="REJECTED"&&!reason.trim()){setError("Enter a reason before rejecting this payee row.");return;}
  if(!inkRef.current){setError("Draw your signature before submitting this decision.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const current=auth.currentUser;if(!current?.uid)throw new Error("Your authenticated authoriser session is required.");
   const idToken=await current.getIdToken(true);
 fix/payment-bearer-full-document-lifecycle-20261228
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheet.id)+"/authorisation",{method:"POST",headers:{Authorization:"Bearer "+idToken,"X-Payment-Session":sessionToken,"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({sessionToken,decisions:payload,signature:{type:"drawn",value:canvasRef.current.toDataURL("image/png")}}),credentials:"omit",cache:"no-store"});

   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authorisation",{
    method:"POST",headers:{"Authorization":"Bearer "+idToken,"content-type":"application/json","Accept":"application/json"},
    body:JSON.stringify({decisions:[{signerId:row.signerId,decision,reason:reason.trim()}],signature:{type:"drawn",value:canvasRef.current.toDataURL("image/png")}}),
    credentials:"omit",cache:"no-store"
   });
 main
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway did not accept this row decision.");
   clearSignature();setDecision("");setReason("");
   if(data.allDecided===true){setComplete(true);setRows([]);setNotice("All signed payee rows have a recorded decision. This authorisation is complete.");setReloadCount(value=>value+1);}
   else{setNotice("Decision recorded and signed. The next signed payee row will appear in this same document.");setReloadCount(value=>value+1);}
  }catch(e){setError(e?.message||"The authorisation decision could not be recorded.");}
  finally{setBusy(false);}
 };
 fix/payment-bearer-full-document-lifecycle-20261228
 const signIn=async event=>{event.preventDefault();setAuthBusy(true);setAuthError("");try{await loginWithEmail(email,password);setPassword("");}catch(e){setAuthError(e?.message||"IRPA sign-in failed.");}finally{setAuthBusy(false);}};
 if(!authReady)return <main style={panel}><p role="status">Checking your IRPA sign-in…</p></main>;
 if(!user)return <main style={panel} data-payment-sheet-authoriser-login="true"><h2>Sign in to review the confidential Payment Sheet</h2><p>The invitation identifies the sheet only. It does not reveal payee details or authorise a payment. Sign in with the current assigned Executive Director or active ED delegate account.</p>{authError&&<p role="alert">{authError}</p>}<form onSubmit={signIn}><label htmlFor="payment-authoriser-email">IRPA registered email</label><input id="payment-authoriser-email" type="email" autoComplete="username" required value={email} onChange={event=>setEmail(event.target.value)} style={input}/><label htmlFor="payment-authoriser-password">Password</label><input id="payment-authoriser-password" type="password" autoComplete="current-password" required value={password} onChange={event=>setPassword(event.target.value)} style={input}/><button type="submit" style={{...button,marginTop:12}} disabled={authBusy}>{authBusy?"Signing in…":"Sign in"}</button></form></main>;


 if(!validSheetId)return <main style={panel} role="alert">This authoriser invitation is invalid. Ask the requester to resend the confidential Payment Sheet email.</main>;
 if(!authReady)return <main style={panel}><p role="status">Checking your IRPA sign-in…</p></main>;
 if(!user)return <main style={panel}>
  <h2>Sign in and continue to review the confidential Payment Sheet</h2>
  <p>The email link identifies this document only. It does not open the document or authorise a payment. Sign in with the IRPA account currently assigned as the Executive Director or active ED delegate.</p>
  {authError&&<p role="alert">{authError}</p>}
  {recoveryStep==="idle"&&<form onSubmit={signIn}>
   <label htmlFor="payment-authoriser-email">IRPA registered email</label>
   <input id="payment-authoriser-email" type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required style={input}/>
   <label htmlFor="payment-authoriser-password">Password</label>
   <input id="payment-authoriser-password" type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required style={input}/>
   <button type="submit" style={{...button,marginTop:12}} disabled={authBusy}>{authBusy?"Signing in…":"Sign in"}</button>
   <button type="button" style={{...button,background:"#4b5563",marginTop:12,marginLeft:8}} disabled={authBusy||!email.trim()} onClick={beginRecovery}>First-time setup / Forgot password</button>
  </form>}
  {recoveryStep==="otp"&&<section>
   <p>A mobile verification code was sent to {maskedPhone||"the registered mobile number"}. Enter it to continue with password setup or recovery.</p>
   <input aria-label="Mobile verification code" inputMode="numeric" autoComplete="one-time-code" value={recoveryCode} onChange={event=>setRecoveryCode(event.target.value)} style={input}/>
   <button type="button" style={{...button,marginTop:12}} disabled={authBusy||!/^\d{6}$/.test(recoveryCode)} onClick={finishRecovery}>{authBusy?"Verifying…":"Verify and email password setup link"}</button>
  </section>}
  {recoveryStep==="sent"&&<p role="status">Password setup/reset email sent. Complete it, return to this same invitation link, and sign in to continue with this Payment Sheet.</p>}
  <div id="password-reset-recaptcha"/>
 </main>;

 main
 return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Authoriser review — confidential Payment Sheet</h2>
  <p>Signed in as <strong>{user.email||user.uid}</strong>. The Gateway rechecks your current ED/delegation authority before every document read and decision.</p>
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
 fix/payment-bearer-full-document-lifecycle-20261228
  {notice&&!complete&&<p role="status">{notice}</p>}
  {sheet&&!loading&&<section>
   <p>Payment sheet: <strong>{sheet.title||"Payment Sheet"}</strong> · {sheet.period||""}</p>
   <p>Only payee rows already signed and verified by the Gateway are shown here. This invitation cannot open another sheet or another person’s signing copy.</p>
   {documentUrl?<PaymentSheetCompletePdfViewer src={documentUrl} label="Complete signed payment sheet"/>:<p role="status">The complete signed document will appear here immediately after a payee finalises signing.</p>}
   <button type="button" style={{...button,background:"#4b5563",marginBottom:10}} onClick={refreshRows} disabled={busy||complete}>Refresh signed payee rows and document</button>
   <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:520}}>
    <thead><tr><th style={{textAlign:"left",padding:8}}>Payee</th><th style={{textAlign:"left",padding:8}}>Amount</th><th style={{textAlign:"left",padding:8}}>Signed</th><th style={{textAlign:"left",padding:8}}>Decision</th></tr></thead>
    <tbody>{sheet.rows.map(row=><tr key={row.signerId}>
     <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td>
     <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.amount} {row.currency||""}</td>
     <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td>
     <td style={{padding:8,borderTop:"1px solid var(--border)"}}><select aria-label={"Decision for "+row.signerName} disabled={complete||busy} value={decisions[row.signerId]?.decision||""} onChange={event=>setDecisions(previous=>({...previous,[row.signerId]:{...previous[row.signerId],decision:event.target.value}}))} style={input}><option value="">Choose decision</option><option value="AUTHORISED">Authorise</option><option value="REJECTED">Reject</option></select>{decisions[row.signerId]?.decision==="REJECTED"&&<textarea aria-label={"Rejection reason for "+row.signerName} disabled={complete||busy} value={decisions[row.signerId]?.reason||""} onChange={event=>setDecisions(previous=>({...previous,[row.signerId]:{...previous[row.signerId],reason:event.target.value}}))} placeholder="Required reason" rows={2} style={{...input,marginTop:6}}/>}</td>
    </tr>)}</tbody>
   </table></div>
   {!complete&&<section style={{marginTop:18,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
    <h3>Draw your signature</h3><p>Sign below on this invitation page. A stored profile signature is never loaded or applied.</p>

  {notice&&<p role="status">{notice}</p>}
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
    <h3>Draw your signature</h3>
    <p>Your signature is required for this individual row. A saved profile signature is not loaded or applied.</p>
 main
    <canvas ref={canvasRef} width={900} height={240} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onPointerLeave={pointerUp} aria-label="Draw authoriser signature" style={{display:"block",width:"100%",height:160,border:"1px solid var(--border)",borderRadius:6,background:"#fff",touchAction:"none"}}/>
    <button type="button" style={{...button,background:"#4b5563",marginTop:8}} onClick={clearSignature} disabled={busy}>Clear signature</button>
    <button type="button" style={{...button,marginTop:8,marginLeft:8}} onClick={submitDecision} disabled={busy||!decision||!signatureDrawn}>{busy?"Recording decision…":"Sign and submit this row"}</button>
   </section>}
  </section>}
  <button type="button" style={{...button,background:"#4b5563",marginTop:14}} onClick={()=>logout()} disabled={busy}>Sign out</button>
 </main>;
}
