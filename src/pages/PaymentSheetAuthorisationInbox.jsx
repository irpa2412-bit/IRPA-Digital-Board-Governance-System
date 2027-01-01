import React,{useCallback,useEffect,useRef,useState} from "react";
import {onAuthStateChanged} from "firebase/auth";
import {auth} from "../firebase/config";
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
import {getGoogleDriveGatewayUrl} from "../firebase/gatewayUrl";
import {doc,getDoc} from "firebase/firestore";
import {db} from "../firebase/config";

const panel={width:"calc(100% - 24px)",maxWidth:1100,boxSizing:"border-box",margin:"14px auto",padding:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
const button={padding:"10px 14px",border:0,borderRadius:7,background:"#174a78",color:"#fff",fontWeight:700,cursor:"pointer"};
const input={width:"100%",boxSizing:"border-box",padding:9,border:"1px solid var(--border)",borderRadius:7,background:"var(--surface)",color:"var(--text)"};

export default function PaymentSheetAuthorisationInbox({sheetId="",selectedAuthority=""}={}){
 const [available,setAvailable]=useState(false),[authority,setAuthority]=useState(null),[tasks,setTasks]=useState([]),[availabilityReason,setAvailabilityReason]=useState("Sign in to check whether you have Payment Sheet authorisation tasks.");
 const [decisions,setDecisions]=useState({}),[loading,setLoading]=useState(true),[busyId,setBusyId]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState(""),[reviewTaskId,setReviewTaskId]=useState("");
 const [signatureProfile,setSignatureProfile]=useState(null),[signatureProfileError,setSignatureProfileError]=useState(""),[confirmedSignature,setConfirmedSignature]=useState(""),[signaturePadOpen,setSignaturePadOpen]=useState(false);
 const [documentUrls,setDocumentUrls]=useState({}),[documentErrors,setDocumentErrors]=useState({});
 const documentUrlsRef=useRef({});
 const refreshSequence=useRef(0);
 const gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
 const refresh=useCallback(async(userOverride=auth.currentUser)=>{
  const sequence=++refreshSequence.current;
  setLoading(true);setError("");setMessage("");setAvailable(false);setAuthority(null);setTasks([]);setDecisions({});Object.values(documentUrlsRef.current).forEach(url=>URL.revokeObjectURL(url));documentUrlsRef.current={};setDocumentUrls({});setDocumentErrors({});setSignatureProfile(null);setSignatureProfileError("");setConfirmedSignature("");setSignaturePadOpen(false);setReviewTaskId("");setAvailabilityReason("Verifying sign-in and current ED delegation…");
  try{
   const user=userOverride;
   if(!user)throw new Error("Sign in to check pending Payment Sheet authorisations.");
   if(!gateway)throw new Error("The secure Gateway URL is unavailable.");
   let profileSnapshot=null,profileReadError="";
   try{profileSnapshot=await getDoc(doc(db,"signatureProfiles",user.uid));}catch{profileReadError="Unable to verify your saved Signature Profile. Refresh before authorising.";}
   if(sequence!==refreshSequence.current)return;
   const profile=profileSnapshot?.exists()?profileSnapshot.data():null;
   const profileMatches=profile?.uid===user.uid&&String(profile.email||"").trim().toLowerCase()===String(user.email||"").trim().toLowerCase()&&String(profile.status||"").toLowerCase()==="active"&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(String(profile.signatureUrl||""))&&/^[a-f0-9]{64}$/i.test(String(profile.signatureSha256||""));
   const usableProfile=profileMatches?profile:null;
   const profileError=profileReadError||(profileSnapshot?.exists()&&!profileMatches?"A saved Signature Profile exists but is not active or does not match this account. Contact the System Owner before authorising.":!profileSnapshot?.exists()?"An active saved Signature Profile is required before a Payment Sheet decision can be recorded.":"");
   setSignatureProfile(usableProfile);setSignatureProfileError(profileError);
   const endpoint=sheetId?gateway+"/api/payment-sheets/"+encodeURIComponent(sheetId)+"/authoriser/open":gateway+"/api/payment-sheets/authorisation-tasks";
    const authToken=await user.getIdToken(true);
    const authorityHeaders=await selectedAuthoritySessionHeaders(user,selectedAuthority);
    const response=await fetch(endpoint,{
     headers:{Authorization:"Bearer "+authToken,Accept:"application/json",...authorityHeaders},
     credentials:"omit",cache:"no-store"
    });
    const data=await response.json().catch(()=>({}));
   if(sequence!==refreshSequence.current)return;
   if(response.status===403){setAvailable(false);setAuthority(null);setTasks([]);setDecisions({});setSignatureProfile(null);setSignatureProfileError("");setConfirmedSignature("");setAvailabilityReason("No authorisation items are assigned to this account: only the current Executive Director or an active ED delegate can decide signed Payment Sheet rows.");return;}
   if(!response.ok||data.ok!==true)throw new Error(data.error||"Pending Payment Sheet authorisations are unavailable.");
   const availableTasks=sheetId?(data.task?[data.task]:[]):(Array.isArray(data.tasks)?data.tasks:[]);
    setAvailable(true);setAvailabilityReason("");setAuthority(data.authority||null);setTasks(availableTasks);
    const nextDecisions={};
    for(const task of availableTasks){
     nextDecisions[task.id]={};
     for(const row of task.rows||[])nextDecisions[task.id][row.signerId]={decision:"",reason:""};
    }
    setDecisions(nextDecisions);
    const loaded=await Promise.all(availableTasks.map(async task=>{
     try{
      const documentResponse=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(task.id)+"/authoriser/document.pdf",{headers:{Authorization:"Bearer "+authToken,Accept:"application/pdf",...authorityHeaders},credentials:"omit",cache:"no-store"});
      if(!documentResponse.ok){const failure=await documentResponse.json().catch(()=>({}));throw new Error(failure.error||"The complete signed document could not be opened.");}
      const bytes=new Uint8Array(await documentResponse.arrayBuffer());
      if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid complete signed PDF.");
      const digest=await crypto.subtle.digest("SHA-256",bytes),hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
      if(documentResponse.headers.get("x-document-sha256")!==hash)throw new Error("The complete signed document failed its SHA-256 response check.");
      return {id:task.id,url:URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}))};
     }catch(error){return {id:task.id,error:error?.message||"The complete signed document could not be loaded."};}
    }));
    if(sequence!==refreshSequence.current){loaded.forEach(item=>{if(item.url)URL.revokeObjectURL(item.url)});return;}
    const urls={},errors={};for(const item of loaded){if(item.url)urls[item.id]=item.url;else errors[item.id]=item.error;}
    documentUrlsRef.current=urls;setDocumentUrls(urls);setDocumentErrors(errors);
  }catch(e){if(sequence!==refreshSequence.current)return;const reason=e?.message||"Unable to retrieve Payment Sheet authorisations.";setAvailable(false);setAuthority(null);setTasks([]);setDecisions({});setSignatureProfile(null);setSignatureProfileError("");setConfirmedSignature("");setAvailabilityReason("No authorisation items are shown: "+reason);setError(reason);}
  finally{if(sequence===refreshSequence.current)setLoading(false);}
 },[gateway,sheetId,selectedAuthority]);
 useEffect(()=>{const unsubscribe=onAuthStateChanged(auth,user=>{void refresh(user);});return ()=>{unsubscribe();refreshSequence.current++;Object.values(documentUrlsRef.current).forEach(url=>URL.revokeObjectURL(url));documentUrlsRef.current={};};},[refresh]);
 const update=(sheetId,signerId,field,value)=>{
  setReviewTaskId("");
  if(field==="decision"){
   setConfirmedSignature("");setSignaturePadOpen(false);setError("");
   const current={...(decisions[sheetId]||{})};
   const previousSelection=Object.entries(current).some(([id,row])=>id!==signerId&&Boolean(row?.decision));
   if(value){
    for(const id of Object.keys(current))if(id!==signerId&&current[id]?.decision)current[id]={...current[id],decision:"",reason:""};
   }
   current[signerId]={...(current[signerId]||{decision:"",reason:""}),decision:value,reason:value?current[signerId]?.reason||"":""};
   setDecisions(old=>({...old,[sheetId]:current}));
   setMessage(value&&previousSelection?"Only one signed payee row may be selected at a time. The previous row selection was cleared; confirm your saved signature for this row.":"");
   return;
  }
  setDecisions(old=>({...old,[sheetId]:{...(old[sheetId]||{}),[signerId]:{...(old[sheetId]?.[signerId]||{decision:"",reason:""}),[field]:value}}}));
 };
 const review=task=>{
  setError("");setMessage("");
  const selected=(task.rows||[]).map(row=>({signerId:row.signerId,...(decisions[task.id]?.[row.signerId]||{})})).filter(row=>row.decision);
  if(selected.length!==1){setError("Authorise or reject one signed payee row at a time.");return;}
  if(selected.some(row=>row.decision==="REJECTED"&&!String(row.reason||"").trim())){setError("A rejection reason is required before review.");return;}
  if(signatureProfileError){setError(signatureProfileError);return;}
  if(!confirmedSignature){setError("Confirm your active saved Signature Profile specimen before reviewing the decision.");return;}
  if(!task.requesterIdentity?.name||!task.requesterIdentity?.title||!authority?.displayName||!(authority?.appointmentTitle||authority?.role)){setError("Verified requester and authoriser names and official titles must be present before the decision can be reviewed.");return;}
  setReviewTaskId(task.id);
 };
 const submit=async task=>{
  setError("");setMessage("");
  const selected=(task.rows||[]).map(row=>({signerId:row.signerId,...(decisions[task.id]?.[row.signerId]||{})})).filter(row=>row.decision);
  if(selected.length!==1){setError("Authorise or reject one signed payee row at a time.");return;}
  if(selected.some(row=>row.decision==="REJECTED"&&!String(row.reason||"").trim())){setError("Every rejected row requires a reason.");return;}
  if(signatureProfileError){setError(signatureProfileError);return;}
  if(!confirmedSignature){setError("Confirm your active saved Signature Profile specimen before submitting this row.");return;}
  if(reviewTaskId!==task.id){setError("Review the requester, authoriser, decision comment and signature placement before recording this decision.");return;}
  setBusyId(task.id);
  try{
   const user=auth.currentUser;if(!user)throw new Error("Sign in again before submitting authorisation.");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(task.id)+"/authorisation",{
    method:"POST",headers:{Authorization:"Bearer "+await user.getIdToken(true),"content-type":"application/json",Accept:"application/json",...await selectedAuthoritySessionHeaders(user,selectedAuthority)},
    credentials:"omit",cache:"no-store",body:JSON.stringify({decisions:selected.map(row=>({signerId:row.signerId,decision:row.decision,reason:row.reason||""})),signature:{type:"drawn",value:confirmedSignature}})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.ok!==true){if([401,403,409].includes(response.status))await refresh();throw new Error(data.error||"The authorisation decision was not accepted.");}
   setConfirmedSignature("");setSignaturePadOpen(false);setReviewTaskId("");
   await refresh(auth.currentUser);
   setMessage("The selected signer-row decision was recorded.");
  }catch(e){setError(e?.message||"The authorisation decision failed.");}
  finally{setBusyId("");}
 };
 return <section style={panel} data-testid="payment-sheet-authorisation-pane" data-payment-sheet-authorisation-inbox="true" aria-label="Payment Sheet authorisation pane">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
   <div><span className="eyebrow">PAYMENT SHEET</span><h2 className="payment-sheet-authorisation-heading" style={{margin:"4px 0"}}>Pending signer-row authorisations</h2>
    {authority&&<p style={{margin:"4px 0",opacity:.8}}>Verified authoriser: <strong>{authority.displayName||authority.authorityRole||"Name unavailable"}</strong> · {authority.appointmentTitle||authority.role||authority.authorityRole} · {authority.capacity}</p>}
   </div>
   <button type="button" style={button} onClick={()=>void refresh()} disabled={loading||Boolean(busyId)}>Refresh</button>
  </div>
  {loading&&<p role="status">Checking pending authorisations…</p>}
  {error&&<p role="alert">{error}</p>}
  {signatureProfileError&&<p role="alert">{signatureProfileError}</p>}
  {message&&<p role="status">{message}</p>}
  {!loading&&!available&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">{availabilityReason}</p>}
  {!loading&&available&&tasks.length===0&&<p role="status" data-testid="payment-sheet-authorisation-empty-reason">No signed signer rows are currently awaiting your decision. This authorisation pane remains open; refresh to check again.</p>}
  {tasks.map(task=><article key={task.id} style={{marginTop:14,padding:12,border:"1px solid var(--border)",borderRadius:9,background:"var(--surface)"}}>
   <h3 style={{margin:"0 0 4px"}}>{task.title}</h3>
   <p style={{margin:"0 0 10px",opacity:.78}}>{task.period} · Reference {task.id} · {task.status}</p>{task.legacyReadOnly&&<p role="status" data-testid="payment-sheet-legacy-read-only">This Payment Sheet was sent under the previous routing and is shown read-only pending owner review. Only its historically sent, signed rows are visible; unsigned and unsubmitted rows are hidden. No decision can be recorded from this item.</p>}{task.temporaryAccessExpiresAt&&<p role="note">Temporary authoriser viewing access expires {new Date(task.temporaryAccessExpiresAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"})} (East Africa time).</p>}{!task.legacyReadOnly&&task.rows.every(row=>!row.canDecide)&&<p role="status">This Payment Sheet has been decided. Read-only access remains available until the expiry shown above; no further decision can be submitted.</p>}
   {documentUrls[task.id]?<iframe title={"Complete signed Payment Sheet "+task.id} src={documentUrls[task.id]} style={{width:"100%",height:"min(70vh,760px)",border:"1px solid var(--border)",borderRadius:8,background:"#fff"}}/>:<p role="status">{documentErrors[task.id]||"Loading the complete signed Payment Sheet for review…"}</p>}
   <div style={{display:"grid",gap:10}}>
    {task.rows.map(row=>{
     const value=decisions[task.id]?.[row.signerId]||{decision:"",reason:""};
     return <div key={row.signerId} style={{padding:10,border:"1px solid var(--border)",borderRadius:8}}>
      <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
       <strong>{row.signerName}</strong>
       <span>{row.currency||"TZS"} {Number(row.amount||0).toLocaleString("en-TZ")} · Signed {row.signedAt?new Date(row.signedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"}):"—"}</span>
      </div>
      {row.canDecide?<div style={{display:"grid",gridTemplateColumns:"minmax(190px,.45fr) minmax(220px,1fr)",gap:9,marginTop:9}}>
       <label>Decision
        <select aria-label={"Decision for "+row.signerName} style={input} value={value.decision} onChange={event=>update(task.id,row.signerId,"decision",event.target.value)}>
         <option value="">Select decision</option><option value="AUTHORISED">AUTHORISE</option><option value="REJECTED">REJECT</option>
        </select>
       </label>
       {value.decision&&<label>{value.decision==="REJECTED"?"Reason for rejection (required)":"Authorisation comment (optional)"}
        <textarea aria-label={(value.decision==="REJECTED"?"Rejection reason for ":"Authorisation comment for ")+row.signerName} style={{...input,minHeight:58,resize:"vertical"}} value={value.reason} onChange={event=>update(task.id,row.signerId,"reason",event.target.value)} maxLength={2000} placeholder="Record the reason or brief audit comment for this decision."/>
       </label>}
      {row.authorisationComment&&<p style={{margin:"8px 0 0",whiteSpace:"pre-wrap"}}><strong>Recorded comment:</strong> {row.authorisationComment}</p>}
     </div>:<p role="status" style={{margin:"8px 0 0"}}>Decision recorded: <strong>{row.decision}</strong>{row.decidedAt?" · "+new Date(row.decidedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"}):""}{row.authorisationComment?<span style={{display:"block",marginTop:6,whiteSpace:"pre-wrap"}}><strong>Authoriser comment:</strong> {row.authorisationComment}</span>:null}</p>}
     </div>;
    })}
   </div>
   {task.rows.some(row=>row.canDecide)&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginTop:10}}>
    <span>{signatureProfileError?"Saved Signature Profile could not be verified; authorisation is blocked.":confirmedSignature?"Signature confirmed for this decision.":signatureProfile?"Saved Signature Profile specimen available; confirm it before submission.":"An active saved Signature Profile is required before authorisation."}</span>
    <button type="button" className="secondary-button" onClick={()=>setSignaturePadOpen(true)} disabled={loading||Boolean(busyId)||Boolean(signatureProfileError)}>{signatureProfile?"Confirm my saved signature":"Saved Signature Profile required"}</button>
    <button type="button" style={button} onClick={()=>review(task)} disabled={loading||busyId===task.id||Boolean(busyId)||Boolean(signatureProfileError)||!documentUrls[task.id]||!confirmedSignature}>Review decision</button>
   </div>}
   {reviewTaskId===task.id&&task.rows.some(row=>row.canDecide)&&(()=>{
    const selected=(task.rows||[]).map(row=>({row,...(decisions[task.id]?.[row.signerId]||{})})).filter(item=>item.decision);
    if(selected.length!==1)return null;
    const current=selected[0];
    return <section aria-label="Final authorisation review" style={{marginTop:12,padding:14,border:"2px solid #2b5f82",borderRadius:10,background:"var(--surface)"}}>
     <h3 style={{marginTop:0}}>Final review before recording</h3>
     <p><strong>Requester:</strong> {task.requesterIdentity?.name} · {task.requesterIdentity?.title}</p>
     <p><strong>Authoriser:</strong> {authority?.displayName} · {authority?.appointmentTitle||authority?.role||authority?.authorityRole} ({authority?.capacity})</p>
     <p><strong>Payee row:</strong> {current.row.signerName}</p>
     <p><strong>Decision:</strong> {current.decision}</p>
     <p style={{whiteSpace:"pre-wrap"}}><strong>Authoriser comment:</strong> {String(current.reason||"No additional comment recorded.")}</p>
     <div style={{marginTop:10,padding:12,border:"1px solid var(--border)",borderRadius:8,background:"#fff",color:"#1f2937",maxWidth:420}}>
      <strong>Authoriser signature — appended reference page</strong>
      <div style={{height:94,marginTop:8,border:"1px dashed #64748b",display:"flex",alignItems:"center",justifyContent:"center",padding:8,boxSizing:"border-box"}}>
       {confirmedSignature?<img src={confirmedSignature} alt="Confirmed authoriser signature preview" style={{maxWidth:"100%",maxHeight:76,objectFit:"contain"}}/>:<span>Signature preview unavailable</span>}
      </div>
      <small style={{display:"block",marginTop:6}}>This signature will be recorded on the appended authorisation reference page, not over the original payee-signed pages.</small>
     </div>
     <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}>
      <button type="button" className="secondary-button" onClick={()=>setReviewTaskId("")} disabled={Boolean(busyId)}>Back to edit</button>
      <button type="button" style={button} onClick={()=>void submit(task)} disabled={loading||busyId===task.id||Boolean(busyId)||Boolean(signatureProfileError)||!confirmedSignature}>{busyId===task.id?"Recording…":"Confirm and record decision"}</button>
     </div>
    </section>;
   })()}
  </article>)}
  {signaturePadOpen&&<section role="dialog" aria-modal="true" aria-label="Confirm saved authoriser signature" style={{position:"fixed",left:12,right:12,bottom:12,zIndex:1000,maxWidth:620,margin:"0 auto",padding:18,border:"2px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",boxShadow:"0 8px 32px rgba(0,0,0,.28)"}}>
   <h3>Confirm your saved Signature Profile</h3>
   <p>Review the active specimen that will appear on the appended authorisation reference page. It will not be placed over the original payee-signed pages.</p>
   {signatureProfile?.signatureUrl?<div style={{minHeight:110,padding:12,display:"flex",alignItems:"center",justifyContent:"center",border:"1px dashed var(--border)",borderRadius:8,background:"#fff"}}><img src={signatureProfile.signatureUrl} alt="Saved authoriser signature specimen" style={{maxWidth:"100%",maxHeight:100,objectFit:"contain"}}/></div>:<p role="alert">An active saved signature specimen is unavailable.</p>}
   <div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap",marginTop:14}}>
    <button type="button" className="secondary-button" onClick={()=>setSignaturePadOpen(false)}>Cancel</button>
    <button type="button" style={button} disabled={!signatureProfile?.signatureUrl} onClick={()=>{setConfirmedSignature(signatureProfile.signatureUrl);setReviewTaskId("");setSignaturePadOpen(false);}}>Confirm saved signature</button>
   </div>
  </section>}
 </section>;
}
