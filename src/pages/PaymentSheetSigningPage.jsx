import React,{useCallback,useEffect,useRef,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import SignatureFieldConfirmationPad from "../components/SignatureFieldConfirmationPad.jsx";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--panel, #fff)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
export default function PaymentSheetSigningPage({signerToken="",ownerSheetId=""}){
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[needsVerification,setNeedsVerification]=useState(false),[sendingVerification,setSendingVerification]=useState(false);
 const [signer,setSigner]=useState(null),[sessionToken,setSessionToken]=useState(""),[pdfUrl,setPdfUrl]=useState(""),[signature,setSignature]=useState(""),[showSignaturePad,setShowSignaturePad]=useState(false),[consent,setConsent]=useState(false),[submitting,setSubmitting]=useState(false),[signed,setSigned]=useState(false),[collection,setCollection]=useState(null),[ownerSessionToken,setOwnerSessionToken]=useState(""),[ownerSourceUrl,setOwnerSourceUrl]=useState(""),[ownerCompiledUrl,setOwnerCompiledUrl]=useState(""),[particulars,setParticulars]=useState({}),[particularsReady,setParticularsReady]=useState(false),[confirmParticulars,setConfirmParticulars]=useState(false);const [financeLinkCopied,setFinanceLinkCopied]=useState(false);
 const ownerAssetsRef=useRef({sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""}),refreshInFlightRef=useRef(false);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const refresh=useCallback(async({silent=false}={})=>{
  if(refreshInFlightRef.current)return;
  refreshInFlightRef.current=true;
  if(!silent)setLoading(true);setError("");setNeedsVerification(false);if(!silent){setCollection(null);setSigner(null);setSessionToken("");setSigned(false);}
  try{
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const current=auth.currentUser;if(!current)throw new Error("Sign in with the email address that received this link.");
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
    setCollection(data);return;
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
   setSigner({...openData.signer,sheetId,signerId});setSessionToken(activeSession);setParticulars(openData.signer.particulars||{});setParticularsReady(openData.signer.particularsReady===true);setConfirmParticulars(false);
  }catch(e){setError(e?.message||"The payment-sheet link could not be opened.");}
  finally{refreshInFlightRef.current=false;setLoading(false);}
 },[gateway,ownerSheetId,signerToken,ownerSessionToken]);
 useEffect(()=>{refresh();},[refresh]);
 useEffect(()=>{if(!signerToken||!signer||particularsReady)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[signerToken,signer?.signerId,particularsReady,refresh]);
 useEffect(()=>{if(!ownerSheetId)return;const timer=setInterval(()=>refresh({silent:true}),10000);return()=>clearInterval(timer);},[ownerSheetId,refresh]);
 useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl);},[pdfUrl]);
 useEffect(()=>()=>{const assets=new Set([ownerAssetsRef.current.sourceUrl,ownerAssetsRef.current.compiledUrl].filter(Boolean));for(const asset of assets)URL.revokeObjectURL(asset);ownerAssetsRef.current={sourceHash:"",compiledHash:"",sourceUrl:"",compiledUrl:""};},[]);
 const copyFinanceVerificationLink=async()=>{const link=window.location.origin+"/?portal=Signature%20Platform&paymentFinanceSheet="+encodeURIComponent(ownerSheetId);try{await navigator.clipboard.writeText(link);setFinanceLinkCopied(true);}catch{setError("Clipboard access is unavailable. Share this Finance verification link manually: "+link);}};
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
  try{const current=auth.currentUser;if(!current)throw new Error("Sign in before verifying your email.");await current.sendEmailVerification();setError("A Firebase verification email was sent. Open it, then return here and refresh.");}
  catch(e){setError(e?.message||"The verification email could not be sent.");}
  finally{setSendingVerification(false);}
 };
 const saveSignerParticulars=async()=>{
  setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in again before saving particulars.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/particulars",{method:"POST",headers:{Authorization:"Bearer "+idToken,"content-type":"application/json"},body:JSON.stringify({particulars}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"Payment particulars could not be saved.");
   setParticularsReady(true);setConfirmParticulars(false);setSigner(value=>({...value,particularsReady:true,particularsVersion:Number(data.particularsVersion||value.particularsVersion||0)}));
  }catch(e){setError(e?.message||"Payment particulars could not be saved.");}
 };
 const submitSignature=async()=>{
  setSubmitting(true);setError("");
  try{
   if(!signature.startsWith("data:image/png;base64,"))throw new Error("Draw or type your signature before submitting.");
   if(!consent)throw new Error("Confirm your consent to sign electronically.");
   if(!particularsReady||!confirmParticulars)throw new Error("Confirm your payment particulars before signing.");
   const current=auth.currentUser;await current?.reload();if(current?.emailVerified!==true)throw new Error("Verify your email again before signing.");
   const idToken=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(signer.sheetId)+"/signers/"+encodeURIComponent(signer.signerId)+"/sign",{method:"POST",headers:{Authorization:"Bearer "+idToken,"content-type":"application/json"},body:JSON.stringify({sessionToken,signature:{type:"drawn",value:signature},consent:true,confirmParticulars:true,particularsVersion:signer.particularsVersion}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true){if(data.code==="PAYMENT_PARTICULARS_CHANGED"){await refresh({silent:true});setConfirmParticulars(false);}throw new Error(data.error||"The signature was not accepted.");}
   setSigned(true);setPdfUrl("");setSigner(value=>({...value,status:"SIGNED",signedAt:data.signedAt}));setError(data.notificationStatus==="FAILED"?"The signature was saved, but the owner notification failed. The owner collection page remains available.":"");
  }catch(e){setError(e?.message||"The payment-sheet signature could not be submitted.");}
  finally{setSubmitting(false);}
 };
 return <main style={panel} data-payment-sheet-signing-page="true">
  <h2>Confidential payment-sheet signing</h2>
  {loading&&<p role="status">Verifying email and loading the secure payment-sheet workflow…</p>}
  {needsVerification&&<section><p>Verify the email address on your signed-in account before viewing this payment sheet.</p><button style={button} type="button" disabled={sendingVerification} onClick={sendVerification}>{sendingVerification?"Sending verification…":"Send email verification"}</button><button style={{...button,marginLeft:8}} type="button" onClick={refresh}>I have verified — refresh</button></section>}
  {error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  {collection&&<section><h3>{collection.title||"Payment sheet"} · {collection.period||""}</h3><p>Status: <strong>{collection.status}</strong></p><h4>Full source payment sheet</h4>{ownerSourceUrl&&<iframe title="Full source payment sheet" src={ownerSourceUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<h4>Compiled requester-layout sheet</h4>{ownerCompiledUrl&&<iframe title="Compiled requester-layout payment sheet" src={ownerCompiledUrl} style={{width:"100%",height:"min(55vh,620px)",border:"1px solid var(--border)",background:"#fff"}}/>}<div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}><thead><tr><th style={{textAlign:"left",padding:8}}>Signer</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead><tbody>{collection.rows.map(row=><tr key={row.signerId}><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="SIGNED"?"Signed":"Pending"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="SIGNED"?<div style={{display:"grid",gap:6}}><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"signed")}>Download signed document</button><button style={button} type="button" onClick={()=>downloadRequesterDocument(row,"details")}>Download Gateway payment details</button></div>:"Available after signing"}</td></tr>)}</tbody></table></div><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}><button style={button} type="button" onClick={copyFinanceVerificationLink}>Copy Finance verification link</button><button style={button} type="button" onClick={refresh}>Refresh signing progress</button></div>{financeLinkCopied&&<p role="status">Finance verification link copied. Share it with the designated Finance attendant; access remains Finance-authorised.</p>}</section>}
  {showSignaturePad&&signer&&<SignatureFieldConfirmationPad field={{...(signer.signatureField||{}),type:"Signature",fieldId:"payment-sheet-signature"}} onConfirm={dataUrl=>{setSignature(dataUrl);setShowSignaturePad(false);}} onCancel={()=>setShowSignaturePad(false)} allowTyped={true}/>}
  {signer&&<section><h3>Your assigned copy</h3><p>Signer: <strong>{signer.name}</strong> · Status: <strong>{signer.status==="SIGNED"?"Signed":"Pending"}</strong></p>{signed||signer.status==="SIGNED"?<p role="status">Signing is complete. A signed document copy is not available to signers.</p>:<iframe title="Your masked payment-sheet copy" src={pdfUrl} style={{width:"100%",height:"min(70vh,760px)",border:"1px solid var(--border)",background:"#fff"}}/>}{!signed&&signer.status!=="SIGNED"&&<div style={{display:"grid",gap:10,marginTop:14}}>
   {signer.particularsMode==="signer"&&!particularsReady&&<section style={{display:"grid",gap:8,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
    <h4 style={{margin:0}}>Your payment particulars</h4>
    {signer.paymentMethod==="mobile_money"?<><label>Mobile provider<input value={particulars.provider||""} onChange={e=>setParticulars(p=>({...p,provider:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Mobile number<input value={particulars.mobileNumber||""} onChange={e=>setParticulars(p=>({...p,mobileNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Registered name<input value={particulars.registeredName||""} onChange={e=>setParticulars(p=>({...p,registeredName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label></>:<><label>Bank name<input value={particulars.bankName||""} onChange={e=>setParticulars(p=>({...p,bankName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Account name<input value={particulars.accountName||""} onChange={e=>setParticulars(p=>({...p,accountName:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Account number<input value={particulars.accountNumber||""} onChange={e=>setParticulars(p=>({...p,accountNumber:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label><label>Branch / SWIFT<input value={particulars.branchOrSwift||""} onChange={e=>setParticulars(p=>({...p,branchOrSwift:e.target.value}))} style={{width:"100%",boxSizing:"border-box"}}/></label></>}
    <button style={button} type="button" onClick={saveSignerParticulars}>Save encrypted particulars</button>
   </section>}
   {signer.particularsMode==="assigner"&&!particularsReady&&<p role="status">The payer has not entered your payment particulars yet. This page checks again automatically every 10 seconds.</p>}
   {particularsReady&&<section style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}><strong>Your payment particulars</strong><p>{signer.paymentMethod==="mobile_money"?[particulars.provider,particulars.mobileNumber,particulars.registeredName].filter(Boolean).join(" · "):[particulars.bankName,particulars.accountName,particulars.accountNumber,particulars.branchOrSwift].filter(Boolean).join(" · ")}</p><label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={confirmParticulars} onChange={e=>setConfirmParticulars(e.target.checked)}/>I confirm that these payment particulars are correct.</label></section>}
   <button style={button} type="button" disabled={!particularsReady} onClick={()=>setShowSignaturePad(true)}>{signature?"Change signature":"Draw or type signature"}</button>
   <label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to sign this payment sheet electronically.</label>
   <button style={button} type="button" disabled={submitting||!signature||!particularsReady||!confirmParticulars||!consent} onClick={submitSignature}>{submitting?"Submitting signature…":"Sign this payment sheet"}</button>
  </div>}{(signed||signer.status==="SIGNED")&&<p role="status">Your signature has been recorded.</p>}</section>}
 </main>;
}
