import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};

export default function PaymentSheetRequesterPage({sheetId=""}){
 const [record,setRecord]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[authoriserEmail,setAuthoriserEmail]=useState(""),[authoriserReason,setAuthoriserReason]=useState(""),[authoriserBusy,setAuthoriserBusy]=useState(false),[authoriserMessage,setAuthoriserMessage]=useState("");
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/manage",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This payment-sheet register is restricted to its authenticated requester.");
   setRecord(data);setAuthoriserEmail(String(data.authoriserEmail||""));
  }catch(e){setError(e?.message||"The requester payment-sheet register is unavailable.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{
  let active=true;
  const unsubscribe=onAuthStateChanged(auth,current=>{
   if(!active)return;
   if(current){refresh();return;}
   setRecord(null);setError("Sign in as the payment-sheet requester.");setLoading(false);
  });
  return()=>{active=false;unsubscribe();};
 },[refresh]);
 const assignAuthoriser=async()=>{
  setError("");setAuthoriserMessage("");
  const email=authoriserEmail.trim().toLowerCase();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)){setError("Enter a valid authoriser email.");return;}
  setAuthoriserBusy(true);
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({email,reason:authoriserReason.trim()}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The authoriser assignment could not be recorded.");
   setAuthoriserMessage(data.authoriserStatus==="ASSIGNED"?"Authoriser selected. Review the selection, then choose SEND FOR AUTHORIZATION.":"No current authoriser found for that email. Choose a currently delegated officer.");
   await refresh();
  }catch(e){setError(e?.message||"The authoriser assignment failed.");}
  finally{setAuthoriserBusy(false);}
 };
 const revokeAuthoriser=async()=>{
  setError("");setAuthoriserMessage("");setAuthoriserBusy(true);
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/revoke",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The authoriser link could not be revoked.");
   setAuthoriserMessage("The authoriser link was revoked. Select a currently delegated authoriser when ready.");await refresh();
  }catch(e){setError(e?.message||"The authoriser link could not be revoked.");}
  finally{setAuthoriserBusy(false);}
 };
 const sendForAuthorization=async()=>{
  setError("");setAuthoriserMessage("");setAuthoriserBusy(true);
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/send",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The Payment Sheet could not be sent for authorisation.");
   setAuthoriserMessage("Sent for authorisation to the selected current ED or ED delegate.");await refresh();
  }catch(e){setError(e?.message||"The Payment Sheet could not be sent for authorisation.");}
  finally{setAuthoriserBusy(false);}
 };
 const downloadFullSheet=async(asset)=>{
  setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const token=await current.getIdToken(true),response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/"+asset+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok)throw new Error("The requester full-sheet document is unavailable.");
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid payment-sheet PDF.");
   const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),link=document.createElement("a");
   link.href=url;link.download=asset==="source"?"IRPA-payment-sheet-source.pdf":"IRPA-payment-sheet-compiled.pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e?.message||"The full payment-sheet PDF could not be downloaded.");}
 };
 const download=async(row,kind)=>{
  setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const token=await current.getIdToken(true),route=kind==="signed"?"requester-signed":"requester-payment-details";
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/"+route+"/"+encodeURIComponent(row.signerId)+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok)throw new Error("The requester-only document is not available yet.");
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid requester PDF.");
   const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),link=document.createElement("a");
   link.href=url;link.download=kind==="signed"?"IRPA-signed-payment-document.pdf":"IRPA-payment-particulars.pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e?.message||"The requester document could not be downloaded.");}
 };
 return <main style={panel} data-payment-sheet-requester-page="true">
  <h2>Payment Sheet — requester register</h2>
  {loading&&<p role="status">Loading requester signing progress…</p>}
  {error&&<p role="alert">{error}</p>}
  {record&&<>
   <h3>{record.title} · {record.period}</h3>
   <p>Signing status: <strong>{record.status}</strong></p>{record.requesterAccessExpiresAt&&<p role="note">Temporary requester viewing access expires {new Date(record.requesterAccessExpiresAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"})} (East Africa time). The Finance archive is retained permanently after this access expires.</p>}
   <p>Authoriser: <strong>{record.authoriserStatus==="ASSIGNED"?record.authoriserEmail:"No authoriser"}</strong></p>
   {record.canReassignAuthoriser&&<section aria-label="Select a Payment Sheet authoriser" style={{margin:"12px 0",padding:12,border:"1px solid var(--border)",borderRadius:8}}>
    <h3 style={{marginTop:0}}>Select authoriser</h3>
    <p>No current authorised officer is assigned, or the previous assignment is no longer valid. Enter the current Executive Director’s email or an employee email with an active ED-issued Payment Sheet approver delegation. An unregistered or unauthorised address returns as “No authoriser”; it does not stop payee signing.</p>
    <label>Authoriser email<input aria-label="Replacement Payment Sheet authoriser email" type="email" value={authoriserEmail} onChange={event=>setAuthoriserEmail(event.target.value)} style={{display:"block",width:"100%",maxWidth:440,boxSizing:"border-box",padding:9,marginTop:5}}/></label>
    <label>Reason for selecting or replacing the authoriser<textarea aria-label="Payment Sheet authoriser assignment reason" value={authoriserReason} onChange={event=>setAuthoriserReason(event.target.value)} maxLength={2000} rows={3} style={{display:"block",width:"100%",boxSizing:"border-box",padding:9,marginTop:5,background:"var(--surface)",color:"var(--text)",border:"1px solid var(--border)"}}/></label>
    <button type="button" style={{...button,marginTop:8}} disabled={authoriserBusy||!authoriserEmail.trim()||!authoriserReason.trim()} onClick={assignAuthoriser}>{authoriserBusy?"Checking…":"Select authoriser"}</button>
    {authoriserMessage&&<p role="status">{authoriserMessage}</p>}
   </section>}
   {record.authoriserStatus==="ASSIGNED"&&record.authoriserLinkDeliveryStatus!=="SENT"&&(record.rows||[]).some(row=>row.status==="SIGNED")&&<section aria-label="Send Payment Sheet for authorisation" style={{margin:"12px 0",padding:12,border:"1px solid var(--border)",borderRadius:8}}>
    <p>Selected authoriser: <strong>{record.authoriserEmail}</strong></p>
    <button type="button" style={button} disabled={authoriserBusy} onClick={sendForAuthorization}>{authoriserBusy?"Sending…":"SEND FOR AUTHORIZATION"}</button>
   </section>}
   {record.authoriserStatus==="ASSIGNED"&&(record.rows||[]).some(row=>row.status==="SIGNED")&&<button type="button" style={{...button,background:"#8a3030",margin:"8px 0"}} disabled={authoriserBusy} onClick={revokeAuthoriser}>{authoriserBusy?"Revoking…":"REVOKE AUTHORIZER LINK"}</button>}
   {record.authoriserLinkDeliveryStatus==="SENT"&&<section aria-label="Pending authorisation request" style={{margin:"12px 0",padding:12,border:"1px solid var(--border)",borderRadius:8}}><p role="status">Authorization request pending with {record.authoriserEmail}.</p>{(record.rows||[]).some(row=>row.status==="SIGNED")&&<button type="button" style={button} disabled={authoriserBusy} onClick={sendForAuthorization}>{authoriserBusy?"Resending…":"RESEND AUTHORIZATION EMAIL"}</button>}</section>}
   {!record.canReassignAuthoriser&&record.authoriserStatus!=="ASSIGNED"&&<p role="status">Payee signatures are pending. If no authorised officer matches the nominated email, this sheet returns here for reassignment after a payee signs.</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"10px 0"}}><button type="button" style={button} onClick={()=>downloadFullSheet("source")}>Download full source sheet</button><button type="button" style={button} onClick={()=>downloadFullSheet("compiled")}>Download compiled sheet</button></div>
   <div style={{overflowX:"auto"}}>
    <table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}>
     <thead><tr><th style={{textAlign:"left",padding:8}}>Signer</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead>
     <tbody>{(record.rows||[]).map(row=><tr key={row.signerId} data-testid={"requester-row-"+row.signerId}>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="PAID"?"Paid":row.status==="AUTHORISED"?"Authorised":row.status==="REJECTED"?"Rejected":row.status==="SIGNED"?"Signed":row.status==="SENT"?"Sent":"Pending"}</td>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}{row.status==="REJECTED"&&row.rejectionReason&&<p style={{margin:"4px 0 0",fontSize:12}}>Reason: {row.rejectionReason}</p>}{row.authorisation&&<p style={{margin:"4px 0 0",fontSize:12}}>Decision recorded {new Date(row.authorisation.decidedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"})}</p>}</td>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.requesterSignedDocumentAvailable?<div style={{display:"grid",gap:6}}>
       <button type="button" style={button} onClick={()=>download(row,"signed")}>Download signed document</button>
       {row.requesterPaymentDetailsAvailable&&<button type="button" style={button} onClick={()=>download(row,"details")}>Download Gateway payment details</button>}
      </div>:"Available after signing"}</td>
     </tr>)}</tbody>
    </table>
   </div>
   <button type="button" style={{...button,marginTop:12}} onClick={refresh} disabled={loading}>Refresh signing progress</button>
  </>}
 </main>;
}
