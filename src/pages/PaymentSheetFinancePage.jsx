import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";

const panel={width:"calc(100% - 24px)",maxWidth:980,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--panel, #fff)"};
const button={padding:"9px 12px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
export default function PaymentSheetFinancePage({sheetId=""}){
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[rows,setRows]=useState([]),[checks,setChecks]=useState({});
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const current=auth.currentUser;if(!current)throw new Error("Sign in with an authorised Finance account.");
   await current.reload();if(current.emailVerified!==true)throw new Error("Verify your Finance account email before accessing payment records.");
   const token=await current.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/finance",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"This payment record is restricted to the designated Finance department.");
   setRows(data.rows||[]);
  }catch(e){setRows([]);setError(e?.message||"Finance payment records are unavailable.");}
  finally{setLoading(false);}
 },[gateway,sheetId]);
 useEffect(()=>{load();},[load]);
 const request=async(path,options={})=>{
  const current=auth.currentUser;if(!current)throw new Error("Sign in again with your Finance account.");
  const token=await current.getIdToken(true);
  return fetch(gateway+path,{...options,headers:{Authorization:"Bearer "+token,...(options.headers||{})},credentials:"omit",cache:"no-store"});
 };
 const uploadProof=async(row,file)=>{
  if(!file)return;
  setBusy(true);setError("");
  try{
   const form=new FormData();form.append("proof",file,file.name);
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/proof",{method:"POST",body:form});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"Payment proof could not be attached.");
   await load();
  }catch(e){setError(e?.message||"Payment proof upload failed.");}
  finally{setBusy(false);}
 };
 const downloadProof=async row=>{
  setBusy(true);setError("");
  try{
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/proof");
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Payment proof is unavailable.");}
   const bytes=new Uint8Array(await response.arrayBuffer()),digest=await crypto.subtle.digest("SHA-256",bytes);
   const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
   if(hash!==response.headers.get("x-document-sha256"))throw new Error("Payment-proof integrity check failed.");
   const url=URL.createObjectURL(new Blob([bytes],{type:response.headers.get("content-type")||"application/octet-stream"})),link=document.createElement("a");
   link.href=url;link.download=row.paymentProofFileName||"payment-proof";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e?.message||"Payment proof could not be downloaded.");}
  finally{setBusy(false);}
 };
 const verifyMobile=async row=>{
  const selected=checks[row.signerId]||{};
  if(!selected.number||!selected.name){setError("Confirm both mobile number and registered name before verification.");return;}
  setBusy(true);setError("");
  try{
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/mobile-verification",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({numberMatched:true,registeredNameMatched:true})});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"Mobile particulars could not be verified.");
   await load();
  }catch(e){setError(e?.message||"Mobile verification failed.");}
  finally{setBusy(false);}
 };
 const recordPayment=async row=>{
  if(!row.paymentProofAttached){setError("Attach separate proof of payment before recording this payment.");return;}
  setBusy(true);setError("");
  try{
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/signers/"+encodeURIComponent(row.signerId)+"/paid",{method:"POST",headers:{"content-type":"application/json","Idempotency-Key":crypto.randomUUID()},body:"{}"});
   const data=await response.json().catch(()=>({}));if(!response.ok||data.ok!==true)throw new Error(data.error||"Payment could not be recorded.");
   await load();
  }catch(e){setError(e?.message||"Payment recording failed.");}
  finally{setBusy(false);}
 };
 const downloadSchedule=async()=>{
  try{
   const response=await request("/api/payment-sheets/"+encodeURIComponent(sheetId)+"/finance.pdf");
   if(!response.ok)throw new Error("Finance schedule is unavailable.");
   const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");link.href=url;link.download="IRPA-payment-finance-report.pdf";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e?.message||"Finance schedule download failed.");}
 };
 return <main style={panel} data-payment-sheet-finance-page="true">
  <h2>Confidential payment processing — Finance department</h2>
  <p>Payment records and proof attachments are restricted to the designated Finance office. Each signed person's proof is stored separately and is not available to other signers or the requester.</p>
  {error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}><button type="button" style={button} disabled={loading||busy} onClick={load}>Refresh Finance records</button><button type="button" style={button} disabled={loading||busy} onClick={downloadSchedule}>Download Finance schedule</button></div>
  {loading&&<p role="status">Verifying Finance authority and loading payment records…</p>}
  {!loading&&rows.length===0&&!error&&<p>No signer rows are recorded for this payment sheet.</p>}
  {rows.map(row=><article key={row.signerId} style={{border:"1px solid var(--border)",borderRadius:9,padding:12,marginTop:10}}>
   <h3 style={{margin:"0 0 8px"}}>{row.signerName} · {row.status}</h3>
   <p>Signature: {row.signedAt||"Pending"} · Amount: {row.amount} {row.currency} · Method: {row.paymentMethod==="mobile_money"?"Mobile phone account":"Bank account"}</p>
   {row.particulars&&<p>Receiving particulars: {row.paymentMethod==="mobile_money"?[row.particulars.provider,row.particulars.mobileNumber,row.particulars.registeredName]:[row.particulars.bankName,row.particulars.accountName,row.particulars.accountNumber,row.particulars.branchOrSwift].filter(Boolean).join(" · ")}</p>}
   {row.paymentMethod==="mobile_money"&&<div style={{display:"grid",gap:6,margin:"10px 0"}}><label><input type="checkbox" checked={!!checks[row.signerId]?.number} onChange={e=>setChecks(prev=>({...prev,[row.signerId]:{...prev[row.signerId],number:e.target.checked}}))}/> I checked the mobile number against the registered account.</label><label><input type="checkbox" checked={!!checks[row.signerId]?.name} onChange={e=>setChecks(prev=>({...prev,[row.signerId]:{...prev[row.signerId],name:e.target.checked}}))}/> I checked the registered account name.</label><button type="button" style={button} disabled={busy||row.mobileNumberVerified||!checks[row.signerId]?.number||!checks[row.signerId]?.name} onClick={()=>verifyMobile(row)}>{row.mobileNumberVerified?"Mobile particulars verified":"Verify mobile particulars"}</button></div>}
   {row.paymentProofAttached?<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span>Separate proof: {row.paymentProofFileName}</span><button type="button" style={button} disabled={busy} onClick={()=>downloadProof(row)}>Open proof</button></div>:<label>Attach proof of payment for this signer<input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" disabled={busy||row.status!=="SIGNED"} onChange={e=>uploadProof(row,e.target.files?.[0])}/></label>}
   <button type="button" style={{...button,marginTop:10}} disabled={busy||row.status!=="SIGNED"||row.flagged||!row.paymentProofAttached||(row.paymentMethod==="mobile_money"&&!row.mobileNumberVerified)} onClick={()=>recordPayment(row)}>{row.status==="PAID"?"Payment recorded":"Record payment"}</button>
   {row.status==="PAID"&&<p role="status">Finance-only payment record: recorded {row.paidAt||""}.</p>}
  </article>)}
 </main>;
}
