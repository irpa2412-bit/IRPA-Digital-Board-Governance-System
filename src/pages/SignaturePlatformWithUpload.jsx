import React,{useState}from"react";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";
import ConfidentialPaymentSheetPalette from "./ConfidentialPaymentSheetPalette";
import PaymentSheetSigningPage from "./PaymentSheetSigningPage";
import PaymentSheetOversightPage from "./PaymentSheetOversightPage";
import { resolvePaymentSheetRoute } from "../utils/signature/paymentSheetRoute.mjs";
import "../utils/signature/signature-portal.css";
function SignaturePlatformWithUploadWorkspace({signerOnly=false,signingEnvelopeId=null}){
 const [doc,setDoc]=useState(null);
 const [paymentMode,setPaymentMode]=useState(false);
 const [paymentSigners,setPaymentSigners]=useState([]);
 const [signerName,setSignerName]=useState("");
 const [signerEmail,setSignerEmail]=useState("");
 const [ownerCollectionEmail,setOwnerCollectionEmail]=useState("");
 const [ownerCollectionEmailConfirmation,setOwnerCollectionEmailConfirmation]=useState("");
 const [confidentialityDeclared,setConfidentialityDeclared]=useState(false);

 const addPaymentSigner=async()=>{
  const name=signerName.trim(),email=signerEmail.trim().toLowerCase();
  if(!name||!/^\S+@\S+\.\S+$/.test(email))return;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(email));
  const signerId="email-"+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  setPaymentSigners(prev=>prev.some(item=>item.email===email)?prev:[...prev,{uid:signerId,name,email}]);
  setSignerName("");
  setSignerEmail("");
 };

 const sourceUrl=doc?.fileUrl||doc?.documentUrl||"";
 const normalizedOwnerCollectionEmail=ownerCollectionEmail.trim().toLowerCase();
 const normalizedOwnerCollectionEmailConfirmation=ownerCollectionEmailConfirmation.trim().toLowerCase();
 const ownerEmailValid=/^[^\s@<>]+@[^\s@<>]+[.][^\s@<>]+$/.test(normalizedOwnerCollectionEmail)&&normalizedOwnerCollectionEmail.length<=254;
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
     setPaymentMode(false);
     setPaymentSigners([]);
     setOwnerCollectionEmail("");
     setOwnerCollectionEmailConfirmation("");
     setConfidentialityDeclared(false);
    }}
   />
   {doc&&<div className="success-message action-feedback">PDF uploaded: <strong>{doc.title}</strong>. The uploaded PDF is selected automatically below. You can immediately create the authorization, review, signature and approval workflow.</div>}
   {doc&&<section className="panel signature-confidential-payment-workspace" style={{marginTop:14}} data-confidential-payment-sheet-entry="true" aria-label="Confidential payment sheet preparation">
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
     Prepare Confidential Payment Sheet (PDF) — secure signer-copy preparation
    </label>
    {paymentMode&&<>
     <p className="muted">Add each intended signer, then mark the shared fields and that signer's own row/signature area. The Gateway independently checks image-only redaction, stores the original privately and binds each isolated copy to its signer. No invitation is sent in Stage 1.</p>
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
       <button type="button" onClick={addPaymentSigner} disabled={!signerName.trim()||!/^[^\s@<>]+@[^\s@<>]+[.][^\s@<>]+$/.test(signerEmail.trim())}>Add signer</button>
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
      : <p className="signature-confidential-payment-locked" role="status">{!confidentialityDeclared?"Accept the confidentiality declaration to open the existing payment-sheet masking palette.": "Confirm the owner's collection email to open the existing payment-sheet masking palette."}</p>}
     <p className="muted">After every signer copy is reviewed and Gateway-validated, the requester completes submission to send all signature requests together. There is no signer hierarchy or waiting order; each signer may sign their own masked copy independently. The owner collection link is sent with the requests.</p>
    </>}
   </section>}
  </>}
  {!paymentMode&&<SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>}
  {!signerOnly&&<SignatureRecoveryOwnerEnvelopes/>}
 </div>;
}


export default function SignaturePlatformWithUpload(props={}) {
 const route=resolvePaymentSheetRoute(window.location.search);
 if(route?.mode==="invalid")return <main role="alert" className="panel">Open only one payment signer, owner collection or oversight link at a time.</main>;
 if(route?.mode==="signer")return <PaymentSheetSigningPage signerToken={route.signerToken}/>;
 if(route?.mode==="owner")return <PaymentSheetSigningPage ownerSheetId={route.ownerSheetId}/>;
 if(route?.mode==="oversight")return <PaymentSheetOversightPage sheetId={route.sheetId}/>;
 return <SignaturePlatformWithUploadWorkspace {...props}/>;
}
