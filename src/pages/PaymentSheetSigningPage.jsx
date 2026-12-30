import React,{useCallback,useEffect,useRef,useState} from "react";
import {auth} from "../firebase/config";
import {sendEmailVerification,signOut} from "firebase/auth";
import {loginWithEmail,loginWithGoogle,registerWithEmail} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";
import bankDirectoryData from "../data/payment/east-africa-bank-directory.json";
import mobileMoneyProvidersData from "../data/payment/mobile-money-providers.json";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:"1px solid var(--border)",borderRadius:7,background:"var(--focus)",color:"var(--surface)",fontWeight:700,cursor:"pointer"};
export default function PaymentSheetSigningPage({signerToken="",ownerSheetId=""}){
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[needsVerification,setNeedsVerification]=useState(false),[sendingVerification,setSendingVerification]=useState(false);
 const [authenticated,setAuthenticated]=useState(Boolean(auth.currentUser)),[authEmail,setAuthEmail]=useState(String(auth.currentUser?.email||"")),[authPassword,setAuthPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[authMessage,setAuthMessage]=useState("");
 const [signer,setSigner]=useState(null),[sessionToken,setSessionToken]=useState(""),[pdfUrl,setPdfUrl]=useState(""),[signature,setSignature]=useState(""),[showSignaturePad,setShowSignaturePad]=useState(false),[consent,setConsent]=useState(false),[submitting,setSubmitting]=useState(false),[signed,setSigned]=useState(false),[collection,setCollection]=useState(null),[ownerSessionToken,setOwnerSessionToken]=useState(""),[ownerSourceUrl,setOwnerSourceUrl]=useState(""),[ownerCompiledUrl,setOwnerCompiledUrl]=useState(""),[particulars,setParticulars]=useState({}),[particularsReady,setParticularsReady]=useState(false),[confirmParticulars,setConfirmParticulars]=useState(false);
 const [payerMethodDrafts,setPayerMethodDrafts]=useState({}),[savingPayerMethodId,setSavingPayerMethodId]=useState(""),[authoriserEmail,setAuthoriserEmail]=useState(""),[authoriserReason,setAuthoriserReason]=useState(""),[authoriserBusy,setAuthoriserBusy]=useState(false),[authoriserMessage,setAuthoriserMessage]=useState(""),[managingInvitationId,setManagingInvitationId]=useState(""),[resendingAuthoriserNoticeId,setResendingAuthoriserNoticeId]=useState("");
 const bankCountries=bankDirectoryData.countries||[];
 const [bankCountry,setBankCountry]=useState("TZ");
 const bankDirectory=bankDirectoryData.entries||[];
 const ownerAssetsRef=useRef({sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""}),refreshInFlightRef=useRef(false);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const mobileProviders=mobileMoneyProvidersData.countries.find(country=>country.code===bankCountry)?.providers||[];
 const refresh=useCallback(async({silent=false}={})=>{
  if(refreshInFlightRef.current)return;
  refreshInFlightRef.current=true;
  if(!silent)setLoading(true);setError("");setNeedsVerification(false);if(!silent){setCollection(null);setSigner(null);setSessionToken("");setSigned(false);}
  try{
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   if(signerToken){
    setAuthenticated(true);
    const parts=String(signerToken||"").split(".");
    if(parts.length!==3)throw new Error("The signer invitation link is invalid.");
    const [sheetId,signerId]=parts;
    const opened=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/open",{method:"POST",headers:{"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({token:signerToken}),credentials:"omit",cache:"no-store"});
    const openData=await opened.json().catch(()=>({}));
    if(!opened.ok||openData.ok!==true)throw new Error(openData.error||"This signer invitation is unavailable.");
    const activeSession=String(openData.signer?.sessionToken||"");
    if(!activeSession)throw new Error("The item-scoped signing session was not created.");
    const copy=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/copy.pdf",{headers:{"X-Payment-Session":activeSession,Accept:"application/pdf"},credentials:"omit",cache:"no-store"});
    if(!copy.ok)throw new Error("The signer-specific PDF is unavailable.");
    const bytes=new Uint8Array(await copy.arrayBuffer());
    if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("The Gateway did not return a valid signer PDF.");
    setPdfUrl(URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})));
    const signerPaymentMethod=String(openData.signer.paymentMethod||openData.signer.particulars?.paymentMethod||"").toLowerCase();
    setSigner({...openData.signer,paymentMethod:signerPaymentMethod,sheetId,signerId});
    setSessionToken(activeSession);
    setParticulars({...openData.signer.particulars,paymentMethod:signerPaymentMethod});
    setParticularsReady(openData.signer.particularsReady===true);setConfirmParticulars(false);
    try{window.history.replaceState({},document.title,window.location.pathname+window.location.hash);}catch{}
    return;
   }
   await auth.authStateReady?.();
   const current=auth.currentUser;if(!current){setAuthenticated(false);setLoading(false);return;}
   setAuthenticated(true);
   if(!silent)await current.reload();
   if(current.emailVerified!==true){setNeedsVerification(true);return;}
   const idToken=await current.getIdToken(!silent),headers={Authorization:"Bearer "+idToken,Accept:"application/json"};
   if(ownerSheetId){
    const collectionUrl=gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/collection";
    const collectionHeaders=ownerSessionToken?{...headers,"X-Payment-Session":ownerSessionToken}:headers;
    let response=await fetch(collectionUrl,{headers:collectionHeaders,credentials:"omit",cache:"no-store"});
    let data=await response.json().catch(()=>({}));
    if(response.status===401&&data.code==="PAYMENT_SHEET_OWNER_SESSION_EXPIRED"){
     setOwnerSessionToken("");
     response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/collection",{headers,credentials:"omit",cache:"no-store"});
     data=await response.json().catch(()=>({}));
    }
    if(!response.ok||data.ok!==true)throw new Error(data.error||"The owner collection is unavailable to this verified account.");
    const activeOwnerSession=String(data.sessionToken||ownerSessionToken||"");
    if(data.sessionToken)setOwnerSessionToken(data.sessionToken);
    const fullHeaders={...headers,"X-Payment-Session":activeOwnerSession};
    const sourceHash=String(data.sourceHash||""),compiledHash=String(data.compiledSheetHash||sourceHash);
    if(!/^[a-f0-9]{64}$/i.test(sourceHash)||!/^[a-f0-9]{64}$/i.test(compiledHash))throw new Error("The owner collection did not provide valid PDF version hashes.");
    const readPdf=async (asset,expectedHash)=>{
     const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/"+asset+".pdf",{headers:fullHeaders,credentials:"omit",cache:"no-store"});
     if(!response.ok)throw new Error("The authorised full payment-sheet PDF is unavailable.");
     const bytes=new Uint8Array(await response.arrayBuffer());
     if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid full payment-sheet PDF.");
     const digest=await crypto.subtle.digest("SHA-256",bytes),hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
     if(hash!==expectedHash||response.headers.get("x-document-sha256")!==hash)throw new Error("The payment-sheet PDF hash check failed.");
     return URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
    };
    let sourceUrl=ownerAssetsRef.current.sourceUrl,compiledUrl=ownerAssetsRef.current.compiledUrl;
    if(sourceHash!==ownerAssetsRef.current.sourceHash||!sourceUrl){
     const next=await readPdf("source",sourceHash);
     if(sourceUrl)URL.revokeObjectURL(sourceUrl);
     sourceUrl=next;ownerAssetsRef.current.sourceUrl=next;ownerAssetsRef.current.sourceHash=sourceHash;
     setOwnerSourceUrl(next);
    }
    if(compiledHash===sourceHash){
     if(compiledUrl&&compiledUrl!==sourceUrl)URL.revokeObjectURL(compiledUrl);
     compiledUrl=sourceUrl;ownerAssetsRef.current.compiledUrl=sourceUrl;ownerAssetsRef.current.compiledHash=compiledHash;
     setOwnerCompiledUrl(sourceUrl);
    }else if(compiledHash!==ownerAssetsRef.current.compiledHash||!compiledUrl){
     const next=await readPdf("compiled",compiledHash);
     if(compiledUrl&&compiledUrl!==sourceUrl)URL.revokeObjectURL(compiledUrl);
     compiledUrl=next;ownerAssetsRef.current.compiledUrl=next;ownerAssetsRef.current.compiledHash=compiledHash;
     setOwnerCompiledUrl(next);
    }
    setCollection(data);setAuthoriserEmail(String(data.authoriserEmail||""));return;
   }
   const parts=String(signerToken||"").split(".");
   if(parts.length!==3)throw new Error("The signer invitation link is invalid.");
   const [sheetId,signerId]=parts;
   const opened=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/open",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({token:signerToken}),credentials:"omit",cache:"no-store"});
   const openData=await opened.json().catch(()=>({}));
   if(!opened.ok||openData.ok!==true)throw new Error(openData.error||"This signer invitation is unavailable.");
   const activeSession=String(openData.signer?.sessionToken||"");
   if(!activeSession)throw new Error("The verified signing session was not created.");
   const copy=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/copy.pdf",{headers:{...headers,"X-Payment-Session":activeSession},credentials:"omit",cache:"no-store"});
   if(!copy.ok)throw new Error("The signer-specific PDF is unavailable.");
   const bytes=new Uint8Array(await copy.arrayBuffer());
   if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("The Gateway did not return a valid signer PDF.");
   setPdfUrl(URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})));
   const signerPaymentMethod=String(openData.signer.paymentMethod||openData.signer.particulars?.paymentMethod||"").toLowerCase();
   const preserveUnsavedSignerInput=silent&&openData.signer.particularsMode==="signer"&&openData.signer.particularsReady!==true;
   setSigner(previous=>({...openData.signer,paymentMethod:preserveUnsavedSignerInput?String(previous?.paymentMethod||signerPaymentMethod).toLowerCase():signerPaymentMethod,sheetId,signerId}));
   setSessionToken(activeSession);
   setParticulars(previous=>preserveUnsavedSignerInput
    ?({...openData.signer.particulars,...previous,paymentMethod:String(previous.paymentMethod||signerPaymentMethod).toLowerCase()})
    :({...openData.signer.particulars,paymentMethod:signerPaymentMethod}));
   setParticularsReady(openData.signer.particularsReady===true);setConfirmParticulars(false);
  }catch(e){setError(e?.message||"The payment-sheet link could not be opened.");}
  finally{refreshInFlightRef.current=false;setLoading(false);}
 },[gateway,ownerSheetId,signerToken,ownerSessionToken]);
 useEffect(()=>{refresh();},[refresh]);
 const assignAuthoriser=async()=>{
  setError("");setAuthoriserMessage("");
  const email=authoriserEmail.trim().toLowerCase();
  if(!/^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$/.test(email)){setError("Enter a valid authoriser email.");return;}
  setAuthoriserBusy(true);
  try{
   const current=auth.currentUser;if(!current||!ownerSheetId)throw new Error("Open the requester’s verified owner link before assigning an authoriser.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/authoriser",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({email,reason:authoriserReason.trim()}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The authoriser assignment could not be recorded.");
   setAuthoriserMessage(data.authoriserStatus==="ASSIGNED"?"Authoriser assigned. The verified current ED or ED delegate can now review signed rows.":"No authoriser found for that email. Check the address or enter another authorised officer.");
   await refresh({silent:true});
  }catch(e){setError(e?.message||"The authoriser assignment failed.");}
  finally{setAuthoriserBusy(false);}
 };
 const bankQuery=String(particulars.bankName||"").trim();
 const bankSuggestions=bankQuery.length>=2?bankDirectory.filter(row=>row.countryCode===bankCountry&&row.name.toLowerCase().includes(bankQuery.toLowerCase())).slice(0,10):[];
 const swiftValue=String(particulars.swiftCode||"").trim().toUpperCase();
 const swiftFormatValid=/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(swiftValue);
 const swiftRecognised=bankDirectory.some(row=>row.countryCode===bankCountry&&row.swiftCode===swiftValue);
 const swiftWarning=swiftValue&&!swiftFormatValid?"SWIFT/BIC format is not valid. Check the characters and length; manual entry remains available.":swiftValue&&bankCountry&&swiftValue.slice(4,6)!==bankCountry?"The SWIFT/BIC country segment differs from the selected bank country; verify the code.":swiftValue&&!swiftRecognised?"This code is not in the selected country's directory. Manual entry is allowed; verify it with your bank.":"";
 const selectBankRecord=bank=>{setParticulars(previous=>({...previous,swiftCode:bank.swiftCode}));};
 useEffect(()=>{if(!ownerSheetId)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[ownerSheetId,refresh]);
 useEffect(()=>{if(!ownerSheetId)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[ownerSheetId,refresh]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);
 useEffect(()=>()=>{const assets=new Set([ownerAssetsRef.current.sourceUrl,ownerAssetsRef.current.compiledUrl].filter(Boolean));for(const asset of assets)URL.revokeObjectURL(asset);ownerAssetsRef.current={sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""};},[]);
 const manageSignerInvitation=async(row,action)=>{
  if(!ownerSheetId||!row?.signerId)return;
  const current=auth.currentUser;if(!current){setError("Sign in as the requester to manage payee invitations.");return;}
  setManagingInvitationId(row.signerId);setError("");
  try{
   const endpoint=action==="revoke"?"revoke":"replace";
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/invitation/"+endpoint,{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),...(ownerSessionToken?{"X-Payment-Session":ownerSessionToken}:{}),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The payee invitation could not be "+endpoint+"d.");
   setAuthoriserMessage(action==="revoke"?"Payee invitation revoked. The previous link no longer works.":data.deliveryStatus==="SENT"?"A replacement payee link was sent. The previous link no longer works.":"Replacement link created, but email delivery failed. Retry the replacement.");
   await refresh({silent:true});
  }catch(e){setError(e?.message||"Payee invitation management failed.");}
  finally{setManagingInvitationId("");}
 };
 const assignRequesterPaymentMethod=async row=>{
  const selected=String(payerMethodDrafts[row.signerId]||"").trim().toLowerCase();
  if(!["bank_account","mobile_money"].includes(selected)){setError("Select bank transfer or mobile money for this payee.");return;}
  setSavingPayerMethodId(row.signerId);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the requester/payer.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/payment-method",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json",...(ownerSessionToken?{"X-Payment-Session":ownerSessionToken}:{})},body:JSON.stringify({paymentMethod:selected}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The payer-selected method could not be saved.");
   setPayerMethodDrafts(previous=>{const next={...previous};delete next[row.signerId];return next;});
   await refresh({silent:true});
  }catch(e){setError(e?.message||"The payee method could not be assigned.");}
  finally{setSavingPayerMethodId("");}
 };
 const resendAuthoriserNotice=async row=>{
  if(!ownerSheetId||!row?.signerId)return;
  setResendingAuthoriserNoticeId(row.signerId);setError("");setAuthoriserMessage("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the verified requester before resending the authoriser notice.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/authoriser/notices/"+encodeURIComponent(row.signerId)+"/resend",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),"content-type":"application/json",Accept:"application/json"},credentials:"omit",cache:"no-store",body:"{}"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The authoriser notice could not be resent.");
   setAuthoriserMessage(data.deliveryStatus==="SENT"?"Authoriser notice sent to the currently verified ED/delegate.":("Authoriser notice delivery failed; retry remains available. "+String(data.lastErrorCode||"")));
   await refresh({silent:true});
  }catch(error){setError(error?.message||"Authoriser notice resend failed.");}
  finally{setResendingAuthoriserNoticeId("");}
 };
 const downloadRequesterDocument=async(row,kind)=>{
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the requester to retrieve payment documents.");
   const token=await current.getIdToken(true),route=kind==="signed"?"requester-signed":"requester-payment-details";
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/"+route+"/"+encodeURIComponent(row.signerId)+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok)throw new Error("The requester-only payment document is not available yet.");
   const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid requester PDF.");
   const blobUrl=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),link=document.createElement("a");link.href=blobUrl;link.download=kind==="signed"?"IRPA-signed-payment-document.pdf":"IRPA-payment-particulars.pdf";link.click();URL.revokeObjectURL(blobUrl);
  }catch(error){setError(error?.message||"Requester document download failed.");}
 };
 const sendVerification=async()=>{
  setSendingVerification(true);setError("");
  try{const current=auth.currentUser;if(!current)throw new Error("Sign in before verifying your email.");await sendEmailVerification(current);setError("A Firebase verification email was sent. Open it, then return here and refresh.");}
  catch(e){setError(e?.message||"The verification email could not be sent.");}
  finally{setSendingVerification(false);}
 };
 const switchInvitationAccount=async()=>{
  try{
   await signOut(auth);
   setAuthenticated(false);setNeedsVerification(false);setSigner(null);setSessionToken("");setSigned(false);
   setCollection(null);setOwnerSessionToken("");setError("");setAuthMessage("");
  }catch(e){setError(e?.message||"Unable to switch to the invited email account.");}
 };
 const signInInvitedEmail=async()=>{
  setAuthBusy(true);setError("");setAuthMessage("");
  try{
   const email=String(authEmail||"").trim().toLowerCase();
   if(!email||!authPassword)throw new Error("Enter the email address that received the link and its password.");
   const account=await loginWithEmail(email,authPassword);
   if(String(account?.email||"").trim().toLowerCase()!==email)throw new Error("Sign in with the exact email address that received this link.");
   await account.reload?.();
   setAuthenticated(true);setAuthPassword("");
   if(account.emailVerified!==true){setNeedsVerification(true);setAuthMessage("Email verification is required before the payment sheet can be opened.");}
   else await refresh();
  }catch(e){setError(e?.message||"Sign-in failed. Use the email address that received this link.");}
  finally{setAuthBusy(false);}
 };
 const createInvitedEmailAccount=async()=>{
  setAuthBusy(true);setError("");setAuthMessage("");
  try{
   const email=String(authEmail||"").trim().toLowerCase();
   if(!email||String(authPassword||"").length<6)throw new Error("Enter the invited email address and a password of at least six characters.");
   const account=await registerWithEmail(email,authPassword);
   if(String(account?.email||"").trim().toLowerCase()!==email)throw new Error("The new account email does not match the invited address.");
   setAuthenticated(true);setNeedsVerification(true);setAuthPassword("");
   setAuthMessage("A Firebase verification email has been sent. Verify this same email address, then return here and refresh. No IRPA Signature Profile is required.");
  }catch(e){setError(e?.message||"A verified email account could not be created.");}
  finally{setAuthBusy(false);}
 };
 const signInWithGoogleForInvitation=async()=>{
  setAuthBusy(true);setError("");setAuthMessage("");
  try{
   const email=String(authEmail||"").trim().toLowerCase();
   if(!email)throw new Error("Enter the email address that received this link.");
   const account=await loginWithGoogle(email);
   if(String(account?.email||"").trim().toLowerCase()!==email)throw new Error("Continue with the Google account that received this link.");
   await account.reload?.();
   setAuthenticated(true);
   if(account.emailVerified!==true){setNeedsVerification(true);setAuthMessage("Verify the invited email address before continuing.");}
   else await refresh();
  }catch(e){setError(e?.message||"Google sign-in failed.");}
  finally{setAuthBusy(false);}
 };
 const saveSignerParticulars=async()=>{
  setError("");
  try{
   const submittedParticulars={...particulars,paymentMethod:String(signer?.paymentMethod||particulars.paymentMethod||"").toLowerCase()};
   if(!["bank_account","mobile_money"].includes(submittedParticulars.paymentMethod))throw new Error("The requester has not selected a valid payment method. Contact the requester before continuing.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/particulars",{method:"POST",headers:{"X-Payment-Session":sessionToken,"content-type":"application/json"},body:JSON.stringify({particulars:submittedParticulars}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"Payment particulars could not be saved.");
   setParticularsReady(true);setConfirmParticulars(false);setSigner(value=>({...value,paymentMethod:submittedParticulars.paymentMethod,particularsReady:true,particularsVersion:Number(data.particularsVersion||value.particularsVersion||0)}));setShowSignaturePad(true);
  }catch(e){setError(e?.message||"Payment particulars could not be saved.");}
 };
 const submitSignature=async()=>{
  setSubmitting(true);setError("");
  try{
   if(!signature.startsWith("data:image/png;base64,"))throw new Error("Draw or type your signature before submitting.");
   if(!consent)throw new Error("Confirm your consent to sign electronically.");
   if(!particularsReady||!confirmParticulars)throw new Error("Confirm your payment particulars before signing.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/sign",{method:"POST",headers:{"X-Payment-Session":sessionToken,"content-type":"application/json"},body:JSON.stringify({signature:{type:"drawn",value:signature},consent:true,confirmParticulars:true,particularsVersion:signer.particularsVersion}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true){if(data.code==="PAYMENT_PARTICULARS_CHANGED"){await refresh({silent:true});setConfirmParticulars(false);}throw new Error(data.error||"The signature was not accepted.");}
   setSigned(true);setPdfUrl("");setSigner(value=>({...value,status:"SIGNED",signedAt:data.signedAt}));setError(data.notificationStatus==="FAILED"?"The signature was saved, but the owner notification failed. The owner collection page remains available.":"");
  }catch(e){setError(e?.message||"The payment-sheet signature could not be submitted.");}
  finally{setSubmitting(false);}
 };
 return <main style={panel} data-payment-sheet-signing-page="true">
  <h2>{ownerSheetId?"Payer confirmation — payment sheet":"Payee signing — payment sheet"}</h2>
  {loading&&<p role="status">Checking the secure invitation and loading the payment-signing pane…</p>}
  {!authenticated&&!loading&&<section style={{display:"grid",gap:10,border:"1px solid var(--border)",borderRadius:8,padding:14}}>
   <h3 style={{margin:0}}>Open your secure payment link</h3>
   <p style={{margin:"2px 0"}}>{ownerSheetId?"You are the payer/requester. Sign in using the verified email address that received this confirmation link to review the payee particulars before the intended payment.":"You are the payee. Sign in using the verified email address that received this link. You do not need an IRPA Signature Profile; a verified email account is sufficient."}</p>
   <label>Email address<input type="email" autoComplete="username" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/></label>
   <label>Password<input type="password" autoComplete="current-password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/></label>
   <button style={button} type="button" disabled={authBusy||!authEmail.trim()||!authPassword} onClick={signInInvitedEmail}>{authBusy?"Signing in…":"Sign in and open payment pane"}</button>
   <button style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} type="button" disabled={authBusy||!authEmail.trim()||authPassword.length<6} onClick={createInvitedEmailAccount}>Create email account and verify</button>
   <button style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} type="button" disabled={authBusy||!authEmail.trim()} onClick={signInWithGoogleForInvitation}>Continue with Google</button>
   {authMessage&&<p role="status">{authMessage}</p>}
  </section>}
  {needsVerification&&<section><p>Verify the email address on your signed-in account before viewing this payment sheet.</p><button style={button} type="button" disabled={sendingVerification} onClick={sendVerification}>{sendingVerification?"Sending verification…":"Send email verification"}</button><button style={{...button,marginLeft:8}} type="button" onClick={refresh}>I have verified — refresh</button></section>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {ownerSheetId&&authenticated&&(error||needsVerification)&&<button type="button" style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} onClick={switchInvitationAccount}>Use another email address</button>}
  {collection&&<section><p role="note">This is the payer’s pre-payment confirmation view. Review the signed payee particulars before the intended payment; this page does not approve or execute a transfer.</p><p>For any earlier unsigned row without a payment method, choose the method here before the payee can enter particulars or sign.</p><h3>{collection.title||"Payment sheet"} · {collection.period||""}</h3><p>Status: <strong>{collection.status}</strong></p><p>Authoriser: <strong>{collection.authoriserStatus==="ASSIGNED"?collection.authoriserEmail:collection.authoriserStatus==="NOT_FOUND"?"Authorizer not found":"No authoriser assigned"}</strong></p>{authoriserMessage&&<p role="status">{authoriserMessage}</p>}{collection.canReassignAuthoriser&&<section aria-label="Assign or replace Payment Sheet authoriser" style={{display:"grid",gap:8,border:"1px solid var(--border)",borderRadius:8,padding:12,margin:"12px 0"}}><h4 style={{margin:0}}>Assign authoriser</h4><p style={{margin:0}}>At least one payee has signed. Enter the current Executive Director’s Employee Register email or an employee email with an active ED-issued Payment Sheet approver delegation. An unregistered or unauthorised email returns as “No authoriser”; payee signing is not interrupted.</p><label>Authoriser email<input aria-label="Owner link replacement authoriser email" type="email" value={authoriserEmail} onChange={event=>setAuthoriserEmail(event.target.value)} style={{width:"100%",maxWidth:440,boxSizing:"border-box",padding:9}}/></label><label>Reason for assigning or replacing the authoriser<textarea aria-label="Owner link authoriser assignment reason" value={authoriserReason} onChange={event=>setAuthoriserReason(event.target.value)} maxLength={2000} rows={3} style={{width:"100%",boxSizing:"border-box",padding:9,background:"var(--surface)",color:"var(--text)",border:"1px solid var(--border)"}}/></label><button type="button" style={button} disabled={authoriserBusy||!authoriserEmail.trim()||!authoriserReason.trim()} onClick={assignAuthoriser}>{authoriserBusy?"Checking…":"Assign authoriser"}</button>{authoriserMessage&&<p role="status">{authoriserMessage}</p>}</section>}{!collection.canReassignAuthoriser&&collection.authoriserStatus!=="ASSIGNED"&&<p role="status">No authoriser is assigned. Once a payee signs, this owner link returns here so you can assign an authorised officer.</p>}<h4>Full source payment sheet</h4>{ownerSourceUrl&&<iframe title="Full source payment sheet" src={ownerSourceUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<h4>Compiled requester-layout sheet</h4>{ownerCompiledUrl&&<iframe title="Compiled requester-layout payment sheet" src={ownerCompiledUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}><thead><tr><th style={{textAlign:"left",padding:8}}>Payee</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Payer-selected method</th><th style={{textAlign:"left",padding:8}}>Payment status</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Authoriser notice</th><th style={{textAlign:"left",padding:8}}>Invitation</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead><tbody>{collection.rows.map(row=><tr key={row.signerId}><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="AUTHORISED"?"Authorised":row.status==="REJECTED"?"Rejected":row.status==="SIGNED"||row.status==="PAID"?"Signed":"Pending"}{row.status==="REJECTED"&&row.rejectionReason&&<p style={{margin:"4px 0 0",fontSize:12}}>Remarks: {row.rejectionReason}</p>}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.paymentMethod==="mobile_money"?"Mobile money":row.paymentMethod==="bank_account"?"Bank transfer":row.methodAssignmentAvailable?<div style={{display:"grid",gap:6}}><select aria-label={"Payment method for "+row.signerName} value={payerMethodDrafts[row.signerId]||""} onChange={e=>setPayerMethodDrafts(previous=>({...previous,[row.signerId]:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select method</option><option value="bank_account">Bank transfer</option><option value="mobile_money">Mobile money</option></select><button type="button" style={button} disabled={savingPayerMethodId===row.signerId||!payerMethodDrafts[row.signerId]} onClick={()=>assignRequesterPaymentMethod(row)}>{savingPayerMethodId===row.signerId?"Saving…":"Set method"}</button></div>:"Not available"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="PAID"?"Paid":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}><div style={{display:"grid",gap:5}}><strong>{row.authoriserNoticeStatus||"NOT_RECORDED"}</strong>{row.authoriserNoticeLastAttemptAt&&<small>Last attempt: {row.authoriserNoticeLastAttemptAt}</small>}{collection.authoriserStatus==="ASSIGNED"&&["SIGNED","AUTHORISED","REJECTED","PAID"].includes(row.status)&&<button type="button" style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} disabled={resendingAuthoriserNoticeId===row.signerId} onClick={()=>resendAuthoriserNotice(row)}>{resendingAuthoriserNoticeId===row.signerId?"Sending…":row.authoriserNoticeStatus==="SENT"?"Resend notice":"Retry notice"}</button>}</div></td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.canManageInvitation?<div style={{display:"grid",gap:5}}><small>{row.invitationStatus||"NOT_SENT"}</small><button type="button" style={button} disabled={managingInvitationId===row.signerId} onClick={()=>manageSignerInvitation(row,"replace")}>{managingInvitationId===row.signerId?"Working…":row.invitationStatus==="SENT"?"Replace link":"Send link"}</button>{row.invitationStatus==="SENT"&&<button type="button" style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}} disabled={managingInvitationId===row.signerId} onClick={()=>manageSignerInvitation(row,"revoke")}>Revoke link</button>}</div>:"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{["SIGNED","PAID"].includes(row.status)?<div style={{display:"grid",gap:6}}><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"signed")}>Download signed document</button><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"details")}>Download Gateway payment details</button></div>:"Available after signing"}</td></tr>)}</tbody></table></div><button style={{...button,marginTop:12}} type="button" onClick={refresh}>Refresh signing progress</button></section>}
  {showSignaturePad&&signer&&<SignatureFieldConfirmationPad field={{...(signer.signatureField||{}),type:"Signature",fieldId:"payment-sheet-signature"}} onConfirm={dataUrl=>{setSignature(dataUrl);setShowSignaturePad(false);}} onCancel={()=>setShowSignaturePad(false)} allowTyped={true} hidePosition={true}/>}
  {signer&&<section><h3>Your assigned copy</h3><p>Signer: <strong>{signer.name}</strong> · Daily amount: <strong>{signer.dailyAmount??"—"} TZS</strong> · Days: <strong>{signer.days??"—"}</strong> · Total: <strong>{signer.amount} TZS</strong> · Status: <strong>{signer.status==="SIGNED"?"Signed":"Pending"}</strong></p>{signed||signer.status==="SIGNED"?<p role="status">Signing is complete. A signed document copy is not available to signers.</p>:<iframe title="Your payment-sheet copy" src={pdfUrl} style={{width:"100%",height:"min(70vh,760px)",border:"1px solid var(--border)",background:"#fff"}}/>}{!signed&&signer.status!=="SIGNED"&&<div style={{display:"grid",gap:10,marginTop:14}}>
   {signer.particularsMode==="signer"&&!particularsReady&&<section style={{display:"grid",gap:8,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
    <h4 style={{margin:0}}>Your payment particulars</h4>
    <p><strong>Payment method selected by payer:</strong> {signer.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"}. <small>This is fixed. Contact the payer if it is incorrect.</small></p>{signer.paymentMethod==="mobile_money"?<><label>Mobile-money country<select aria-label="Mobile money country" value={bankCountry} onChange={e=>setBankCountry(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>Bundled provider suggestions only; manual provider entry is always allowed.</small><label>Mobile provider<input list="payment-sheet-mobile-providers" value={particulars.provider||""} onChange={e=>setParticulars(p=>({...p,provider:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/><datalist id="payment-sheet-mobile-providers">{mobileProviders.map(provider=><option key={provider} value={provider}/>)}</datalist></label><label>Mobile number<input value={particulars.mobileNumber||""} onChange={e=>setParticulars(p=>({...p,mobileNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Registered name<input value={particulars.registeredName||""} onChange={e=>setParticulars(p=>({...p,registeredName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label></>:signer.paymentMethod==="bank_account"?<><label>Bank country — East African suggestions<select aria-label="Bank country" value={bankCountry} onChange={e=>{const selected=e.target.value;setBankCountry(selected);setParticulars(p=>({...p,swiftCode:"",bankCountry:selected,bankCountryName:bankCountries.find(country=>country.code===selected)?.name||""}));}} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select country</option>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>{bankDirectoryData.coverageLabel}</small><small>SWIFT/BIC suggestions are matched locally from bundled reference records only. Other banks: type manually. Suggestions are not official SWIFT confirmation.</small><label>Bank name<input aria-label="Bank name" value={particulars.bankName||""} onChange={e=>setParticulars(p=>({...p,bankName:e.target.value,swiftCode:""}))} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/></label>{bankQuery.length>=2&&<div role="listbox" aria-label="Local SWIFT/BIC suggestions" style={{display:"grid",gap:6,border:"1px solid var(--border)",borderRadius:8,padding:8}}>{bankSuggestions.map((bank,index)=><button key={bank.swiftCode+"-"+index} type="button" role="option" aria-selected={particulars.swiftCode===bank.swiftCode} onClick={()=>selectBankRecord(bank)} style={{...button,textAlign:"left"}}>Accept BIC {bank.swiftCode} — {bank.name}{bank.city?", "+bank.city:""}, {bank.country}</button>)}{!bankSuggestions.length&&<small>No local match. Enter the SWIFT/BIC manually.</small>}<small>Accepting a suggestion fills only the SWIFT/BIC field. The bank name remains exactly as typed. Manual entry is always available.</small></div>}<label>Full name / account holder<input value={particulars.accountName||""} onChange={e=>setParticulars(p=>({...p,accountName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Account number<input value={particulars.accountNumber||""} onChange={e=>setParticulars(p=>({...p,accountNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Bank branch<input value={particulars.branch||""} onChange={e=>setParticulars(p=>({...p,branch:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>SWIFT / BIC code — manual entry<input aria-label="SWIFT / BIC code — accept suggestion or enter manually" value={particulars.swiftCode||""} onChange={e=>setParticulars(p=>({...p,swiftCode:e.target.value.toUpperCase()}))} maxLength={11} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/><small>Check this SWIFT code with your bank before saving. A SWIFT/BIC has 8 or 11 characters: 4 letters, 2 country letters, 2 location characters and optional 3 branch characters.</small>{swiftWarning&&<small role="status" data-testid="swift-bic-warning" style={{color:"var(--text)",fontWeight:700}}>{swiftWarning}</small>}</label></>:<p role="status">The payer has not selected a valid payment method. Contact the payer before entering receiving particulars.</p>}
    <button style={button} type="button" onClick={saveSignerParticulars}>Save encrypted particulars</button>
   </section>}
   {signer.particularsMode==="assigner"&&!particularsReady&&<p role="status">The payer has not entered your payment particulars yet. This page checks again automatically every 10 seconds.</p>}
   {particularsReady&&<section style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}><strong>Your payment particulars</strong><p>{signer.paymentMethod==="mobile_money"?[particulars.provider,particulars.mobileNumber,particulars.registeredName].filter(Boolean).join(" · "):[particulars.bankName,particulars.accountName,particulars.accountNumber,particulars.branch,particulars.swiftCode||particulars.branchOrSwift].filter(Boolean).join(" · ")}</p><label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={confirmParticulars} onChange={e=>setConfirmParticulars(e.target.checked)}/>I confirm that these payment particulars are correct.</label></section>}
   <button style={button} type="button" disabled={!particularsReady} onClick={()=>setShowSignaturePad(true)}>{signature?"Change signature":"Draw or type signature"}</button>
   <label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to sign this payment sheet electronically.</label>
   <button style={button} type="button" disabled={submitting||!signature||!particularsReady||!confirmParticulars||!consent} onClick={submitSignature}>{submitting?"Submitting signature…":"Sign this payment sheet"}</button>
  </div>}{(signed||signer.status==="SIGNED")&&<p role="status">Your signature has been recorded.</p>}</section>}
 </main>;
}
