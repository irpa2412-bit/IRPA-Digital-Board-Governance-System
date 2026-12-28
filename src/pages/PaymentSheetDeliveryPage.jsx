import React,{useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import PaymentSheetCompletePdfViewer from "../components/PaymentSheetCompletePdfViewer.jsx";

export default function PaymentSheetDeliveryPage({sheetId,documentId}){
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[pdfUrl,setPdfUrl]=useState("");
 useEffect(()=>{
  let cancelled=false,objectUrl="";
  (async()=>{
   setLoading(true);setError("");
   try{
    const user=auth.currentUser;
    if(!user)throw new Error("Sign in with the recipient email account to open this authorised document.");
    await user.reload();
    if(user.emailVerified!==true)throw new Error("Verify the recipient email address before opening the authorised document.");
    let gateway=String(getGoogleDriveGatewayUrl()||"");while(gateway.endsWith("/"))gateway=gateway.slice(0,-1);
    if(!gateway)throw new Error("The secure Payment Sheet Gateway is unavailable.");
    const endpoint=documentId==="compiled"?"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/finance-compiled.pdf":"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/delivery/"+encodeURIComponent(documentId);
    const response=await fetch(gateway+endpoint,{headers:{Authorization:"Bearer "+await user.getIdToken(true),Accept:"application/pdf"},credentials:"omit",cache:"no-store"});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"This account is not authorised to access the delivered document.");}
    const blob=await response.blob();
    if(blob.type!=="application/pdf")throw new Error("The Gateway did not return a valid PDF document.");
    objectUrl=URL.createObjectURL(blob);
    if(!cancelled)setPdfUrl(objectUrl);
   }catch(e){if(!cancelled)setError(e?.message||"The authorised document could not be opened.");}
   finally{if(!cancelled)setLoading(false);}
  })();
  return()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl)};
 },[sheetId,documentId]);
 return <main className="panel" style={{maxWidth:1100,margin:"24px auto",padding:20}}>
  <span className="eyebrow">IRPA · CONFIDENTIAL PAYMENT SHEET DELIVERY</span>
  <h1>{documentId==="compiled"?"Final compiled authorised pages":"Authorised signer-row document"}</h1>
  <p>Access is checked by the Gateway against the verified Implementer email or the active Finance attendant UID. The link itself is not an access credential and forwarding it does not grant access.</p>
  {loading&&<p role="status">Verifying recipient and retrieving the authorised PDF…</p>}
  {error&&<p role="alert" className="error-message">{error}</p>}
  {pdfUrl&&<><div style={{display:"flex",justifyContent:"flex-end",marginBottom:10}}><a className="primary-button" href={pdfUrl} download={"IRPA-authorised-payment-sheet-"+sheetId+".pdf"}>Download authorised PDF</a></div><PaymentSheetCompletePdfViewer src={pdfUrl} label="Authorised Payment Sheet document"/></>}
 </main>;
}
