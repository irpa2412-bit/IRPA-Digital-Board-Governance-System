import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:900,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};

export default function PaymentSheetRequesterPage({sheetId=""}){
 const [record,setRecord]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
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
   setRecord(data);
  }catch(e){setError(e?.message||"The requester payment-sheet register is unavailable.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{refresh();},[refresh]);
 const downloadFullSheet=async(asset)=>{
  setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in as the payment-sheet requester.");
   const token=await current.getIdToken(true),response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/"+asset+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok)throw new Error("The requester full-sheet document is unavailable.");
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid payment-sheet PDF.");
   const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),link=document.createElement("a");
   link.href=url;link.download=asset==="source"?"IRPA-payment-sheet-source.pdf":"IRPA-payment-sheet-compiled.pdf";link.click();URL.revokeObjectURL(url);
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
   link.href=url;link.download=kind==="signed"?"IRPA-signed-payment-document.pdf":"IRPA-payment-particulars.pdf";link.click();URL.revokeObjectURL(url);
  }catch(e){setError(e?.message||"The requester document could not be downloaded.");}
 };
 return <main style={panel} data-payment-sheet-requester-page="true">
  <h2>Payment Sheet — requester register</h2>
  {loading&&<p role="status">Loading requester signing progress…</p>}
  {error&&<p role="alert">{error}</p>}
  {record&&<>
   <h3>{record.title} · {record.period}</h3>
   <p>Signing status: <strong>{record.status}</strong></p>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"10px 0"}}><button type="button" style={button} onClick={()=>downloadFullSheet("source")}>Download full source sheet</button><button type="button" style={button} onClick={()=>downloadFullSheet("compiled")}>Download compiled sheet</button></div>
   <div style={{overflowX:"auto"}}>
    <table style={{width:"100%",minWidth:520,borderCollapse:"collapse"}}>
     <thead><tr><th style={{textAlign:"left",padding:8}}>Signer</th><th style={{textAlign:"left",padding:8}}>Signature</th><th style={{textAlign:"left",padding:8}}>Signed at</th><th style={{textAlign:"left",padding:8}}>Requester documents</th></tr></thead>
     <tbody>{(record.rows||[]).map(row=><tr key={row.signerId} data-testid={"requester-row-"+row.signerId}>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="PAID"?"Paid":row.status==="AUTHORISED"?"Authorised":row.status==="REJECTED"?"Rejected":row.status==="SIGNED"?"Signed":row.status==="SENT"?"Sent":"Pending"}</td>
      <td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}{row.status==="REJECTED"&&row.rejectionReason&&<p style={{margin:"4px 0 0",fontSize:12}}>Reason: {row.rejectionReason}</p>}{row.authorisation&&<p style={{margin:"4px 0 0",fontSize:12}}>Decision recorded {new Date(row.authorisation.decidedAt).toLocaleString("en-GB")}</p>}</td>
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
