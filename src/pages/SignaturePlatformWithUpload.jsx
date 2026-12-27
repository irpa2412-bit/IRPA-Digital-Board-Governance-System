import React,{useEffect,useState}from"react";
import {onAuthStateChanged} from "firebase/auth";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";
import ConfidentialPaymentSheetPalette from "./ConfidentialPaymentSheetPalette";
import StructuredPaymentSheetPalette from "./StructuredPaymentSheetPalette";
import PaymentSheetSigningPage from "./PaymentSheetSigningPage";
import PaymentSheetOversightPage from "./PaymentSheetOversightPage";
import PaymentSheetRequesterPage from "./PaymentSheetRequesterPage";
import { resolvePaymentSheetRoute } from "../utils/signature/paymentSheetRoute.mjs";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {requestPaymentPaletteAuthority} from "../utils/paymentSheetPaletteAuthority.mjs";
import "../utils/signature/signature-portal.css";

function SignaturePlatformWithUploadWorkspace({signerOnly=false,signingEnvelopeId=null}){
 const [doc,setDoc]=useState(null);
 const [signingType,setSigningType]=useState("");
 const [declarationAccepted,setDeclarationAccepted]=useState(false);
 // Preserve the existing PDF-based confidential workflow as a separate, explicitly selected path.
 const [showLegacyPaymentWorkflow,setShowLegacyPaymentWorkflow]=useState(false);
 const [paymentMode,setPaymentMode]=useState(false);
 const [paymentSigners,setPaymentSigners]=useState([]);
 const [signerName,setSignerName]=useState("");
 const [signerEmail,setSignerEmail]=useState("");
 const [ownerCollectionEmail,setOwnerCollectionEmail]=useState("");
 const [ownerCollectionEmailConfirmation,setOwnerCollectionEmailConfirmation]=useState("");
 const [confidentialityDeclared,setConfidentialityDeclared]=useState(false);
 const [paletteAuthority,setPaletteAuthority]=useState({status:"checking",role:"",message:""});
 const [authorityRetry,setAuthorityRetry]=useState(0);
 const confidentialPaletteAllowed=paletteAuthority.status==="allowed";
 useEffect(()=>{
  let active=true,requestVersion=0;
  const checkAuthority=async(current,version)=>{
   setPaletteAuthority({status:"checking",role:"",message:""});
   if(!current){if(active&&version===requestVersion)setPaletteAuthority({status:"unauthenticated",role:"",message:"Sign in with an authorised IRPA account to check confidential palette access."});return;}
   try{
    const result=await requestPaymentPaletteAuthority({gateway:getGoogleDriveGatewayUrl(),token:await current.getIdToken()});
    if(active&&version===requestVersion)setPaletteAuthority({...result,message:""});
   }catch(error){
    if(active&&version===requestVersion)setPaletteAuthority({status:"error",role:"",message:error?.message||"The Gateway could not verify palette authority. Retry the check; access has not been denied."});
   }
  };
  const unsubscribe=onAuthStateChanged(auth,current=>{
   const version=++requestVersion;
   void checkAuthority(current,version);
  });
  return()=>{active=false;unsubscribe();};
 },[authorityRetry]);
 useEffect(()=>{
  if(paletteAuthority.status!=="allowed"&&signingType==="CONFIDENTIAL"){
   setSigningType("");
   setShowLegacyPaymentWorkflow(false);
   setPaymentMode(false);
   setConfidentialityDeclared(false);
  }
 },[paletteAuthority.status,signingType]);

 const addPaymentSigner=async()=>{
  const name=signerName.trim(),email=signerEmail.trim().toLowerCase();
  if(!name||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(email));
  const signerId="email-"+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  setPaymentSigners(prev=>prev.some(item=>item.email===email)?prev:[...prev,{uid:signerId,name,email}]);
  setSignerName("");
  setSignerEmail("");
 };

 const sourceUrl=doc?.fileUrl||doc?.documentUrl||"";
 const normalizedOwnerCollectionEmail=ownerCollectionEmail.trim().toLowerCase();
 const normalizedOwnerCollectionEmailConfirmation=ownerCollectionEmailConfirmation.trim().toLowerCase();
 const ownerEmailValid=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(normalizedOwnerCollectionEmail)&&normalizedOwnerCollectionEmail.length<=254;
 const ownerEmailConfirmed=ownerEmailValid&&normalizedOwnerCollectionEmail===normalizedOwnerCollectionEmailConfirmation;
 const paymentPaletteReady=paymentMode&&confidentialityDeclared&&ownerEmailConfirmed;

 return <div className="signature-portal-scope">
  {!signerOnly&&<>
   <ControlledDocumentUpload
    purpose="Signature Source Document"
    deferSave
    showSaveButton
    submitLabel="Upload Document"
    onUploaded={value=>{
     setDoc(value);
     setSigningType("");
     setDeclarationAccepted(false);
     setShowLegacyPaymentWorkflow(false);
     setPaymentMode(false);
     setPaymentSigners([]);
     setSignerName("");
     setSignerEmail("");
     setOwnerCollectionEmail("");
     setOwnerCollectionEmailConfirmation("");
     setConfidentialityDeclared(false);
    }}
   />
   {doc&&<div className="success-message action-feedback">PDF uploaded: <strong>{doc.title}</strong>. It is available to the NORMAL signature workflow. The structured CONFIDENTIAL Payment Sheet does not use this PDF.</div>}
  </>}
  <section className="panel signature-type-selection" data-testid="signature-type-gate" aria-label="Signing declaration and type selection">
   <h3>Signing declaration and type</h3>
   <label className="signature-confidential-payment-declaration" data-testid="signature-type-declaration">
    <input type="checkbox" checked={declarationAccepted} onChange={event=>{
     setDeclarationAccepted(event.target.checked);
     if(!event.target.checked)setSigningType("");
    }}/>
    <span><strong>Declaration:</strong> I confirm that I am authorised to initiate this signing workflow, have selected the correct signing type, and understand that each signer may access only the document content authorised for them. I will not distribute confidential source material beyond its authorised recipients.</span>
   </label>
   {!declarationAccepted
    ? <p className="signature-confidential-payment-locked" role="status">Complete the declaration before selecting a signing type or opening a signature palette.</p>
    : <fieldset className="signature-type-choice-group" data-testid="signature-type-selection" aria-describedby="signature-type-choice-help">
       <legend>Choose signing type</legend>
       <p id="signature-type-choice-help" className="signature-type-choice-group__help">Select one signing route. The matching palette opens only after you choose it.</p>
       <div className="signature-type-choice-grid">
        <label className={"signature-type-choice"+(signingType==="NORMAL"?" is-selected":"")} data-testid="signature-type-normal-choice">
         <span className="signature-type-choice__card">
          <span className="signature-type-choice__topline">
           <input type="radio" name="signatureType" value="NORMAL" checked={signingType==="NORMAL"} onChange={()=>setSigningType("NORMAL")}/>
           <span className="signature-type-choice__eyebrow">STANDARD DOCUMENT SIGNING</span>
           <span className="signature-type-choice__status">{signingType==="NORMAL"?"SELECTED":"SELECT"}</span>
          </span>
          <strong className="signature-type-choice__title">NORMAL</strong>
          <span className="signature-type-choice__description">Use the existing Signature Invitation palette for ordinary document signing, signer assignments and signature fields.</span>
         </span>
        </label>
        {confidentialPaletteAllowed&&<label className={"signature-type-choice"+(signingType==="CONFIDENTIAL"?" is-selected":"")} data-testid="signature-type-confidential-choice">
         <span className="signature-type-choice__card">
          <span className="signature-type-choice__topline">
           <input type="radio" name="signatureType" value="CONFIDENTIAL" checked={signingType==="CONFIDENTIAL"} onChange={()=>setSigningType("CONFIDENTIAL")}/>
           <span className="signature-type-choice__eyebrow">CONFIDENTIAL PAYMENT SHEET</span>
           <span className="signature-type-choice__status">{signingType==="CONFIDENTIAL"?"SELECTED":"SELECT"}</span>
          </span>
          <strong className="signature-type-choice__title">CONFIDENTIAL</strong>
          <span className="signature-type-choice__description">Open the confidential Payment Sheet palette. Each signer receives only the content and row authorised for them.</span>
         </span>
        </label>}
       </div>
       {paletteAuthority.status==="checking"&&<p className="signature-confidential-payment-locked" role="status">Verifying authority to open the CONFIDENTIAL Payment Sheet palette…</p>}
       {paletteAuthority.status==="error"&&<p className="signature-confidential-payment-locked" role="alert">{paletteAuthority.message} <button type="button" onClick={()=>setAuthorityRetry(value=>value+1)}>Retry authority check</button></p>}
       {paletteAuthority.status==="unauthenticated"&&<p className="signature-confidential-payment-locked" role="status">{paletteAuthority.message}</p>}
       {paletteAuthority.status==="denied"&&<p className="signature-confidential-payment-locked" role="status">The CONFIDENTIAL Payment Sheet palette is reserved for the Executive Director, Director of Internal Oversight and registered Finance Persons. This account is not authorised; NORMAL signing remains available.</p>}
       {signingType&&<p className="signature-type-choice-group__selected" role="status" aria-live="polite">{signingType==="NORMAL"?"Selected: NORMAL — standard document-signing workflow.":"Selected: CONFIDENTIAL — confidential Payment Sheet palette."}</p>}
      </fieldset>}
  </section>
  {declarationAccepted&&signingType==="NORMAL"&&<section data-testid="normal-signature-palette" aria-label="Normal signature palette">
   <SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>
  </section>}
  {declarationAccepted&&confidentialPaletteAllowed&&signingType==="CONFIDENTIAL"&&<section data-testid="confidential-payment-sheet-palette" aria-label="Confidential Payment Sheet palette">
   <StructuredPaymentSheetPalette/>
   {!signerOnly&&<section className="signature-confidential-payment-workspace" style={{marginTop:16}} data-testid="existing-pdf-confidential-workflow">
    <button type="button" className="text-button" onClick={()=>setShowLegacyPaymentWorkflow(value=>!value)}>
     {showLegacyPaymentWorkflow?"Close existing PDF confidential workflow":"Open existing PDF confidential workflow"}
    </button>
    {showLegacyPaymentWorkflow&&<>
     {!doc?<p role="status">Upload a source PDF above to use this existing PDF-based workflow. The new structured Payment Sheet above does not require a PDF.</p>:<section className="panel" style={{marginTop:12}} data-confidential-payment-sheet-entry="true" aria-label="Existing PDF confidential payment sheet preparation">
      <label style={{display:"flex",gap:10,alignItems:"center",fontWeight:800}}>
       <input type="checkbox" checked={paymentMode} onChange={event=>{
        const enabled=event.target.checked;
        setPaymentMode(enabled);
        if(!enabled){
         setConfidentialityDeclared(false);
         setOwnerCollectionEmail("");
         setOwnerCollectionEmailConfirmation("");
        }
       }}/>
       Prepare existing Confidential Payment Sheet (PDF) — secure signer-copy preparation
      </label>
      {paymentMode&&<>
       <p className="muted">This is the retained PDF-based workflow. Add each intended signer, then mark shared fields and that signer's own row/signature area. The Gateway independently checks image-only redaction, stores the original privately and binds each isolated copy to its signer. No invitation is sent in Stage 1.</p>
       <div className="signature-confidential-payment-owner-email" data-testid="payment-sheet-owner-collection-email">
        <label>Email for collecting signatures (document owner)
         <input type="email" required autoComplete="email" value={ownerCollectionEmail} onChange={event=>{
          setOwnerCollectionEmail(event.target.value);
          setOwnerCollectionEmailConfirmation("");
         }} placeholder="Enter the email that will collect the completed signatures"/>
        </label>
        <label>Confirm owner's collection email
         <input type="email" required autoComplete="off" value={ownerCollectionEmailConfirmation} onChange={event=>setOwnerCollectionEmailConfirmation(event.target.value)} placeholder="Re-enter the collection email"/>
        </label>
        <p className="signature-confidential-payment-locked" role="status">
         {ownerCollectionEmailConfirmation?(ownerEmailConfirmed?"Collection email confirmed.":"The two email addresses must match exactly."):"Enter and confirm the collection email. It may belong to someone other than the signed-in user."}
        </p>
       </div>
       <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:8}}>
        <label>Signer name<input value={signerName} onChange={event=>setSignerName(event.target.value)} placeholder="Full name"/></label>
        <label>Signer email<input type="email" value={signerEmail} onChange={event=>setSignerEmail(event.target.value)} placeholder="name@example.org"/></label>
        <div style={{display:"flex",alignItems:"end"}}>
         <button type="button" onClick={addPaymentSigner} disabled={!signerName.trim()||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(signerEmail.trim())}>Add signer</button>
        </div>
       </div>
       {paymentSigners.length>0&&<div style={{display:"grid",gap:6,marginTop:10}}>
        {paymentSigners.map(s=><div key={s.uid} style={{display:"flex",justifyContent:"space-between",gap:8}}>
         <span>{s.name} · {s.email}</span>
         <button type="button" className="text-button" onClick={()=>setPaymentSigners(prev=>prev.filter(x=>x.uid!==s.uid))}>Remove</button>
        </div>)}
       </div>}
       <label className="signature-confidential-payment-declaration">
        <input type="checkbox" checked={confidentialityDeclared} onChange={event=>setConfidentialityDeclared(event.target.checked)}/>
        <span><strong>Confidentiality declaration:</strong> I confirm that this is an authorised confidential payment document, that the shared regions and signer-specific regions will be reviewed for accuracy, and that no unmasked source content will be distributed to signers.</span>
       </label>
       {paymentPaletteReady
        ? <ConfidentialPaymentSheetPalette sourceUrl={sourceUrl} documentId={doc.id} recipients={paymentSigners} ownerCollectionEmail={normalizedOwnerCollectionEmail}/>
        : <p className="signature-confidential-payment-locked" role="status">{!confidentialityDeclared?"Accept the confidentiality declaration to open the existing payment-sheet masking palette.":"Confirm the owner's collection email to open the existing payment-sheet masking palette."}</p>}
       <p className="muted">The existing workflow retains its own PDF masking, signer-copy review and Gateway validation. It is separate from the structured Payment Sheet above.</p>
      </>}
     </section>}
    </>}
   </section>}
  </section>}
  {!signerOnly&&<SignatureRecoveryOwnerEnvelopes/>}
 </div>;
}

export default function SignaturePlatformWithUpload(props={}) {
 const route=resolvePaymentSheetRoute(window.location.search);
 if(route?.mode==="invalid")return <main role="alert" className="panel">Open only one payment signer, owner collection or oversight link at a time.</main>;
 if(route?.mode==="signer")return <PaymentSheetSigningPage signerToken={route.signerToken}/>;
 if(route?.mode==="owner")return <PaymentSheetSigningPage ownerSheetId={route.ownerSheetId}/>;
 if(route?.mode==="oversight")return <PaymentSheetOversightPage sheetId={route.sheetId}/>;
 if(route?.mode==="requester")return <PaymentSheetRequesterPage sheetId={route.sheetId}/>;
 return <SignaturePlatformWithUploadWorkspace {...props}/>;
}
