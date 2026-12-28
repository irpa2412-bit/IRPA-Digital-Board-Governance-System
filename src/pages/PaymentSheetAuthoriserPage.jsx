import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged,signOut} from "firebase/auth";
import {auth} from "../firebase/config";
import {loginWithEmail,loginWithGoogle} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import PaymentSheetAuthorisationInbox from "./PaymentSheetAuthorisationInbox.jsx";

const ACCESS_DECLARATION_VERSION="IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0";
const ACCESS_DECLARATION_TEXT="I confirm that I am entering the Payment Sheet authorisation category as the selected Executive Director or current ED delegate. I understand that the Gateway verifies my signed-in identity and current authority before opening this confidential document or accepting a decision.";
const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"18px auto",padding:18,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:10,border:"1px solid var(--border)",borderRadius:7,background:"var(--surface)",color:"var(--text)"};

export default function PaymentSheetAuthoriserPage({sheetId=""}={}){
 const [user,setUser]=useState(auth.currentUser||null),[email,setEmail]=useState(String(auth.currentUser?.email||"")),[password,setPassword]=useState("");
 const [loading,setLoading]=useState(Boolean(auth.currentUser)),[needsDeclaration,setNeedsDeclaration]=useState(false),[declared,setDeclared]=useState(false),[checkedDeclaration,setCheckedDeclaration]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const inspect=useCallback(async(current)=>{
  if(!current||!sheetId||!gateway){setLoading(false);setNeedsDeclaration(false);setDeclared(false);return;}
  setLoading(true);setError("");setMessage("");
  try{
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open",{
    headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(response.status===428&&data.code==="PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED"){
    setNeedsDeclaration(true);setDeclared(false);setCheckedDeclaration(false);return;
   }
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This invitation is not assigned to the signed-in authoriser.");
   setNeedsDeclaration(false);setDeclared(true);setCheckedDeclaration(false);
   setMessage("The Gateway verified your current authorisation and opened the linked Payment Sheet.");
  }catch(e){setNeedsDeclaration(false);setDeclared(false);setError(e?.message||"The Payment Sheet could not be opened for this account.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{
  const unsubscribe=onAuthStateChanged(auth,current=>{
   setUser(current||null);setEmail(String(current?.email||""));setPassword("");
   if(current)void inspect(current);
   else{setLoading(false);setNeedsDeclaration(false);setDeclared(false);setError("");}
  });
  return()=>unsubscribe();
 },[inspect]);
 const signIn=async method=>{
  if(busy)return;
  setBusy(true);setError("");setMessage("");
  try{
   const address=String(email||"").trim().toLowerCase();
   if(!address)throw new Error("Enter the email address of the selected authoriser.");
   const account=method==="google"?await loginWithGoogle(address):await loginWithEmail(address,password);
   if(!account?.uid)throw new Error("Firebase did not return a signed-in account.");
   setUser(account);setEmail(String(account.email||address));setPassword("");
   await inspect(account);
  }catch(e){setError(e?.message||"Authoriser sign-in failed.");}
  finally{setBusy(false);}
 };
 const acceptDeclaration=async()=>{
  if(!user||busy||!checkedDeclaration)return;
  setBusy(true);setError("");setMessage("");
  try{
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/access-declaration",{
    method:"POST",
    headers:{Authorization:"Bearer "+await user.getIdToken(true),"content-type":"application/json",Accept:"application/json"},
    body:JSON.stringify({accepted:true,version:ACCESS_DECLARATION_VERSION,text:ACCESS_DECLARATION_TEXT}),
    credentials:"omit",cache:"no-store"
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The access-category declaration was not accepted.");
   await inspect(user);
  }catch(e){setError(e?.message||"The access-category declaration failed.");}
  finally{setBusy(false);}
 };
 const changeAccount=async()=>{setError("");setMessage("");await signOut(auth);};
 if(!sheetId)return <main style={panel} role="alert">This authoriser invitation is invalid. Ask the requester for a new secure email link.</main>;
 if(loading)return <main style={panel} data-payment-sheet-authoriser-page="true"><h2>Payment Sheet authorisation</h2><p role="status">Verifying sign-in and the selected current authority before opening the document…</p></main>;
 if(!user)return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Payment Sheet authorisation — sign in</h2>
  <p>This email link identifies the Payment Sheet only. It does not grant access. Sign in with the account currently selected as the Executive Director or an active ED delegate; the Gateway verifies the UID before showing any document details.</p>
  <form onSubmit={event=>{event.preventDefault();void signIn("email");}} style={{display:"grid",gap:10}}>
   <label>Email address<input aria-label="Authoriser email address" style={input} type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required/></label>
   <label>Password<input aria-label="Authoriser password" style={input} type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required/></label>
   <button type="submit" style={button} disabled={busy||!email.trim()||!password}>{busy?"Signing in…":"Sign in and continue"}</button>
   <button type="button" style={{...button,background:"#4b5563"}} disabled={busy||!email.trim()} onClick={()=>void signIn("google")}>Continue with Google</button>
  </form>
  {error&&<p role="alert">{error}</p>}
 </main>;
 if(error&&!needsDeclaration&&!declared)return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Payment Sheet authorisation — access refused</h2><p role="alert">{error}</p>
  <p>No document details have been displayed. Use the currently selected authoriser account or ask the requester to correct the assignment.</p>
  <button type="button" style={button} onClick={()=>void changeAccount()}>Sign out and use another account</button>
 </main>;
 if(needsDeclaration&&!declared)return <main style={panel} data-payment-sheet-authoriser-page="true" data-testid="payment-sheet-authoriser-access-category">
  <span className="eyebrow">ACCESS CATEGORY GATE</span>
  <h2>Payment Sheet authorisation</h2>
  <p>Signed in as <strong>{user.email}</strong>. Before the confidential document opens, confirm the access category and declaration below. The Gateway has not disclosed the document yet.</p>
  <section style={{border:"1px solid var(--border)",borderRadius:9,padding:14,background:"var(--surface)"}}>
   <h3 style={{marginTop:0}}>Access category: Executive Director / active ED delegate</h3>
   <p>{ACCESS_DECLARATION_TEXT}</p>
   <label style={{display:"flex",alignItems:"flex-start",gap:9}}>
    <input aria-label="Accept Payment Sheet authorisation access declaration" type="checkbox" checked={checkedDeclaration} onChange={event=>setCheckedDeclaration(event.target.checked)}/>
    <span>I have read and accept this access-category declaration.</span>
   </label>
   <button type="button" style={{...button,marginTop:12}} disabled={!checkedDeclaration||busy} onClick={()=>void acceptDeclaration()}>{busy?"Verifying declaration…":"Confirm declaration and open document"}</button>
  </section>
  {error&&<p role="alert">{error}</p>}
 </main>;
 if(declared&&!needsDeclaration)return <main data-payment-sheet-authoriser-page="true">
  <div style={{...panel,marginBottom:10}}><p role="status">Verified access category: Payment Sheet authoriser · {user.email}</p></div>
  <PaymentSheetAuthorisationInbox sheetId={sheetId}/>
 </main>;
 return <main style={panel} role="status">The Payment Sheet authorisation route is checking the current account.</main>;
}
