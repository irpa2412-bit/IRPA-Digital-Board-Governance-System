import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:980,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--panel, #fff)"};
const button={padding:"9px 12px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
export default function PaymentSheetFinancePage({sheetId=""}){
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[rows,setRows]=useState([]);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in with an authorised Finance account.");
   await current.reload();if(current.emailVerified!==true)throw new Error("Verify your Finance account email before accessing confidential records.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/finance",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This record is restricted to the designated Finance department.");
   setRows((data.rows||[]).filter(row=>row.status==="SIGNED"));
  }catch(e){setRows([]);setError(e?.message||"Finance verification records are unavailable.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{load();},[load]);
 const request=async(path,options={})=>{
  const current=auth.currentUser;if(!current)throw new Error("Sign in again with your Finance account.");
  const token=await current.getIdToken(true);
  return fetch(gateway+path,{...options,headers:{Authorization:"Bearer "+token,...(options.headers||{})},credentials:"omit",cache:"no-store"});
 };
 const uploadDocument=async(row,file)=>{
  if(!file)return;
  setBusy(true);setError("");
  try{
   const form=new FormData();form.append("document",file,file.name);
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/verification-document",{method:"POST",body:form});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Verification document could not be attached.");
   await load();
  }catch(e){setError(e?.message||"Verification document upload failed.");}
  finally{setBusy(false);}
 };
 const downloadDocument=async row=>{
  setBusy(true);setError("");
  try{
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/verification-document");
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Verification document is unavailable.");}
   const bytes=new Uint8Array(await response.arrayBuffer()),digest=await crypto.subtle.digest("SHA-256",bytes);
   const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
   if(hash!==response.headers.get("x-document-sha256"))throw new Error("Verification-document integrity check failed.");
   const url=URL.createObjectURL(new Blob([bytes],{type:response.headers.get("content-type")||"application/octet-stream"})),link=document.createElement("a");
   link.href=url;link.download=row.verificationDocumentFileName||"verification-document";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e?.message||"Verification document could not be downloaded.");}
  finally{setBusy(false);}
 };
 return <main style={panel} data-payment-sheet-finance-page="true">
  <h2>Confidential signature verification — Finance</h2>
  <p>Finance can review each signed row, its authorised amount, payment method and signer-supplied particulars. A separate verification document may be attached to each signed person. This workspace does not initiate, control, record or confirm any transaction. Attachments are restricted to Finance and are not visible to signers or the sender.</p>
  {error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  <button type="button" style={button} disabled={loading||busy} onClick={load}>Refresh signed rows</button>
  {loading&&<p role="status">Verifying Finance authority and loading signed rows…</p>}
  {!loading&&rows.length===0&&!error&&<p>No signed rows are available for Finance verification.</p>}
  {rows.map(row=><article key={row.signerId} style={{border:"1px solid var(--border)",borderRadius:9,padding:12,marginTop:10}}>
   <h3 style={{margin:"0 0 8px"}}>{row.signerName} · Signed</h3>
   <p>Signed: {row.signedAt||"—"} · Amount: {row.amount} {row.currency} · Method: {row.paymentMethod==="mobile_money"?"Mobile phone account":"Bank account"}</p>
   {row.particulars&&<p>Receiving particulars: {row.paymentMethod==="mobile_money"?[row.particulars.provider,row.particulars.mobileNumber,row.particulars.registeredName]:[row.particulars.bankName,row.particulars.accountName,row.particulars.accountNumber,row.particulars.branchOrSwift].filter(Boolean).join(" · ")}</p>}
   {row.verificationDocumentAttached?<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span>Verification document: {row.verificationDocumentFileName}</span><button type="button" style={button} disabled={busy} onClick={()=>downloadDocument(row)}>Download document</button></div>:<label>Attach a payment document for verification only<input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" disabled={busy} onChange={e=>uploadDocument(row,e.target.files?.[0])}/></label>}
  </article>)}
 </main>;
}
