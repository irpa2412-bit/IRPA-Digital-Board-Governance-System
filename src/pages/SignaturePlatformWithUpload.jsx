import React,{useEffect,useState}from"react";
import {onAuthStateChanged} from "firebase/auth";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";

import StructuredPaymentSheetPalette from "./StructuredPaymentSheetPalette";
import PaymentSheetSigningPage from "./PaymentSheetSigningPage";
import PaymentSheetOversightPage from "./PaymentSheetOversightPage";
import PaymentSheetRequesterPage from "./PaymentSheetRequesterPage";
import PaymentSheetAuthorisationInbox from "./PaymentSheetAuthorisationInbox";
import { resolvePaymentSheetRoute } from "../utils/signature/paymentSheetRoute.mjs";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import "../utils/signature/signature-portal.css";

function SignaturePlatformWithUploadWorkspace({signerOnly=false,signingEnvelopeId=null}){
 const [doc,setDoc]=useState(null);
 const [signingType,setSigningType]=useState("");
 const [declarationAccepted,setDeclarationAccepted]=useState(false);
 const [paletteAuthority,setPaletteAuthority]=useState({status:"checking",role:""});
 const confidentialPaletteAllowed=paletteAuthority.status==="allowed";
 useEffect(()=>{
  let active=true,requestVersion=0;
  const checkAuthority=async(current,version)=>{
   setPaletteAuthority({status:"checking",role:""});
   if(!current){if(active&&version===requestVersion)setPaletteAuthority({status:"denied",role:""});return;}
   try{
    let gateway=String(getGoogleDriveGatewayUrl()||"");
    while(gateway.endsWith("/"))gateway=gateway.slice(0,-1);
    if(!gateway)throw new Error("Gateway unavailable");
    const response=await fetch(gateway+"/api/payment-sheets/palette-access",{headers:{Authorization:"Bearer "+await current.getIdToken(),Accept:"application/json"},credentials:"omit",cache:"no-store"});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||result.ok!==true)throw new Error("Authority check failed");
    if(active&&version===requestVersion)setPaletteAuthority({status:result.allowed===true?"allowed":"denied",role:String(result.authorityRole||"")});
   }catch{
    if(active&&version===requestVersion)setPaletteAuthority({status:"denied",role:""});
   }
  };
  const unsubscribe=onAuthStateChanged(auth,current=>{
   const version=++requestVersion;
   void checkAuthority(current,version);
  });
  return()=>{active=false;unsubscribe();};
 },[]);
 useEffect(()=>{
  if(paletteAuthority.status!=="allowed"&&signingType==="CONFIDENTIAL"){
   setSigningType("");
  }
 },[paletteAuthority.status,signingType]);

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
       {paletteAuthority.status==="denied"&&<p className="signature-confidential-payment-locked" role="status">The CONFIDENTIAL Payment Sheet palette is reserved for the Executive Director, Director of Internal Oversight and registered Finance Persons. This account is not authorised; NORMAL signing remains available.</p>}
       {signingType&&<p className="signature-type-choice-group__selected" role="status" aria-live="polite">{signingType==="NORMAL"?"Selected: NORMAL — standard document-signing workflow.":"Selected: CONFIDENTIAL — confidential Payment Sheet palette."}</p>}
      </fieldset>}
  </section>
  {declarationAccepted&&signingType==="NORMAL"&&<section data-testid="normal-signature-palette" aria-label="Normal signature palette">
   <SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>
  </section>}
  {declarationAccepted&&confidentialPaletteAllowed&&signingType==="CONFIDENTIAL"&&<section data-testid="confidential-payment-sheet-palette" aria-label="Confidential Payment Sheet palette">
   <StructuredPaymentSheetPalette/>
  </section>}
  {!signerOnly&&<PaymentSheetAuthorisationInbox/>}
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
