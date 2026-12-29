import React,{useCallback,useEffect,useRef,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {loginWithEmail} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import PaymentSheetCompletePdfViewer from "../components/PaymentSheetCompletePdfViewer.jsx";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:6};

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
  let cancelled=false;
  (async()=>{
   try{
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
   finally{if(!cancelled)setLoading(false);}
  })();
  return()=>{cancelled=true;};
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
 };
 useEffect(()=>{
  if(!sheet?.id||!sessionToken||complete)return;
  const timer=setInterval(()=>{void refreshRows();},10000);
  return()=>clearInterval(timer);
 },[sheet?.id,sessionToken,complete]);
 const pointerDown=event=>{
  const canvas=canvasRef.current;if(!canvas||complete)return;
  drawingRef.current=true;canvas.setPointerCapture?.(event.pointerId);
  const rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)*canvas.width/rect.width,y=(event.clientY-rect.top)*canvas.height/rect.height;
  const context=canvas.getContext("2d");context.beginPath();context.moveTo(x,y);context.lineWidth=3;context.lineCap="round";context.lineJoin="round";context.strokeStyle="#111827";
 };
 const pointerMove=event=>{
  if(!drawingRef.current)return;
  const canvas=canvasRef.current,rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)*canvas.width/rect.width,y=(event.clientY-rect.top)*canvas.height/rect.height;
  const context=canvas.getContext("2d");context.lineTo(x,y);context.stroke();inkRef.current=true;
 };
 const pointerUp=()=>{drawingRef.current=false;};
 const submit=async()=>{
  setError("");setNotice("");
  if(!sheet||!sessionToken||!gateway)throw new Error("The authorisation session is unavailable.");
  const rows=sheet.rows||[];
  const payload=rows.map(row=>({signerId:row.signerId,decision:decisions[row.signerId]?.decision||"",reason:String(decisions[row.signerId]?.reason||"").trim()}));
  if(payload.some(item=>!["AUTHORISED","REJECTED"].includes(item.decision))){setError("Select an authorisation decision for every signed payee row.");return;}
  if(payload.some(item=>item.decision==="REJECTED"&&!item.reason)){setError("Enter a reason for every rejected payee row.");return;}
  if(!inkRef.current){setError("Draw your signature in the signature box. A saved profile signature is not used here.");return;}
  setBusy(true);
  try{
   const current=auth.currentUser;if(!current?.uid)throw new Error("Your authenticated authoriser session is required.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheet.id)+"/authorisation",{method:"POST",headers:{Authorization:"Bearer "+idToken,"X-Payment-Session":sessionToken,"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({sessionToken,decisions:payload,signature:{type:"drawn",value:canvasRef.current.toDataURL("image/png")}}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The Gateway did not accept the authorisation decisions.");
   if(data.allDecided===true){setComplete(true);setSessionToken("");setNotice("All payee rows have a recorded decision. This invitation session is closed.");}
   else{setDecisions({});clearSignature();setSheet(previous=>({...previous,status:data.status||previous.status,rows:(previous.rows||[]).filter(row=>!payload.some(item=>item.signerId===row.signerId))}));setNotice("Decisions recorded. Refresh signed payee rows to review any later signatures.");}
  }catch(e){setError(e?.message||"The authorisation decision could not be recorded.");}
  finally{setBusy(false);}
 };
 const signIn=async event=>{event.preventDefault();setAuthBusy(true);setAuthError("");try{await loginWithEmail(email,password);setPassword("");}catch(e){setAuthError(e?.message||"IRPA sign-in failed.");}finally{setAuthBusy(false);}};
 if(!authReady)return <main style={panel}><p role="status">Checking your IRPA sign-in…</p></main>;
 if(!user)return <main style={panel} data-payment-sheet-authoriser-login="true"><h2>Sign in to review the confidential Payment Sheet</h2><p>The invitation identifies the sheet only. It does not reveal payee details or authorise a payment. Sign in with the current assigned Executive Director or active ED delegate account.</p>{authError&&<p role="alert">{authError}</p>}<form onSubmit={signIn}><label htmlFor="payment-authoriser-email">IRPA registered email</label><input id="payment-authoriser-email" type="email" autoComplete="username" required value={email} onChange={event=>setEmail(event.target.value)} style={input}/><label htmlFor="payment-authoriser-password">Password</label><input id="payment-authoriser-password" type="password" autoComplete="current-password" required value={password} onChange={event=>setPassword(event.target.value)} style={input}/><button type="submit" style={{...button,marginTop:12}} disabled={authBusy}>{authBusy?"Signing in…":"Sign in"}</button></form></main>;
 return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Authoriser review — confidential payment sheet</h2>
  {loading&&<p role="status">Opening the secure authoriser invitation…</p>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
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
    <canvas ref={canvasRef} width={900} height={240} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onPointerLeave={pointerUp} aria-label="Draw authoriser signature" style={{display:"block",width:"100%",height:160,border:"1px solid var(--border)",borderRadius:6,background:"#fff",touchAction:"none"}}/>
    <button type="button" style={{...button,background:"#4b5563",marginTop:8}} onClick={clearSignature} disabled={busy}>Clear signature</button>
   </section>}
   {complete?<p role="status">{notice||"Your authorisation decisions have been recorded."}</p>:<button type="button" style={{...button,marginTop:14}} onClick={submit} disabled={busy||!sheet.rows.length}>{busy?"Recording decisions…":"Submit authorisation decisions"}</button>}
  </section>}
  {!loading&&!sheet&&!error&&<p role="alert">This authoriser invitation is unavailable.</p>}
 </main>;
}
