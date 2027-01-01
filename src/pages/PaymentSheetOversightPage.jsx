import React,{useCallback,useEffect,useState} from "react";
import {auth} from "../firebase/config";
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {getAccessAuthoritySession,selectAccessAuthoritySession} from "../firebase/data";
async function selectedAuthoritySessionHeaders(user,requestedRole=""){
 const role=String(requestedRole||(()=>{try{return window.sessionStorage.getItem("irpaActiveAccessAuthority")||""}catch{return""}})()).trim();
 if(!role)throw new Error("Select your Payment Sheet access authority in the IRPA workspace before continuing.");
 let session=await getAccessAuthoritySession().catch(()=>null);
 if(session?.authorityRole!==role)session=await selectAccessAuthoritySession(role);
 if(session?.authorityRole!==role||(session?.uid&&session.uid!==user?.uid))throw new Error("The selected Payment Sheet access authority could not be verified for this account.");
 const sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim();
 if(!sessionId)throw new Error("The selected Payment Sheet access-authority session is unavailable.");
 return {"x-irpa-access-session":sessionId};
}

const panel={width:"calc(100% - 24px)",maxWidth:1000,boxSizing:"border-box",margin:"12px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
async function verifiedPdf(response){
 if(!response.ok)throw new Error("The authorised payment-sheet PDF is unavailable.");
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid PDF.");
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 const hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
 if(response.headers.get("x-document-sha256")!==hash)throw new Error("The payment-sheet PDF hash check failed.");
 return URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
}
export default function PaymentSheetOversightPage({sheetId="",selectedAuthority=""}){
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/$/,"");
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[overview,setOverview]=useState(null),[sourceUrl,setSourceUrl]=useState(""),[compiledUrl,setCompiledUrl]=useState(""),[comment,setComment]=useState(""),[saving,setSaving]=useState(false);
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  let nextSource="",nextCompiled="";
  try{
   if(!gateway||!sheetId)throw new Error("The payment-sheet oversight link is invalid.");
   const user=auth.currentUser;if(!user)throw new Error("Sign in with your IRPA account to continue.");
   await user.reload();if(user.emailVerified!==true)throw new Error("Verify your IRPA email address before opening oversight.");
   const token=await user.getIdToken(true),authorityHeaders=await selectedAuthoritySessionHeaders(user,selectedAuthority),headers={Authorization:"Bearer "+token,Accept:"application/json",...authorityHeaders};
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/oversight",{headers,credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Current Executive Director or DIO authority could not be verified.");
   const source=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/source.pdf",{headers,credentials:"omit",cache:"no-store"});
   nextSource=await verifiedPdf(source);
   const compiled=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/compiled.pdf",{headers,credentials:"omit",cache:"no-store"});
   nextCompiled=await verifiedPdf(compiled);
   setOverview(data);setSourceUrl(nextSource);setCompiledUrl(nextCompiled);
  }catch(e){
   if(nextSource)URL.revokeObjectURL(nextSource);if(nextCompiled)URL.revokeObjectURL(nextCompiled);
   setError(e?.message||"Payment-sheet oversight could not be loaded.");
  }finally{setLoading(false);}
 },[gateway,sheetId,selectedAuthority]);
 useEffect(()=>{refresh();},[refresh]);
 useEffect(()=>()=>{if(sourceUrl)URL.revokeObjectURL(sourceUrl);if(compiledUrl)URL.revokeObjectURL(compiledUrl);},[sourceUrl,compiledUrl]);
 const appendComment=async()=>{
  setSaving(true);setError("");
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before commenting.");
   const token=await user.getIdToken(true);
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/oversight/comments",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json",...await selectedAuthoritySessionHeaders(user,selectedAuthority)},body:JSON.stringify({comment}),credentials:"omit",cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true)throw new Error(data.error||"The oversight comment was not recorded.");
   setComment("");await refresh();
  }catch(e){setError(e?.message||"The oversight comment could not be appended.");}
  finally{setSaving(false);}
 };
 return <main style={panel} data-payment-sheet-oversight="true">
  <h2>Payment Sheet oversight</h2>
  <p>Read-only source and requester-layout compilation. Selected access authority: <strong>{selectedAuthority||"Not selected"}</strong>. Access is verified against the current IRPA authority register on every Gateway request.</p>
  {loading&&<p role="status">Verifying authority and loading the payment-sheet record…</p>}
  {error&&<p role="alert" style={{color:"var(--error,var(--text))"}}>{error}</p>}
  {overview&&<section>
   <h3>{overview.title} · {overview.period}</h3>
   <p>Verified capacity: <strong>{overview.role}</strong> · Status: <strong>{overview.status}</strong></p>
   <h4>Signer progress</h4>
   <div style={{overflowX:"auto"}}><table style={{width:"100%",minWidth:420,borderCollapse:"collapse"}}><thead><tr><th style={{textAlign:"left",padding:8}}>Signer</th><th style={{textAlign:"left",padding:8}}>Status</th><th style={{textAlign:"left",padding:8}}>Signed at</th></tr></thead><tbody>{overview.rows.map(row=><tr key={row.signerId}><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signerName}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.status==="RESIGN_REQUIRED"?"Re-sign required":row.status}</td><td style={{padding:8,borderTop:"1px solid var(--border)"}}>{row.signedAt||"—"}</td></tr>)}</tbody></table></div>
   <h4>Original source PDF</h4>{sourceUrl&&<iframe title="Read-only original payment sheet" src={sourceUrl} style={{width:"100%",height:"min(65vh,700px)",border:"1px solid var(--border)",background:"#fff"}}/>}
   <h4>Compiled requester-layout sheet</h4>{compiledUrl&&<iframe title="Read-only compiled requester payment sheet" src={compiledUrl} style={{width:"100%",height:"min(65vh,700px)",border:"1px solid var(--border)",background:"#fff"}}/>}
   <h4>Append-only DIO comments</h4>
   {(overview.comments||[]).map((item,index)=><article key={item.at+"-"+index} style={{padding:10,marginTop:8,border:"1px solid var(--border)",borderRadius:8}}><p style={{margin:0,whiteSpace:"pre-wrap"}}>{item.comment}</p><small>{item.at} · {item.actorUid}</small></article>)}
   {overview.role==="Director Internal Oversight"&&<section style={{display:"grid",gap:8,marginTop:12}}><label htmlFor="payment-dio-comment">Add a permanent oversight comment</label><textarea id="payment-dio-comment" value={comment} maxLength={2000} onChange={event=>setComment(event.target.value)} rows={4} style={{width:"100%",boxSizing:"border-box"}} placeholder="Enter an append-only oversight observation…"/><button type="button" style={button} disabled={saving||!comment.trim()} onClick={appendComment}>{saving?"Appending comment…":"Append comment"}</button><small>Comments cannot be edited or deleted. The comment and actor/time attribution are retained in the payment-sheet audit trail.</small></section>}
   {overview.role==="Executive Director"&&<p role="note">Executive Director access is read-only. Only the Director of Internal Oversight can append comments.</p>}
   <button type="button" style={{...button,marginTop:12}} disabled={loading} onClick={refresh}>Refresh oversight record</button>
  </section>}
 </main>;
}
