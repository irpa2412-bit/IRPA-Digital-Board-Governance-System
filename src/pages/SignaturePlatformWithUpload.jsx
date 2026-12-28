import React,{useEffect,useState}from"react";
import {onAuthStateChanged} from "firebase/auth";
import SignaturePlatform from"./SignaturePlatform";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import SignatureRecoveryOwnerEnvelopes from"./SignatureRecoveryOwnerEnvelopes";
 feat/payment-sheet-row-authorisation-20261227


 main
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
 feat/payment-sheet-row-authorisation-20261227
 const [paletteAuthority,setPaletteAuthority]=useState({status:"checking",role:""});
 const confidentialPaletteAllowed=paletteAuthority.status==="allowed";

 const [declarationAcceptedAt,setDeclarationAcceptedAt]=useState("");
 const [paletteAccess,setPaletteAccess]=useState({status:"checking",reason:""});
 const paymentSheetPaletteAllowed=paletteAccess.status==="allowed";
 main
 useEffect(()=>{
  let active=true,requestVersion=0;
  const checkRequester=async(current,version)=>{
   setPaletteAccess({status:"checking",reason:""});
   if(!current){if(active&&version===requestVersion)setPaletteAccess({status:"denied",reason:"Sign in with an active IRPA Member or Employee account to prepare a Payment Sheet."});return;}
   try{
    const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
    if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
    const response=await fetch(gateway+"/api/payment-sheets/palette-access",{headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||result.ok!==true)throw new Error(result.error||"The Member/Employee register check is unavailable.");
    if(active&&version===requestVersion)setPaletteAccess({status:result.allowed===true?"allowed":"denied",reason:result.allowed===true?"": "No active Member or Employee register record is linked to this signed-in account."});
   }catch(error){if(active&&version===requestVersion)setPaletteAccess({status:"denied",reason:error?.message||"The Member/Employee register check failed."});}
  };
  const unsubscribe=onAuthStateChanged(auth,current=>{const version=++requestVersion;void checkRequester(current,version);});
  return()=>{active=false;unsubscribe();};
 },[]);
 useEffect(()=>{
 feat/payment-sheet-row-authorisation-20261227
  if(paletteAuthority.status!=="allowed"&&signingType==="CONFIDENTIAL"){
   setSigningType("");
  }
 },[paletteAuthority.status,signingType]);


  if(paletteAccess.status!=="allowed"&&signingType==="PAYMENT_SHEET")setSigningType("");
 },[paletteAccess.status,signingType]);
 main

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
   {doc&&<div className="success-message action-feedback">PDF uploaded: <strong>{doc.title}</strong>. It is available to the NORMAL signature workflow. The structured Payment Sheet does not use this PDF.</div>}
  </>}
  <section className="panel signature-type-selection" data-testid="signature-type-gate" aria-label="Signing declaration and type selection">
   <h3>Signing declaration and type</h3>
   <label className="signature-confidential-payment-declaration" data-testid="signature-type-declaration">
    <input type="checkbox" checked={declarationAccepted} onChange={event=>{
     setDeclarationAccepted(event.target.checked);
     setDeclarationAcceptedAt(event.target.checked?new Date().toISOString():"");
     if(!event.target.checked)setSigningType("");
    }}/>
    <span><strong>Declaration:</strong> I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.</span>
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
        {paymentSheetPaletteAllowed&&<label className={"signature-type-choice"+(signingType==="PAYMENT_SHEET"?" is-selected":"")} data-testid="signature-type-payment-sheet-choice">
         <span className="signature-type-choice__card">
          <span className="signature-type-choice__topline">
           <input type="radio" name="signatureType" value="PAYMENT_SHEET" checked={signingType==="PAYMENT_SHEET"} onChange={()=>setSigningType("PAYMENT_SHEET")}/>
           <span className="signature-type-choice__eyebrow">PAYMENT SHEET</span>
           <span className="signature-type-choice__status">{signingType==="PAYMENT_SHEET"?"SELECTED":"SELECT"}</span>
          </span>
          <strong className="signature-type-choice__title">PAYMENT SHEET</strong>
          <span className="signature-type-choice__description">Open the Payment Sheet palette. Each signer receives only the individual payment document prepared for them.</span>
         </span>
        </label>}
       </div>
       {paletteAccess.status==="denied"&&<p className="signature-confidential-payment-locked" role="status" data-testid="payment-sheet-palette-access-denied">{paletteAccess.reason||"An active IRPA Member or Employee register identity is required to initiate a Payment Sheet."}</p>}
       {signingType&&<p className="signature-type-choice-group__selected" role="status" aria-live="polite">{signingType==="NORMAL"?"Selected: NORMAL — standard document-signing workflow.":"Selected: PAYMENT SHEET — individual payee signing documents."}</p>}
      </fieldset>}
  </section>
  {declarationAccepted&&signingType==="NORMAL"&&<section data-testid="normal-signature-palette" aria-label="Normal signature palette">
   <SignaturePlatform signerOnly={signerOnly} signingEnvelopeId={signingEnvelopeId} initialDocument={doc}/>
  </section>}
 feat/payment-sheet-row-authorisation-20261227
  {declarationAccepted&&confidentialPaletteAllowed&&signingType==="CONFIDENTIAL"&&<section data-testid="confidential-payment-sheet-palette" aria-label="Confidential Payment Sheet palette">
   <StructuredPaymentSheetPalette/>

  {declarationAccepted&&paymentSheetPaletteAllowed&&signingType==="PAYMENT_SHEET"&&<section data-testid="payment-sheet-palette" aria-label="Payment Sheet palette">
   <StructuredPaymentSheetPalette declarationAccepted={declarationAccepted} declarationAcceptedAt={declarationAcceptedAt}/>
 main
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
