import React,{useState}from"react";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";
import ConfidentialPaymentSheetPalette from "./ConfidentialPaymentSheetPalette";
export default function SignaturePlatformWithUpload({signerOnly=false,signingEnvelopeId=null}){
 const[doc,setDoc]=useState(null),[paymentMode,setPaymentMode]=useState(false),[paymentSigners,setPaymentSigners]=useState([]),[signerName,setSignerName]=useState(""),[signerEmail,setSignerEmail]=useState(""),[reviewedCopies,setReviewedCopies]=useState([]);
 const addPaymentSigner=()=>{const name=signerName.trim(),email=signerEmail.trim().toLowerCase();if(!name||!/^\S+@\S+\.\S+$/.test(email))return;setPaymentSigners(prev=>[...prev,{uid:"preview-"+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)),name,email}]);setSignerName("");setSignerEmail("");setReviewedCopies([]);};
 const sourceUrl=doc?.fileUrl||doc?.documentUrl||"";
 return <div>
 {!signerOnly&&<><ControlledDocumentUpload purpose="Signature Source Document" deferSave showSaveButton submitLabel="Upload Document" onUploaded={value=>{setDoc(value);setPaymentMode(false);setPaymentSigners([]);setReviewedCopies([]);}}/>{doc&&<div className="success-message action-feedback">PDF uploaded: <strong>{doc.title}</strong>. The uploaded PDF is selected automatically below. You can immediately create the authorization, review, signature and approval workflow.</div>}
 {doc&&<section className="panel" style={{marginTop:14,border:"1px solid var(--border)"}} data-confidential-payment-sheet-entry="true">
  <label style={{display:"flex",gap:10,alignItems:"center",fontWeight:800}}><input type="checkbox" checked={paymentMode} onChange={e=>{setPaymentMode(e.target.checked);setReviewedCopies([]);}}/>Prepare Confidential Payment Sheet (PDF) — isolated preview</label>
  {paymentMode&&<>
   <p className="muted">Add each intended signer, then mark the shared fields and that signer's own row/signature area. The source PDF is never sent to a signer by this preview workflow.</p>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:8}}>
    <label>Signer name<input value={signerName} onChange={e=>setSignerName(e.target.value)} placeholder="Full name"/></label>
    <label>Signer email<input type="email" value={signerEmail} onChange={e=>setSignerEmail(e.target.value)} placeholder="name@example.org"/></label>
    <div style={{display:"flex",alignItems:"end"}}><button type="button" onClick={addPaymentSigner} disabled={!signerName.trim()||!/^\S+@\S+\.\S+$/.test(signerEmail.trim())}>Add signer</button></div>
   </div>
   {paymentSigners.length>0&&<div style={{display:"grid",gap:6,marginTop:10}}>{paymentSigners.map(s=><div key={s.uid} style={{display:"flex",justifyContent:"space-between",gap:8}}><span>{s.name} · {s.email}</span><button type="button" className="text-button" onClick={()=>{setPaymentSigners(prev=>prev.filter(x=>x.uid!==s.uid));setReviewedCopies([]);}}>Remove</button></div>)}</div>}
   <ConfidentialPaymentSheetPalette sourceUrl={sourceUrl} documentId={doc.id} recipients={paymentSigners} onCopiesReady={setReviewedCopies}/>
   {reviewedCopies.length>0&&<p role="status">All {reviewedCopies.length} signer copies have been individually reviewed. They are still preview-only until Gateway validation, durable storage, hash binding and signer-specific authenticated retrieval are connected.</p>}<p className="muted">Preview-only stage: Gateway validation, durable storage, hash binding and signer-specific authenticated retrieval are not yet connected. No invitation or dispatch control is available.</p>
  </>}
 </section>}
 </>}
 {!paymentMode&&<SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>}
 {!signerOnly&&<SignatureRecoveryOwnerEnvelopes/>}
 </div>;
}
