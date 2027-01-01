import React,{useCallback,useEffect,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};

export default function PaymentSheetRequesterPage({sheetId="",onRegisterOpened,onClose}){
 const [record,setRecord]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[authoriserEmail,setAuthoriserEmail]=useState(""),[authoriserReason,setAuthoriserReason]=useState(""),[authoriserBusy,setAuthoriserBusy]=useState(false) ,[authoriserMessage,setAuthoriserMessage]=useState(""),[selectedSignerIds,setSelectedSignerIds]=useState([]),[requesterCheckAccepted,setRequesterCheckAccepted]=useState(false),[checkedBy,setCheckedBy]=useState(""),[notRequester,setNotRequester]=useState(false);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/manage",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(response.status===403&&data.code==="PAYMENT_SHEET_OWNER_REQUIRED"){
    setRecord(null);
    setNotRequester(false);
    setError("This secure link opens the requester register only. Sign in with the IRPA account that initiated this Payment Sheet. It does not open the Executive Director or ED-delegate authorisation declaration.");
    return;
   }
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This payment-sheet register is restricted to its authenticated requester.");
   setRecord(data);setAuthoriserEmail(String(data.authoriserEmail||""));setCheckedBy(String(data.requesterCheckDeclaration?.checkedBy||""));setRequesterCheckAccepted(false);onRegisterOpened?.();
  }catch(e){setError(e?.message||"The requester payment-sheet register is unavailable.");}
  finally{setLoading(false);}
 },[gateway,sheetId,onRegisterOpened]);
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
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/send",{method:"POST",headers:{Authorization:"Bearer "+await current.getIdToken(true),"content-type":"application/json",Accept:"application/json"},body:JSON.stringify({signerIds:selectedSignerIds,requesterDeclaration:{accepted:requesterCheckAccepted,version:"IRPA-PAYMENT-SHEET-REQUESTER-CHECK-1.0",text:"I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation."},checkedBy:checkedBy.trim()}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"The Payment Sheet could not be sent for authorisation.");
   setAuthoriserMessage("Reviewed signed rows sent to the current ED or ED delegate. The requester declaration and checked-by record were saved.");setRequesterCheckAccepted(false);setSelectedSignerIds([]);await refresh();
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
 if(notRequester)return null;
 return <main style={panel} data-payment-sheet-requester-page="true">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><h2 style={{margin:0}}>Payment Sheet — requester register</h2><button type="button" aria-label="Close Payment Sheet requester register" onClick={()=>onClose?.()} style={{...button,background:"var(--surface-raised)",color:"var(--text)",border:"1px solid var(--border)"}}>Close</button></div>
  {loading&&<p role="status">Loading requester signing progress…</p>}
  {error&&<p role="alert">{error}</p>}
  {record&&<>
   <h3>{record.title} · {record.period}</h3>
   <p>Signing status: <strong>{record.status}</strong></p>{record.requesterAccessExpiresAt&&<p role="note">Temporary requester viewing access expires {new Date(record.requesterAccessExpiresAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"})} (East Africa time). The Finance archive is retained permanently after this access expires.</p>}
   <p>Authoriser: <strong>{record.authoriserStatus==="ASSIGNED"?record.authoriserEmail:"No authoriser"}</strong></p>
   {record.canReassignAuthoriser&&<section aria-label="Select a Payment Sheet authoriser" style={{margin:"12px 0",padding:12,border:"1px solid var(--border)",borderRadius:8}}>
    <h3 style={{marginTop:0}}>Select authoriser</h3>
    <p>Select the current Executive Director or an employee with an active ED-issued Payment Sheet approver delegation. The selected officer does not need to have logged into the app. Selection does not send an email; payees continue signing through their email links.</p>
    <label>Authoriser email<input aria-label="Replacement Payment Sheet authoriser email" type="email" value={authoriserEmail} onChange={event=>setAuthoriserEmail(event.target.value)} style={{display:"block",width:"100%",maxWidth:440,boxSizing:"border-box",padding:9,marginTop:5}}/></label>
    <label>Reason for selecting or replacing the authoriser<textarea aria-label="Payment Sheet authoriser assignment reason" value={authoriserReason} onChange={event=>setAuthoriserReason(event.target.value)} maxLength={2000} rows={3} style={{display:"block",width:"100%",boxSizing:"border-box",padding:9,marginTop:5,background:"var(--surface)",color:"var(--text)",border:"1px solid var(--border)"}}/></label>
    <button type="button" style={{...button,marginTop:8}} disabled={authoriserBusy||!authoriserEmail.trim()} onClick={assignAuthoriser}>{authoriserBusy?"Checking…":"Select authoriser"}</button>
    {authoriserMessage&&<p role="status">{authoriserMessage}</p>}
   </section>}
   {record.authoriserStatus==="ASSIGNED"&&selectedSignerIds.length>0&&<section aria-label="Send selected signed rows for authorisation" style={{margin:"12px 0",padding:12,border:"1px solid var(--border)",borderRadius:8}}>
    <p>Selected authoriser: <strong>{record.authoriserEmail}</strong></p>
    <p>{selectedSignerIds.length} signed row(s) selected. Review each returned signed document and its payment particulars before proceeding.</p>
    <label style={{display:"flex",gap:8,alignItems:"flex-start",margin:"10px 0"}}>
     <input type="checkbox" checked={requesterCheckAccepted} onChange={event=>setRequesterCheckAccepted(event.target.checked)}/>
     <span><strong>Requester review declaration:</strong> I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation.</span>
    </label>
    <label style={{display:"grid",gap:5,margin:"10px 0"}}>Checked by — full name and position
     <input aria-label="Checked by — full name and position" value={checkedBy} onChange={event=>setCheckedBy(event.target.value)} maxLength={160} autoComplete="name" style={{width:"100%",maxWidth:520,boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:7,background:"var(--surface)",color:"var(--text)"}}/>
    </label>
    {record.requesterCheckDeclaration?.accepted&&selectedSignerIds.length>0&&selectedSignerIds.every(signerId=>(record.requesterCheckDeclaration.signerIds||[]).includes(signerId))&&<p role="status">Previous review recorded for these selected rows: {record.requesterCheckDeclaration.checkedBy||"Name not recorded"} · {record.requesterCheckDeclaration.acceptedAt?new Date(record.requesterCheckDeclaration.acceptedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"}):"Date recorded"}.</p>}
    <button type="button" style={button} disabled={authoriserBusy||!requesterCheckAccepted||checkedBy.trim().length<3} onClick={sendForAuthorization}>{authoriserBusy?"Sending…":record.authoriserLinkDeliveryStatus==="SENT"?"SEND SELECTED ROWS / RESEND LINK":"SEND FOR AUTHORIZATION"}</button>
   </section>}
   {record.canRevokeAuthoriser&&<button type="button" style={{...button,background:"#8a3030",margin:"8px 0"}} disabled={authoriserBusy} onClick={revokeAuthoriser}>{authoriserBusy?"Revoking…":"REVOKE AUTHORIZER SELECTION"}</button>}
   {record.authoriserLinkDeliveryStatus==="SENT"&&<p role="status">Authorisation link sent to {record.authoriserEmail}. Only rows selected and submitted by the requester are visible to the authoriser.</p>}
   {!record.canReassignAuthoriser&&record.authoriserStatus!=="ASSIGNED"&&<p role="status">No current authoriser is assigned. Select the current ED or an active ED delegate; payee signing can continue independently.</p>}
   <div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"10px 0"}}><button type="button" style={button} onClick={()=>downloadFullSheet("source")}>Download full source sheet</button><button type="button" style={button} onClick={()=>downloadFullSheet("compiled")}>Download compiled sheet</button></div>
   <div style={{overflowX:"auto"}}>
    <table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}>
     <thead><tr><th style={{textAlign:"left",padding:8}}>Send</th><th style={{textAlign:"left",padding:8}}>Signer</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead>
     <tbody>{(record.rows||[]).map(row=><tr key={row.signerId} data-testid={"requester-row-"+row.signerId}>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{!record.authoriserLegacyReadOnly&&record.authoriserStatus==="ASSIGNED"&&row.status==="SIGNED"&&row.confirmed===true&&!row.flagged?<input aria-label={"Select "+row.signerName+" for authorisation"} type="checkbox" checked={selectedSignerIds.includes(row.signerId)} onChange={event=>setSelectedSignerIds(current=>event.target.checked?[...new Set([...current,row.signerId])]:current.filter(id=>id!==row.signerId))}/>:row.authoriserNoticeStatus==="SENT"?"Sent":"—"}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td>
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
