import React,{useEffect,useState}from"react";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";
import ConfidentialPaymentSheetPalette from "./ConfidentialPaymentSheetPalette";
import PaymentSheetSigningPage from "./PaymentSheetSigningPage";
import PaymentSheetOversightPage from "./PaymentSheetOversightPage";
import PaymentSheetFinancePage from "./PaymentSheetFinancePage";
import { resolvePaymentSheetRoute } from "../utils/signature/paymentSheetRoute.mjs";
import "../utils/signature/signature-portal.css";
function SignaturePlatformWithUploadWorkspace({signerOnly=false,signingEnvelopeId=null}){
 const [doc,setDoc]=useState(null);
 const [paymentMode,setPaymentMode]=useState(false);
 const [paymentSource,setPaymentSource]=useState(null);
 const [paymentSourceError,setPaymentSourceError]=useState("");
 const [paymentSigners,setPaymentSigners]=useState([]);
 const [signerName,setSignerName]=useState("");
 const [signerEmail,setSignerEmail]=useState("");
 const [ownerCollectionEmail,setOwnerCollectionEmail]=useState("");
 const [ownerCollectionEmailConfirmation,setOwnerCollectionEmailConfirmation]=useState("");
 const [confidentialityDeclared,setConfidentialityDeclared]=useState(false);
 useEffect(()=>{const url=paymentSource?.url;return()=>{if(url)URL.revokeObjectURL(url);};},[paymentSource]);

 const selectPaymentPdf=async event=>{
  const file=event.target.files?.[0]||null;
  setPaymentSourceError("");
  if(!file){setPaymentSource(null);return;}
  if(!/\.pdf$/i.test(file.name)){setPaymentSource(null);setPaymentSourceError("Select a PDF file for confidential payment signing.");event.target.value="";return;}
  if(file.size>10*1024*1024){setPaymentSource(null);setPaymentSourceError("The confidential payment PDF must not exceed 10 MB.");event.target.value="";return;}
  try{
   const header=new Uint8Array(await file.slice(0,5).arrayBuffer());
   if(String.fromCharCode(...header)!=="%PDF-")throw new Error("The selected file is not a valid PDF.");
   setPaymentSource({file,url:URL.createObjectURL(file)});
  }catch(error){setPaymentSource(null);setPaymentSourceError(error?.message||"The selected PDF could not be read.");event.target.value="";}
 };
 const addPaymentSigner=async()=>{
  const name=signerName.trim(),email=signerEmail.trim().toLowerCase();
  if(!name||!/^[^\s@<>]+@[^\s@<>]+[.][^\s@<>]+$/.test(email))return;
  if(paymentSigners.some(item=>item.email===email))return;
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(email));
  const signerId="email-"+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  setPaymentSigners(prev=>prev.some(item=>item.email===email)?prev:[...prev,{uid:signerId,name,email}]);
  setSignerName("");
  setSignerEmail("");
 };
 const sourceUrl=paymentSource?.url||"";
 const normalizedOwnerCollectionEmail=ownerCollectionEmail.trim().toLowerCase();
 const normalizedOwnerCollectionEmailConfirmation=ownerCollectionEmailConfirmation.trim().toLowerCase();
 const ownerEmailValid=/^[^\s@<>]+@[^\s@<>]+[.][^\s@<>]+$/.test(normalizedOwnerCollectionEmail)&&normalizedOwnerCollectionEmail.length<=254;
 const ownerEmailConfirmed=ownerEmailValid&&normalizedOwnerCollectionEmail===normalizedOwnerCollectionEmailConfirmation;
 const paymentPaletteReady=paymentMode&&confidentialityDeclared&&ownerEmailConfirmed;
 const paymentPaletteInputsReady=Boolean(sourceUrl)&&paymentSigners.length>0;
 const paymentPreparationStatus=!paymentSource?.url?"Select the confidential payment PDF first.":!paymentSigners.length?"Add at least one signer.":!ownerEmailConfirmed?"Enter and confirm the document-owner collection email.":!confidentialityDeclared?"Accept the confidentiality declaration to enable masking.":"The payment-sheet masking workspace is ready."; 

 return <div className="signature-portal-scope">
  {!signerOnly&&<section className="panel signature-confidential-payment-workspace" style={{marginTop:14}} data-confidential-payment-sheet-entry="true" aria-label="Confidential payment sheet preparation">
   <label style={{display:"flex",gap:10,alignItems:"center",fontWeight:800}}>
    <input type="checkbox" checked={paymentMode} onChange={event=>{
     const enabled=event.target.checked;
     setPaymentMode(enabled);
     if(!enabled){setConfidentialityDeclared(false);setOwnerCollectionEmail("");setOwnerCollectionEmailConfirmation("");setPaymentSource(null);setPaymentSourceError("");}
    }}/>
    Prepare Confidential Payment Sheet — secure signer-copy preparation
   </label>
   {paymentMode&&<>
    <p className="muted">This is a separate payment-only upload. It does not require saving the PDF into the general controlled-document archive. The original stays with the requester; signers receive only their individually masked copies.</p>
    <label className="signature-confidential-payment-file">Confidential payment PDF (maximum 10 MB)
     <input type="file" accept=".pdf,application/pdf" onChange={selectPaymentPdf}/>
    </label>
    {paymentSource?.file&&<p role="status">Selected PDF: <strong>{paymentSource.file.name}</strong> · {(paymentSource.file.size/1024/1024).toFixed(2)} MB</p>}
    {paymentSourceError&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{paymentSourceError}</p>}
    <div className="signature-confidential-payment-owner-email" data-testid="payment-sheet-owner-collection-email">
     <label>Email for collecting signatures (document owner)
      <input type="email" required autoComplete="email" value={ownerCollectionEmail} onChange={event=>{setOwnerCollectionEmail(event.target.value);setOwnerCollectionEmailConfirmation("");}} placeholder="Enter the email that will collect the completed signatures"/>
     </label>
     <label>Confirm owner's collection email
      <input type="email" required autoComplete="off" value={ownerCollectionEmailConfirmation} onChange={event=>setOwnerCollectionEmailConfirmation(event.target.value)} placeholder="Re-enter the collection email"/>
     </label>
     <p className="signature-confidential-payment-locked" role="status">{ownerCollectionEmailConfirmation?(ownerEmailConfirmed?"Collection email confirmed.":"The two email addresses must match exactly."):"Enter and confirm the collection email. It may belong to someone other than the signed-in user."}</p>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:8}}>
     <label>Signer name<input value={signerName} onChange={event=>setSignerName(event.target.value)} placeholder="Full name"/></label>
     <label>Signer email<input type="email" value={signerEmail} onChange={event=>setSignerEmail(event.target.value)} placeholder="name@example.org"/></label>
     <div style={{display:"flex",alignItems:"end"}}><button type="button" onClick={addPaymentSigner} disabled={!signerName.trim()||!/^[^\s@<>]+@[^\s@<>]+[.][^\s@<>]+$/.test(signerEmail.trim())}>Add signer</button></div>
    </div>
    {paymentSigners.length>0&&<div style={{display:"grid",gap:6,marginTop:10}}>{paymentSigners.map(s=><div key={s.uid} style={{display:"flex",justifyContent:"space-between",gap:8}}><span>{s.name} · {s.email}</span><button type="button" className="text-button" onClick={()=>setPaymentSigners(prev=>prev.filter(x=>x.uid!==s.uid))}>Remove</button></div>)}</div>}
    <label className="signature-confidential-payment-declaration">
     <input type="checkbox" checked={confidentialityDeclared} onChange={event=>setConfidentialityDeclared(event.target.checked)}/>
     <span><strong>Confidentiality declaration:</strong> I confirm that this is an authorised confidential payment document, that the shared regions and signer-specific regions will be reviewed for accuracy, and that no unmasked source content will be distributed to signers.</span>
    </label>
    {paymentPaletteReady&&paymentPaletteInputsReady?<ConfidentialPaymentSheetPalette sourceUrl={sourceUrl} documentId={paymentSource.file.name} recipients={paymentSigners} ownerCollectionEmail={normalizedOwnerCollectionEmail}/>:<p className="signature-confidential-payment-locked" role="status">{paymentPreparationStatus}</p>}
    <p className="muted">Mark the fields on the PDF preview by dragging over each region. Generate and review every signer copy, submit those copies for Gateway validation, then use the requester submission button to send all requests together. There is no signing hierarchy or waiting order.</p>
   </>}
  </section>}
  {!signerOnly&&!paymentMode&&<>
   <ControlledDocumentUpload purpose="Signature Source Document" deferSave showSaveButton submitLabel="Upload Document" onUploaded={value=>setDoc(value)}/>
   {doc&&<div className="success-message action-feedback">PDF uploaded: <strong>{doc.title}</strong>. The uploaded PDF is selected automatically below. You can immediately create the authorization, review, signature and approval workflow.</div>}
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
 if(route?.mode==="finance")return <PaymentSheetFinancePage sheetId={route.financeSheetId}/>;
 return <SignaturePlatformWithUploadWorkspace {...props}/>;
}
