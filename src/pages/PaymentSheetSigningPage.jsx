import React,{useCallback,useEffect,useRef,useState} from "react";
import {auth} from "../firebase/config";
import {sendEmailVerification,signOut} from "firebase/auth";
import {loginWithEmail,loginWithGoogle,registerWithEmail} from "../firebase/auth";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";
import bankDirectoryData from "../data/payment/east-africa-bank-directory.json";
import mobileMoneyProvidersData from "../data/payment/mobile-money-providers.json";

 fix/payment-signer-browser-recovery-20261227
const panel={width:"calc(100% - 24px)",maxWidth:960,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid #d6e2e8",borderRadius:12,background:"#f5f8f9",color:"#18313f",fontFamily:"Arial,Helvetica,sans-serif",lineHeight:1.55,boxShadow:"0 8px 24px rgba(19,54,73,.08)"};

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
 main
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
async function paymentSheetFetch(input,init={},timeoutMs=15000){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{return await fetch(input,{...init,signal:controller.signal});}
 catch(error){
  if(error?.name==="AbortError")throw new Error("The payment service did not respond within 15 seconds. Retry the request; no authorization decision was made.");
  throw error;
 }finally{clearTimeout(timer);}
}
export default function PaymentSheetSigningPage({signerToken="",ownerSheetId=""}){
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[needsVerification,setNeedsVerification]=useState(false),[sendingVerification,setSendingVerification]=useState(false);
 const [codeChallenge,setCodeChallenge]=useState(null),[emailCode,setEmailCode]=useState(""),[codeBusy,setCodeBusy]=useState(false);
 const [authenticated,setAuthenticated]=useState(Boolean(auth.currentUser)),[authEmail,setAuthEmail]=useState(String(auth.currentUser?.email||"")),[authPassword,setAuthPassword]=useState(""),[authBusy,setAuthBusy]=useState(false),[authMessage,setAuthMessage]=useState("");
 const [signer,setSigner]=useState(null),[sessionToken,setSessionToken]=useState(""),[pdfUrl,setPdfUrl]=useState(""),[signature,setSignature]=useState(""),[showSignaturePad,setShowSignaturePad]=useState(false),[consent,setConsent]=useState(false),[submitting,setSubmitting]=useState(false),[signed,setSigned]=useState(false),[collection,setCollection]=useState(null),[ownerSessionToken,setOwnerSessionToken]=useState(""),[ownerSourceUrl,setOwnerSourceUrl]=useState(""),[ownerCompiledUrl,setOwnerCompiledUrl]=useState(""),[particulars,setParticulars]=useState({}),[particularsReady,setParticularsReady]=useState(false),[confirmParticulars,setConfirmParticulars]=useState(false);
 const [payerMethodDrafts,setPayerMethodDrafts]=useState({}),[savingPayerMethodId,setSavingPayerMethodId]=useState(""),[authoriserEmail,setAuthoriserEmail]=useState(""),[authoriserBusy,setAuthoriserBusy]=useState(false),[authoriserMessage,setAuthoriserMessage]=useState("");
 const bankCountries=bankDirectoryData.countries||[];
 const [bankCountry,setBankCountry]=useState("TZ");
 const bankDirectory=bankDirectoryData.entries||[];
 const ownerAssetsRef=useRef({sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""}),refreshInFlightRef=useRef(false),sessionTokenRef=useRef("");
 useEffect(()=>{sessionTokenRef.current=sessionToken;},[sessionToken]);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const mobileProviders=mobileMoneyProvidersData.countries.find(country=>country.code===bankCountry)?.providers||[];
 const installSignerSession=async(data,sheetId,signerId)=>{
  const activeSession=String(data.signer?.sessionToken||"");
  if(!activeSession)throw new Error("The one-time email verification did not create a signing session.");
  const copy=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/copy.pdf",{headers:{"X-Payment-Session":activeSession,Accept:"application/pdf"},credentials:"omit",cache:"no-store"});
  if(!copy.ok)throw new Error("Your assigned signer copy is unavailable or the session has expired.");
  const bytes=new Uint8Array(await copy.arrayBuffer());
  if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("The Gateway did not return a valid signer PDF.");
  const expectedHash=String(copy.headers.get("x-document-sha256")||"").toLowerCase();
  const digest=await crypto.subtle.digest("SHA-256",bytes),actualHash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
  if(!/^[a-f0-9]{64}$/.test(expectedHash)||actualHash!==expectedHash)throw new Error("The assigned signer-copy integrity check failed.");
  const nextUrl=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  setPdfUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return nextUrl;});
  const method=String(data.signer.paymentMethod||data.signer.particulars?.paymentMethod||"").toLowerCase();
  setSigner({...data.signer,paymentMethod:method,sheetId,signerId});
  setSessionToken(activeSession);
  setParticulars({...data.signer.particulars,paymentMethod:method});
  setParticularsReady(data.signer.particularsReady===true);
  setConfirmParticulars(false);
  setCodeChallenge(null);setEmailCode("");setAuthenticated(true);setNeedsVerification(false);
 };
 const refresh=useCallback(async({silent=false}={})=>{
  if(refreshInFlightRef.current)return;
  refreshInFlightRef.current=true;
  if(!silent)setLoading(true);
  setError("");
  if(!silent){setCollection(null);setSigner(null);setSessionToken("");setSigned(false);setCodeChallenge(null);setEmailCode("");}
  try{
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   if(ownerSheetId){
    await auth.authStateReady?.();
    const current=auth.currentUser;if(!current){setAuthenticated(false);setLoading(false);return;}
    setAuthenticated(true);
    if(!silent)await current.reload();
    if(current.emailVerified!==true){setNeedsVerification(true);return;}
    const idToken=await current.getIdToken(!silent),headers={Authorization:"Bearer "+idToken,Accept:"application/json"};
    const collectionUrl=gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/collection";
    const collectionHeaders=ownerSessionToken?{...headers,"X-Payment-Session":ownerSessionToken}:headers;
    let response=await paymentSheetFetch(collectionUrl,{headers:collectionHeaders,credentials:"omit",cache:"no-store"});
    let data=await response.json().catch(()=>({}));
    if(response.status===401&&data.code==="PAYMENT_SHEET_OWNER_SESSION_EXPIRED"){
     setOwnerSessionToken("");
     response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/collection",{headers,credentials:"omit",cache:"no-store"});
     data=await response.json().catch(()=>({}));
    }
    if(!response.ok||data.ok!==true)throw new Error(data.error||"The owner collection is unavailable to this verified account.");
    const activeOwnerSession=String(data.sessionToken||ownerSessionToken||"");
    if(data.sessionToken)setOwnerSessionToken(data.sessionToken);
    const fullHeaders={...headers,"X-Payment-Session":activeOwnerSession};
    const sourceHash=String(data.sourceHash||""),compiledHash=String(data.compiledSheetHash||sourceHash);
    if(!/^[a-f0-9]{64}$/i.test(sourceHash)||!/^[a-f0-9]{64}$/i.test(compiledHash))throw new Error("The owner collection did not provide valid PDF version hashes.");
    const readPdf=async (asset,expectedHash)=>{
     const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/"+asset+".pdf",{headers:fullHeaders,credentials:"omit",cache:"no-store"});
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
   const [sheetId,signerId]=parts,activeSession=sessionTokenRef.current;
   if(silent&&activeSession){
    const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/session",{headers:{"X-Payment-Session":activeSession,Accept:"application/json"},credentials:"omit",cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true)throw new Error(data.error||"Your one-time-email-verified session has expired. Reopen the original invitation to request a new code.");
    setSigner(previous=>({...data.signer,sheetId,signerId}));
    setParticulars(previous=>data.signer.particularsReady?({...data.signer.particulars,paymentMethod:String(data.signer.paymentMethod||"").toLowerCase()}):({...data.signer.particulars,...previous,paymentMethod:String(data.signer.paymentMethod||previous.paymentMethod||"").toLowerCase()}));
    setParticularsReady(data.signer.particularsReady===true);
    return;
   }
   if(silent)return;
   const opened=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(signerId)+"/open",{method:"POST",headers:{"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({token:signerToken}),credentials:"omit",cache:"no-store"});
   const openData=await opened.json().catch(()=>({}));
   if(!opened.ok||openData.ok!==true||openData.requiresCode!==true)throw new Error(openData.error||"This signer invitation is unavailable.");
   setAuthenticated(false);setSigner(null);setSessionToken("");setCodeChallenge(openData);setEmailCode("");
  }catch(e){
   setError(e?.message||"The payment-sheet link could not be opened.");
   if(!ownerSheetId&&silent&&sessionTokenRef.current){setSessionToken("");setAuthenticated(false);setCodeChallenge(null);}
  }finally{refreshInFlightRef.current=false;setLoading(false);}
 },[gateway,ownerSheetId,signerToken,ownerSessionToken]);
 useEffect(()=>{refresh();},[refresh]);
 fix/payment-signer-browser-recovery-20261227
 const verifyEmailCode=async()=>{
  const parts=String(signerToken||"").split(".");
  if(parts.length!==3) {setError("The signer invitation link is invalid.");return;}
  setCodeBusy(true);setError("");
  try{
   const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(parts[0])+"/signers/"+encodeURIComponent(parts[1])+"/verify-code",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:signerToken,code:emailCode}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true||!data.signer)throw new Error(data.error||"The one-time code could not be verified.");
   await installSignerSession(data,parts[0],parts[1]);
  }catch(e){setError(e?.message||"The one-time code could not be verified.");}
  finally{setCodeBusy(false);}

 const assignAuthoriser=async()=>{
  setError("");setAuthoriserMessage("");
  const email=authoriserEmail.trim().toLowerCase();
  if(!/^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$/.test(email)){setError("Enter a valid authoriser email.");return;}
  setAuthoriserBusy(true);
  try{
   const current=auth.currentUser;if(!current||!ownerSheetId)throw new Error("Open the requester’s verified owner link before assigning an authoriser.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/authoriser",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({email}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The authoriser assignment could not be recorded.");
   setAuthoriserMessage(data.authoriserStatus==="ASSIGNED"?"Authoriser assigned. The verified current ED or ED delegate can now review signed rows.":"No authoriser found for that email. Check the address or enter another authorised officer.");
   await refresh({silent:true});
  }catch(e){setError(e?.message||"The authoriser assignment failed.");}
  finally{setAuthoriserBusy(false);}
 main
 };
 const bankQuery=String(particulars.bankName||"").trim();
 const bankSuggestions=bankQuery.length>=2?bankDirectory.filter(row=>row.countryCode===bankCountry&&row.name.toLowerCase().includes(bankQuery.toLowerCase())).slice(0,10):[];
 const swiftValue=String(particulars.swiftCode||"").trim().toUpperCase();
 const swiftFormatValid=!swiftValue||/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(swiftValue);
 const swiftRecognised=bankDirectory.some(row=>row.countryCode===bankCountry&&row.swiftCode===swiftValue);
 const swiftWarning=swiftValue&&!swiftFormatValid?"SWIFT/BIC format is not valid. Check the characters and length; manual entry remains available.":swiftValue&&bankCountry&&swiftValue.slice(4,6)!==bankCountry?"The SWIFT/BIC country segment differs from the selected bank country; verify the code.":swiftValue&&!swiftRecognised?"This code is not in the selected country's directory. Manual entry is allowed; verify it with your bank.":"";
 const selectBankRecord=bank=>{setParticulars(previous=>({...previous,swiftCode:bank.swiftCode}));};
 useEffect(()=>{if(!signerToken||!signer||particularsReady)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[signerToken,signer?.signerId,particularsReady,refresh]);
 useEffect(()=>{if(!ownerSheetId)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[ownerSheetId,refresh]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);
 useEffect(()=>()=>{const assets=new Set([ownerAssetsRef.current.sourceUrl,ownerAssetsRef.current.compiledUrl].filter(Boolean));for(const asset of assets)URL.revokeObjectURL(asset);ownerAssetsRef.current={sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""};},[]);
 const assignRequesterPaymentMethod=async row=>{
  const selected=String(payerMethodDrafts[row.signerId]||"").trim().toLowerCase();
  if(!["bank_account","mobile_money"].includes(selected)){setError("Select bank transfer or mobile money for this payee.");return;}
  setSavingPayerMethodId(row.signerId);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the requester/payer.");
   const token=await current.getIdToken(true);
   const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/payment-method",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json",...(ownerSessionToken?{"X-Payment-Session":ownerSessionToken}:{})},body:JSON.stringify({paymentMethod:selected}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The payer-selected method could not be saved.");
   setPayerMethodDrafts(previous=>{const next={...previous};delete next[row.signerId];return next;});
   await refresh({silent:true});
  }catch(e){setError(e?.message||"The payee method could not be assigned.");}
  finally{setSavingPayerMethodId("");}
 };
 const downloadRequesterDocument=async(row,kind)=>{
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the requester to retrieve payment documents.");
   const token=await current.getIdToken(true),route=kind==="signed"?"requester-signed":"requester-payment-details";
   const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(ownerSheetId)+"/"+route+"/"+encodeURIComponent(row.signerId)+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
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
   if(!sessionToken)throw new Error("Your one-time email verification session has expired. Reopen the original invitation.");
   const submittedParticulars={...particulars,paymentMethod:String(signer?.paymentMethod||particulars.paymentMethod||"").toLowerCase()};
   const swift=String(submittedParticulars.swiftCode||"").trim().toUpperCase();
   if(swift&&!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(swift))throw new Error("Enter a valid 8- or 11-character SWIFT/BIC code, or leave it blank.");
   submittedParticulars.swiftCode=swift;
   if(!["bank_account","mobile_money"].includes(submittedParticulars.paymentMethod))throw new Error("The requester has not selected a valid payment method. Contact the requester before continuing.");
   const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/particulars",{method:"POST",headers:{"X-Payment-Session":sessionToken,"content-type":"application/json"},body:JSON.stringify({particulars:submittedParticulars}),credentials:"omit",cache:"no-store"});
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
   if(!sessionToken)throw new Error("Your one-time email verification session has expired. Reopen the original invitation.");
   const response=await paymentSheetFetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/sign",{method:"POST",headers:{"X-Payment-Session":sessionToken,"content-type":"application/json"},body:JSON.stringify({signature:{type:"drawn",value:signature},consent:true,confirmParticulars:true,particularsVersion:signer.particularsVersion}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true){if(data.code==="PAYMENT_PARTICULARS_CHANGED"){await refresh({silent:true});setConfirmParticulars(false);}throw new Error(data.error||"The signature was not accepted.");}
   setSigned(true);setPdfUrl("");setSigner(value=>({...value,status:"SIGNED",signedAt:data.signedAt}));setError(data.notificationStatus==="FAILED"?"The signature was saved, but the owner notification failed. The owner collection page remains available.":"");
  }catch(e){setError(e?.message||"The payment-sheet signature could not be submitted.");}
  finally{setSubmitting(false);}
 };
 return <main style={panel} data-payment-sheet-signing-page="true">
 fix/payment-signer-browser-recovery-20261227
  <style>{`@media(max-width:560px){[data-payment-sheet-signing-page="true"]{margin:0!important;width:100%!important;padding:12px!important;border-radius:0!important} [data-payment-sheet-signing-page="true"] input,[data-payment-sheet-signing-page="true"] select{min-height:44px;font-size:16px!important} [data-payment-sheet-signing-page="true"] iframe{height:60vh!important}}`}</style>
  <header style={{margin:"-16px -16px 18px",padding:"18px 20px",background:"#174a78",color:"#fff",borderRadius:"12px 12px 0 0"}}>
   <div style={{fontSize:22,fontWeight:800,letterSpacing:".5px"}}>IRPA</div>
   <div style={{fontSize:12,lineHeight:1.5}}>Improvement of Rangeland in Pastoral Areas</div>
   <div style={{fontSize:11,letterSpacing:".8px",marginTop:8,color:"#dceaf0"}}>CONFIDENTIAL PAYMENT-SHEET SIGNING</div>
  </header>
  <h2 style={{color:"#17394f"}}>{ownerSheetId?"Payer confirmation — payment sheet":"Payee signing — confidential payment sheet"}</h2>

  <h2>{ownerSheetId?"Payer confirmation — payment sheet":"Payee signing — payment sheet"}</h2>
 main
  {loading&&<p role="status">Checking the secure invitation and loading the payment-signing pane…</p>}
  {ownerSheetId&&!authenticated&&!loading&&<section style={{display:"grid",gap:10,border:"1px solid var(--border)",borderRadius:8,padding:14}}>
   <h3 style={{margin:0}}>Open your secure payment link</h3>
   <p style={{margin:"2px 0"}}>{ownerSheetId?"You are the payer/requester. Sign in using the verified email address that received this confirmation link to review the payee particulars before the intended payment.":"You are the payee. Sign in using the verified email address that received this link. You do not need an IRPA Signature Profile; a verified email account is sufficient."}</p>
   <label>Email address<input type="email" autoComplete="username" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/></label>
   <label>Password<input type="password" autoComplete="current-password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}/></label>
   <button style={button} type="button" disabled={authBusy||!authEmail.trim()||!authPassword} onClick={signInInvitedEmail}>{authBusy?"Signing in…":"Sign in and open payment pane"}</button>
   <button style={{...button,background:"#4b5563"}} type="button" disabled={authBusy||!authEmail.trim()||authPassword.length<6} onClick={createInvitedEmailAccount}>Create email account and verify</button>
   <button style={{...button,background:"#4b5563"}} type="button" disabled={authBusy||!authEmail.trim()} onClick={signInWithGoogleForInvitation}>Continue with Google</button>
   {authMessage&&<p role="status">{authMessage}</p>}
  </section>}
 fix/payment-signer-browser-recovery-20261227
  {!ownerSheetId&&!authenticated&&!loading&&codeChallenge&&<section style={{display:"grid",gap:10,border:"1px solid #b9ccd6",borderRadius:10,padding:16,background:"#ffffff"}}>
   <h3 style={{margin:0,color:"#174a78"}}>Verify your invited email</h3>
   <p style={{margin:"2px 0",lineHeight:1.6}}>We sent a one-time code to <strong>{codeChallenge.maskedEmail}</strong>. The invitation link alone cannot open your assigned payment row. No account, password or IRPA profile is required.</p>
   <label>One-time email code<input aria-label="One-time email code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={emailCode} onChange={e=>setEmailCode(e.target.value.replace(/[^0-9]/g,"").slice(0,6))} style={{width:"100%",boxSizing:"border-box",fontSize:20,letterSpacing:5,padding:12}}/></label>
   <small>Code expires: {codeChallenge.codeExpiresAt?new Date(codeChallenge.codeExpiresAt).toLocaleTimeString():"10 minutes after delivery"}. Five attempts maximum.</small>
   <button style={button} type="button" disabled={codeBusy||emailCode.length!==6} onClick={verifyEmailCode}>{codeBusy?"Verifying…":"Verify code and open your payment row"}</button>
   <button style={{...button,background:"#526b78"}} type="button" disabled={codeBusy} onClick={refresh}>Request another code</button>
  </section>}
  {ownerSheetId&&needsVerification&&<section><p>Verify the email address on your signed-in account before viewing this payment sheet.</p><button style={button} type="button" disabled={sendingVerification} onClick={sendVerification}>{sendingVerification?"Sending verification…":"Send email verification"}</button><button style={{...button,marginLeft:8}} type="button" onClick={refresh}>I have verified — refresh</button></section>}
  {!ownerSheetId&&!authenticated&&!loading&&!codeChallenge&&<section style={{display:"grid",gap:10,border:"1px solid #b9ccd6",borderRadius:10,padding:16,background:"#ffffff"}}>
   <h3 style={{margin:0,color:"#174a78"}}>Restart email verification</h3>
   <p>Request a fresh one-time code sent only to the invited email address. The link itself does not reveal your payment row.</p>
   <button style={button} type="button" onClick={refresh}>Send a new verification code</button>
  </section>}
  {error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  {ownerSheetId&&authenticated&&(error||needsVerification)&&<button type="button" style={{...button,background:"#4b5563"}} onClick={switchInvitationAccount}>Use another email address</button>}
  {collection&&<section><p role="note">This is the payer’s pre-payment confirmation view. Review the signed payee particulars before the intended payment; this page does not approve or execute a transfer.</p><p>For any earlier unsigned row without a payment method, choose the method here before the payee can enter particulars or sign.</p><h3>{collection.title||"Payment sheet"} · {collection.period||""}</h3><p>Status: <strong>{collection.status}</strong></p><h4>Full source payment sheet</h4>{ownerSourceUrl&&<iframe title="Full source payment sheet" src={ownerSourceUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<h4>Compiled requester-layout sheet</h4>{ownerCompiledUrl&&<iframe title="Compiled requester-layout payment sheet" src={ownerCompiledUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}><thead><tr><th style={{textAlign:"left",padding:8}}>Payee</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Payer-selected method</th><th style={{textAlign:"left",padding:8}}>Payment status</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead><tbody>{collection.rows.map(row=><tr key={row.signerId}><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="SIGNED"||row.status==="PAID"?"Signed":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.paymentMethod==="mobile_money"?"Mobile money":row.paymentMethod==="bank_account"?"Bank transfer":row.methodAssignmentAvailable?<div style={{display:"grid",gap:6}}><select aria-label={"Payment method for "+row.signerName} value={payerMethodDrafts[row.signerId]||""} onChange={e=>setPayerMethodDrafts(previous=>({...previous,[row.signerId]:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select method</option><option value="bank_account">Bank transfer</option><option value="mobile_money">Mobile money</option></select><button type="button" style={button} disabled={savingPayerMethodId===row.signerId||!payerMethodDrafts[row.signerId]} onClick={()=>assignRequesterPaymentMethod(row)}>{savingPayerMethodId===row.signerId?"Saving…":"Set method"}</button></div>:"Not available"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="PAID"?"Paid":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{["SIGNED","PAID"].includes(row.status)?<div style={{display:"grid",gap:6}}><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"signed")}>Download signed document</button><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"details")}>Download Gateway payment details</button></div>:"Available after signing"}</td></tr>)}</tbody></table></div><button style={{...button,marginTop:12}} type="button" onClick={refresh}>Refresh signing progress</button></section>}

  {needsVerification&&<section><p>Verify the email address on your signed-in account before viewing this payment sheet.</p><button style={button} type="button" disabled={sendingVerification} onClick={sendVerification}>{sendingVerification?"Sending verification…":"Send email verification"}</button><button style={{...button,marginLeft:8}} type="button" onClick={refresh}>I have verified — refresh</button></section>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {authenticated&&(error||needsVerification)&&<button type="button" style={{...button,background:"#4b5563"}} onClick={switchInvitationAccount}>Use another email address</button>}
  {collection&&<section><p role="note">This is the payer’s pre-payment confirmation view. Review the signed payee particulars before the intended payment; this page does not approve or execute a transfer.</p><p>For any earlier unsigned row without a payment method, choose the method here before the payee can enter particulars or sign.</p><h3>{collection.title||"Payment sheet"} · {collection.period||""}</h3><p>Status: <strong>{collection.status}</strong></p><p>Authoriser: <strong>{collection.authoriserStatus==="ASSIGNED"?collection.authoriserEmail:"No authoriser"}</strong></p>{collection.canReassignAuthoriser&&<section aria-label="Assign or replace Payment Sheet authoriser" style={{display:"grid",gap:8,border:"1px solid var(--border)",borderRadius:8,padding:12,margin:"12px 0"}}><h4 style={{margin:0}}>Assign authoriser</h4><p style={{margin:0}}>At least one payee has signed. Enter the current Executive Director’s Employee Register email or an employee email with an active ED-issued Payment Sheet approver delegation. An unregistered or unauthorised email returns as “No authoriser”; payee signing is not interrupted.</p><label>Authoriser email<input aria-label="Owner link replacement authoriser email" type="email" value={authoriserEmail} onChange={event=>setAuthoriserEmail(event.target.value)} style={{width:"100%",maxWidth:440,boxSizing:"border-box",padding:9}}/></label><button type="button" style={button} disabled={authoriserBusy||!authoriserEmail.trim()} onClick={assignAuthoriser}>{authoriserBusy?"Checking…":"Assign authoriser"}</button>{authoriserMessage&&<p role="status">{authoriserMessage}</p>}</section>}{!collection.canReassignAuthoriser&&collection.authoriserStatus!=="ASSIGNED"&&<p role="status">No authoriser is assigned. Once a payee signs, this owner link returns here so you can assign an authorised officer.</p>}<h4>Full source payment sheet</h4>{ownerSourceUrl&&<iframe title="Full source payment sheet" src={ownerSourceUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<h4>Compiled requester-layout sheet</h4>{ownerCompiledUrl&&<iframe title="Compiled requester-layout payment sheet" src={ownerCompiledUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}><thead><tr><th style={{textAlign:"left",padding:8}}>Payee</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Payer-selected method</th><th style={{textAlign:"left",padding:8}}>Payment status</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead><tbody>{collection.rows.map(row=><tr key={row.signerId}><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="SIGNED"||row.status==="PAID"?"Signed":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.paymentMethod==="mobile_money"?"Mobile money":row.paymentMethod==="bank_account"?"Bank transfer":row.methodAssignmentAvailable?<div style={{display:"grid",gap:6}}><select aria-label={"Payment method for "+row.signerName} value={payerMethodDrafts[row.signerId]||""} onChange={e=>setPayerMethodDrafts(previous=>({...previous,[row.signerId]:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select method</option><option value="bank_account">Bank transfer</option><option value="mobile_money">Mobile money</option></select><button type="button" style={button} disabled={savingPayerMethodId===row.signerId||!payerMethodDrafts[row.signerId]} onClick={()=>assignRequesterPaymentMethod(row)}>{savingPayerMethodId===row.signerId?"Saving…":"Set method"}</button></div>:"Not available"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="PAID"?"Paid":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{["SIGNED","PAID"].includes(row.status)?<div style={{display:"grid",gap:6}}><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"signed")}>Download signed document</button><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"details")}>Download Gateway payment details</button></div>:"Available after signing"}</td></tr>)}</tbody></table></div><button style={{...button,marginTop:12}} type="button" onClick={refresh}>Refresh signing progress</button></section>}
 main
  {showSignaturePad&&signer&&<SignatureFieldConfirmationPad field={{...(signer.signatureField||{}),type:"Signature",fieldId:"payment-sheet-signature"}} onConfirm={dataUrl=>{setSignature(dataUrl);setShowSignaturePad(false);}} onCancel={()=>setShowSignaturePad(false)} allowTyped={true} hidePosition={true}/>}
  {signer&&<section><h3>Your assigned copy</h3><p>Signer: <strong>{signer.name}</strong> · Daily amount: <strong>{signer.dailyAmount??"—"} TZS</strong> · Days: <strong>{signer.days??"—"}</strong> · Total: <strong>{signer.amount} TZS</strong> · Status: <strong>{signer.status==="SIGNED"?"Signed":"Pending"}</strong></p>{signed||signer.status==="SIGNED"?<p role="status">Signing is complete. A signed document copy is not available to signers.</p>:<iframe title="Your payment-sheet copy" src={pdfUrl} style={{width:"100%",height:"min(70vh,760px)",border:"1px solid var(--border)",background:"#fff"}}/>}{!signed&&signer.status!=="SIGNED"&&<div style={{display:"grid",gap:10,marginTop:14}}>
   {signer.particularsMode==="signer"&&!particularsReady&&<section style={{display:"grid",gap:8,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
    <h4 style={{margin:0}}>Your payment particulars</h4>
 fix/payment-signer-browser-recovery-20261227
    <p><strong>Payment method selected by payer:</strong> {signer.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"}. <small>This is fixed. Contact the payer if it is incorrect.</small></p>{signer.paymentMethod==="mobile_money"?<><label>Mobile-money country<select aria-label="Mobile money country" value={bankCountry} onChange={e=>setBankCountry(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>Bundled provider suggestions only; manual provider entry is always allowed.</small><label>Mobile provider<input list="payment-sheet-mobile-providers" value={particulars.provider||""} onChange={e=>setParticulars(p=>({...p,provider:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/><datalist id="payment-sheet-mobile-providers">{mobileProviders.map(provider=><option key={provider} value={provider}/>)}</datalist></label><label>Mobile number<input value={particulars.mobileNumber||""} onChange={e=>setParticulars(p=>({...p,mobileNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Registered name<input value={particulars.registeredName||""} onChange={e=>setParticulars(p=>({...p,registeredName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label></>:signer.paymentMethod==="bank_account"?<><label>Bank country — East African suggestions<select aria-label="Bank country" value={bankCountry} onChange={e=>{const selected=e.target.value;setBankCountry(selected);setParticulars(p=>({...p,swiftCode:"",bankCountry:selected,bankCountryName:bankCountries.find(country=>country.code===selected)?.name||""}));}} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select country</option>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>{bankDirectoryData.coverageLabel}</small><small>SWIFT/BIC suggestions are matched locally from bundled reference records only. Other banks: type manually. Suggestions are not official SWIFT confirmation.</small><label>Bank name<input aria-label="Bank name" value={particulars.bankName||""} onChange={e=>setParticulars(p=>({...p,bankName:e.target.value,swiftCode:""}))} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/></label>{bankQuery.length>=2&&<div role="listbox" aria-label="Local SWIFT/BIC suggestions" style={{display:"grid",gap:6,border:"1px solid var(--border)",borderRadius:8,padding:8}}>{bankSuggestions.map((bank,index)=><button key={bank.swiftCode+"-"+index} type="button" role="option" aria-selected={particulars.swiftCode===bank.swiftCode} onClick={()=>selectBankRecord(bank)} style={{...button,textAlign:"left"}}>Accept BIC {bank.swiftCode} — {bank.name}{bank.city?", "+bank.city:""}, {bank.country}</button>)}{!bankSuggestions.length&&<small>No local match. Enter the SWIFT/BIC manually.</small>}<small>Accepting a suggestion fills only the SWIFT/BIC field. The bank name remains exactly as typed. Manual entry is always available.</small></div>}<label>Full name / account holder<input value={particulars.accountName||""} onChange={e=>setParticulars(p=>({...p,accountName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Account number<input value={particulars.accountNumber||""} onChange={e=>setParticulars(p=>({...p,accountNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Bank branch<input value={particulars.branch||""} onChange={e=>setParticulars(p=>({...p,branch:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>SWIFT / BIC code (optional)<input aria-label="SWIFT / BIC code — optional" value={particulars.swiftCode||""} onChange={e=>setParticulars(p=>({...p,swiftCode:e.target.value.toUpperCase()}))} maxLength={11} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/><small>Optional. Leave blank when you do not have it. If entered, a SWIFT/BIC must have 8 or 11 characters: 4 bank letters, 2 country letters, 2 location characters and an optional 3-character branch.</small>{swiftWarning&&<small role="status" data-testid="swift-bic-warning" style={{color:"#8a4b08",fontWeight:700}}>{swiftWarning}</small>}</label></>:<p role="status">The payer has not selected a valid payment method. Contact the payer before entering receiving particulars.</p>}
    <button style={button} type="button" disabled={!swiftFormatValid} onClick={saveSignerParticulars}>Save encrypted particulars</button>

    <p><strong>Payment method selected by payer:</strong> {signer.paymentMethod==="mobile_money"?"Mobile money":"Bank transfer"}. <small>This is fixed. Contact the payer if it is incorrect.</small></p>{signer.paymentMethod==="mobile_money"?<><label>Mobile-money country<select aria-label="Mobile money country" value={bankCountry} onChange={e=>setBankCountry(e.target.value)} style={{width:"100%",boxSizing:"border-box"}}>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>Bundled provider suggestions only; manual provider entry is always allowed.</small><label>Mobile provider<input list="payment-sheet-mobile-providers" value={particulars.provider||""} onChange={e=>setParticulars(p=>({...p,provider:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/><datalist id="payment-sheet-mobile-providers">{mobileProviders.map(provider=><option key={provider} value={provider}/>)}</datalist></label><label>Mobile number<input value={particulars.mobileNumber||""} onChange={e=>setParticulars(p=>({...p,mobileNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Registered name<input value={particulars.registeredName||""} onChange={e=>setParticulars(p=>({...p,registeredName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label></>:signer.paymentMethod==="bank_account"?<><label>Bank country — East African suggestions<select aria-label="Bank country" value={bankCountry} onChange={e=>{const selected=e.target.value;setBankCountry(selected);setParticulars(p=>({...p,swiftCode:"",bankCountry:selected,bankCountryName:bankCountries.find(country=>country.code===selected)?.name||""}));}} style={{width:"100%",boxSizing:"border-box"}}><option value="">Select country</option>{bankCountries.map(country=><option key={country.code} value={country.code}>{country.name}</option>)}</select></label><small>{bankDirectoryData.coverageLabel}</small><small>SWIFT/BIC suggestions are matched locally from bundled reference records only. Other banks: type manually. Suggestions are not official SWIFT confirmation.</small><label>Bank name<input aria-label="Bank name" value={particulars.bankName||""} onChange={e=>setParticulars(p=>({...p,bankName:e.target.value,swiftCode:""}))} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/></label>{bankQuery.length>=2&&<div role="listbox" aria-label="Local SWIFT/BIC suggestions" style={{display:"grid",gap:6,border:"1px solid var(--border)",borderRadius:8,padding:8}}>{bankSuggestions.map((bank,index)=><button key={bank.swiftCode+"-"+index} type="button" role="option" aria-selected={particulars.swiftCode===bank.swiftCode} onClick={()=>selectBankRecord(bank)} style={{...button,textAlign:"left"}}>Accept BIC {bank.swiftCode} — {bank.name}{bank.city?", "+bank.city:""}, {bank.country}</button>)}{!bankSuggestions.length&&<small>No local match. Enter the SWIFT/BIC manually.</small>}<small>Accepting a suggestion fills only the SWIFT/BIC field. The bank name remains exactly as typed. Manual entry is always available.</small></div>}<label>Full name / account holder<input value={particulars.accountName||""} onChange={e=>setParticulars(p=>({...p,accountName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Account number<input value={particulars.accountNumber||""} onChange={e=>setParticulars(p=>({...p,accountNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Bank branch<input value={particulars.branch||""} onChange={e=>setParticulars(p=>({...p,branch:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>SWIFT / BIC code — manual entry<input aria-label="SWIFT / BIC code — accept suggestion or enter manually" value={particulars.swiftCode||""} onChange={e=>setParticulars(p=>({...p,swiftCode:e.target.value.toUpperCase()}))} maxLength={11} autoComplete="off" style={{width:"100%",boxSizing:"border-box"}}/><small>Check this SWIFT code with your bank before saving. A SWIFT/BIC has 8 or 11 characters: 4 letters, 2 country letters, 2 location characters and optional 3 branch characters.</small>{swiftWarning&&<small role="status" data-testid="swift-bic-warning" style={{color:"var(--text)",fontWeight:700}}>{swiftWarning}</small>}</label></>:<p role="status">The payer has not selected a valid payment method. Contact the payer before entering receiving particulars.</p>}
    <button style={button} type="button" onClick={saveSignerParticulars}>Save encrypted particulars</button>
 main
   </section>}
   {signer.particularsMode==="assigner"&&!particularsReady&&<p role="status">The payer has not entered your payment particulars yet. This page checks again automatically every 10 seconds.</p>}
   {particularsReady&&<section style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}><strong>Your payment particulars</strong><p>{signer.paymentMethod==="mobile_money"?[particulars.provider,particulars.mobileNumber,particulars.registeredName].filter(Boolean).join(" · "):[particulars.bankName,particulars.accountName,particulars.accountNumber,particulars.branch,particulars.swiftCode||particulars.branchOrSwift].filter(Boolean).join(" · ")}</p><label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={confirmParticulars} onChange={e=>setConfirmParticulars(e.target.checked)}/>I confirm that these payment particulars are correct.</label></section>}
   <button style={button} type="button" disabled={!particularsReady} onClick={()=>setShowSignaturePad(true)}>{signature?"Change signature":"Draw or type signature"}</button>
   <label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to sign this payment sheet electronically.</label>
   <button style={button} type="button" disabled={submitting||!signature||!particularsReady||!confirmParticulars||!consent} onClick={submitSignature}>{submitting?"Submitting signature…":"Sign this payment sheet"}</button>
  </div>}{(signed||signer.status==="SIGNED")&&<p role="status">Your signature has been recorded.</p>}</section>}
 </main>;
}
