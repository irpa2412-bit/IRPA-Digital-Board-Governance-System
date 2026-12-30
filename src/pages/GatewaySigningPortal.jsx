import React,{useEffect,useRef,useState}from"react";
import*as pdfjsLib from"pdfjs-dist";
import pdfWorker from"pdfjs-dist/build/pdf.worker.min.mjs?url";
import SignatureFieldConfirmationPad from"../components/SignatureFieldConfirmationPad";
import{renderPdfPageToCanvas,describePdfPageError}from"../utils/pdfPageRendering.mjs";
import{signatureFieldCss,signatureFieldToPercent}from"../utils/signatureFieldCoordinates.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc=pdfWorker;
import{getMySignatureProfile,syncGatewaySigningMirror}from"../firebase/signaturePlatform";
import{fetchGatewaySigningResource,submitGatewaySignature,verifyGatewaySignedPdf}from"../firebase/signatureStorage";

async function pngDataUrl(source){
  const value=String(source||"");
  if(!value.startsWith("data:image/"))throw new Error("An active Signature Profile image is required to sign this Gateway transaction.");
  const img=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("The saved Signature Profile image could not be loaded."));image.src=value});
  const scale=Math.min(1,700/(img.naturalWidth||img.width||700),300/(img.naturalHeight||img.height||300));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round((img.naturalWidth||img.width)*scale));canvas.height=Math.max(1,Math.round((img.naturalHeight||img.height)*scale));
  const context=canvas.getContext("2d");if(!context)throw new Error("Signature image processing is unavailable.");
  context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
  const result=canvas.toDataURL("image/png");
  if(result.length>140000)throw new Error("The signature specimen is too large for a safe signing request. Re-upload a smaller signature image in Signature Profile.");
  return result;
}

export default function GatewaySigningPortal({token}){
  const[opened,setOpened]=useState(null),[profile,setProfile]=useState(null),[declarations,setDeclarations]=useState({name:"",occupation:"",capacity:""});
  const[values,setValues]=useState({}),[applications,setApplications]=useState({}),[signaturePad,setSignaturePad]=useState(null),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[message,setMessage]=useState(""),[pdfUrl,setPdfUrl]=useState(""),[status,setStatus]=useState(null),[evidence,setEvidence]=useState(null),[leftSession,setLeftSession]=useState(false);
  const canvasRef=useRef(null),[pdfDocument,setPdfDocument]=useState(null),[pageNum,setPageNum]=useState(1),[pageSize,setPageSize]=useState({width:760,height:980}),[pageError,setPageError]=useState(null),[pdfLoadError,setPdfLoadError]=useState(null),[renderRetry,setRenderRetry]=useState(0),[pdfLoadRetry,setPdfLoadRetry]=useState(0);
  useEffect(()=>{let cancelled=false;let task=null;(async()=>{if(!pdfUrl){setPdfDocument(null);return}setPdfLoadError(null);try{const response=await fetch(pdfUrl);if(!response.ok)throw new Error("Signing PDF request returned HTTP "+response.status);const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.byteLength)throw new Error("Gateway returned an empty signing PDF.");task=pdfjsLib.getDocument({data:bytes.slice()});const doc=await task.promise;if(!cancelled){setPdfDocument(doc);setPageNum(1)}}catch(error){console.error("Gateway signing PDF load failed",error);if(!cancelled)setPdfLoadError(describePdfPageError(error));}})();return()=>{cancelled=true;task?.destroy?.()}},[pdfUrl,pdfLoadRetry]);
  useEffect(()=>{let cancelled=false;const controller=new AbortController();(async()=>{if(!pdfDocument||!canvasRef.current)return;setPageError(null);try{const metrics=await renderPdfPageToCanvas(pdfDocument,pageNum,canvasRef.current,{maxWidth:760,maxPixels:4000000,signal:controller.signal});if(!cancelled)setPageSize({width:metrics.width,height:metrics.height});}catch(error){if(!cancelled){console.error("Gateway signing PDF page render failed",{page:pageNum,error});setPageError(describePdfPageError(error));}}})();return()=>{cancelled=true;controller.abort()}},[pdfDocument,pageNum,renderRetry]);
  useEffect(()=>{let cancelled=false;let objectUrl="";(async()=>{setLoading(true);setMessage("");try{
    if(!token)throw new Error("The Gateway signing token is missing.");
    // The open response already carries the authoritative envelope status and
    // signer-specific fields. Load the controlled PDF concurrently instead of
    // serially waiting for a second status request before the document appears.
    const [result,savedProfile,pdfBytes]=await Promise.all([
      fetchGatewaySigningResource("/api/sign/open",token),
      getMySignatureProfile().catch(()=>null),
      fetchGatewaySigningResource("/api/sign/pdf",token,{pdf:true})
    ]);
    if(!result.signer?.authenticated)throw new Error("The invited signer identity could not be authenticated. Reopen your invitation or sign in with the invited account.");
    let gatewayStatus={status:result.status,externalReference:result.externalReference||null};
    let initialEvidence=null;
    if(result.status==="Completed"){
      // Full evidence verification remains mandatory for completed documents;
      // it is deliberately excluded from the normal owner/signer opening path.
      const [verifiedStatus,evidence]=await Promise.all([
        fetchGatewaySigningResource("/api/sign/status",token),
        fetchGatewaySigningResource("/api/sign/evidence",token)
      ]);
      gatewayStatus=verifiedStatus;
      initialEvidence=evidence;
      if(gatewayStatus.status!=="Completed"||initialEvidence.auditChainValid!==true||initialEvidence.documentHash!==gatewayStatus.completion?.finalHash||!Array.isArray(initialEvidence.evidence)||initialEvidence.evidence.length===0)throw new Error("Persisted cryptographic evidence does not match the completed PDF and audit chain.");
      const verification=await verifyGatewaySignedPdf({token,bytes:pdfBytes});
      if(verification.documentHash!==gatewayStatus.completion?.finalHash)throw new Error("Completed PDF hash does not match the Gateway completion record.");
    }
    const nextValues={};
    for(const field of result.fields||[]){
      if(field.type==="Name")nextValues[field.fieldId]=savedProfile?.displayName||result.signer?.name||"";
      else if(field.type==="Title")nextValues[field.fieldId]=result.signer?.title||"";
      else if(field.type==="Date")nextValues[field.fieldId]="SERVER_TIMESTAMP_PENDING";
      else nextValues[field.fieldId]="";
    }
    objectUrl=URL.createObjectURL(new Blob([pdfBytes],{type:"application/pdf"}));
    if(!cancelled){
      setOpened(result);setProfile(savedProfile);setDeclarations({name:savedProfile?.displayName||result.signer?.name||"",occupation:result.signer?.title||"",capacity:""});setValues(nextValues);setApplications({});setPageNum(1);setPdfUrl(objectUrl);setStatus(gatewayStatus);setEvidence(initialEvidence);
      if(gatewayStatus.status==="Completed"&&gatewayStatus.externalReference&&gatewayStatus.auditChainValid===true){
        try{await syncGatewaySigningMirror(gatewayStatus.externalReference,gatewayStatus)}catch(syncError){console.warn("Gateway status loaded; Signature Portal mirror reconciliation is pending.",syncError)}
      }
    }
  }catch(error){if(!cancelled)setMessage(error?.message||"Unable to load the Gateway signing transaction.");}finally{if(!cancelled)setLoading(false)}})();return()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl)}},[token]);
  function leaveSigningSession(){
    const parts=String(token||"").split(".");
    try{
      window.sessionStorage.removeItem("irpaGatewaySigningToken");
      if(parts.length===3)window.sessionStorage.removeItem("irpaEmailSigningSession:"+parts[0]+"."+parts[1]);
      for(const key of Object.keys(window.sessionStorage)){
        if(/emailSigningSession|emailSignToken|gatewaySigningToken|signature.*(token|application|field)|signing.*token/i.test(key))window.sessionStorage.removeItem(key);
      }
    }catch{}
    try{const url=new URL(window.location.href);url.searchParams.delete("gatewayToken");url.searchParams.delete("signEnvelope");url.searchParams.delete("emailSignToken");url.searchParams.delete("signingToken");url.searchParams.set("signingComplete","1");window.history.replaceState({}, "", url.pathname+url.search);}catch{}
    setValues({});setApplications({});setDeclarations({name:"",occupation:"",capacity:""});setSignaturePad(null);setConsent(false);setProfile(null);setEvidence(null);setStatus(null);setOpened(null);
    setPdfUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return ""});
    setPdfDocument(current=>{if(current){const pending=current.destroy?.();pending?.catch?.(()=>{});}return null;});
    setPageNum(1);setPageError(null);setPdfLoadError(null);setLeftSession(true);
  }
  async function refreshStatus(){
    const next=await fetchGatewaySigningResource("/api/sign/status",token);
    if(next.status==="Completed"){
      const completedBytes=await fetchGatewaySigningResource("/api/sign/pdf",token,{pdf:true});
      const verification=await verifyGatewaySignedPdf({token,bytes:completedBytes});
      if(verification.documentHash!==next.completion?.finalHash)throw new Error("Completed PDF hash does not match the Gateway completion record.");
      const found=await fetchGatewaySigningResource("/api/sign/evidence",token);
      if(found.auditChainValid!==true||found.documentHash!==next.completion?.finalHash||!Array.isArray(found.evidence)||found.evidence.length===0)throw new Error("Persisted cryptographic evidence does not match the completed PDF and audit chain.");
      setEvidence(found);
      setMessage("Signing completed. The Gateway returned persisted cryptographic evidence and verified the audit chain.");
    }
    setStatus(next);
    if(next.externalReference&&next.auditChainValid===true){
      try{await syncGatewaySigningMirror(next.externalReference,next)}catch(error){console.warn("Gateway signing status is valid but Signature Portal mirror sync needs reconciliation.",error);}
    }
    return next;
  }
  async function signNow(){
    if(busy)return;setBusy(true);setMessage("");
    try{
      if(!opened?.canSign)throw new Error("This envelope is not currently assigned to you for signing.");
      if(!declarations.name.trim())throw new Error("Enter your name before signing.");
      const signingFields=(opened.fields||[]).filter(field=>field.type==="Signature"||field.type==="Initials");
      const submittedValues={...values};
      for(const field of opened.fields||[]){
        const value=submittedValues[field.fieldId];
        if(field.type==="Signature"||field.type==="Initials"){
          if(!applications[field.fieldId])throw new Error("Complete and confirm every assigned "+String(field.type).toLowerCase()+" field before submission.");
          continue;
        }
        if(value==null||String(value).trim()==="")throw new Error("Complete the assigned "+String(field.type||"").toLowerCase()+" field before submission.");
        if(field.type==="Checkbox"&&field.required&&value!=="true")throw new Error("Complete the required checkbox field before submission.");
      }
      const confirmed=signingFields.map(field=>applications[field.fieldId]).filter(Boolean);
      if(signingFields.some(field=>field.required)&&!confirmed.length)throw new Error("No signature field has been explicitly confirmed.");
      const signatureValue=confirmed.find(application=>signingFields.find(field=>field.fieldId===application.fieldId)?.type==="Signature")?.value||confirmed[0]?.value;
      if(!signatureValue)throw new Error("Tap your assigned signature field and confirm a signature before submitting.");
      const result=await submitGatewaySignature({token,signature:{type:"drawn",value:signatureValue},fieldValues:submittedValues,fieldApplications:confirmed,signatureConfirmed:true,declarations,consent});
      const next=await refreshStatus();
      const pdfBytes=await fetchGatewaySigningResource("/api/sign/pdf",token,{pdf:true});
      const url=URL.createObjectURL(new Blob([pdfBytes],{type:"application/pdf"}));
      setPdfUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return url});
      if(next.status!=="Completed")setMessage(result.status==="InProgress"?"Your signing action was accepted. The next authorized signer may now proceed.":"Your signing action was accepted and the Gateway status was refreshed.");
    }catch(error){setMessage(error?.message||"The Gateway did not complete the signing action.");}
    finally{setBusy(false)}
  }
  function closeSigningTab(){try{window.close();}catch{}if(!window.closed)window.location.replace("/");}
  if(leftSession)return <main className="content-area" style={{minHeight:"100vh",background:"#fff",color:"#111827",padding:"20px 12px",boxSizing:"border-box"}}><section style={{maxWidth:620,margin:"8vh auto",background:"#fff",border:"1px solid #d1d5db",borderRadius:12,padding:24,textAlign:"center"}}><h1>IRPA — Signing session closed</h1><p role="status">This signing session has ended. The signing form, temporary signature marks and Gateway invitation token have been cleared from this page.</p><p>The Gateway signing record and audit evidence remain unchanged.</p><button type="button" onClick={closeSigningTab} className="secondary-button" style={{marginTop:12}}>Close this tab</button><p style={{marginTop:12}}><a href="/" onClick={event=>{event.preventDefault();window.location.replace("/");}}>Return to IRPA workspace</a></p></section></main>;
  if(loading)return <main className="content-area" style={{padding:24,minHeight:"100vh",background:"#fff",color:"#111827"}}><h1>IRPA Gateway Signing</h1><p>Verifying the signer’s authenticated identity, envelope-specific permission and controlled PDF…</p></main>;
  if(!opened)return <main className="content-area" style={{padding:24,maxWidth:900,margin:"0 auto",minHeight:"100vh",background:"#fff",color:"#111827"}}><h1>Gateway Signing Unavailable</h1><p role="alert">{message||"The signing invitation could not be opened."}</p><p>Return to the IRPA Digital Governance workspace and confirm you are signed in with the invited account.</p></main>;
  const fields=opened.fields||[];
  return <main className="content-area" style={{minHeight:"100vh",padding:"20px 12px",maxWidth:1240,margin:"0 auto",width:"100%",boxSizing:"border-box",background:"#fff",color:"#111827"}}>
    <section className="welcome-panel" style={{background:"#fff",color:"#111827",border:"1px solid #d1d5db"}}><div><span className="eyebrow">IRPA CRYPTOGRAPHIC SIGNING</span><h1>{opened.title||"Signing Invitation"}</h1><p>Authenticated Drive Gateway · Envelope {opened.envelopeId}</p></div><div className="identity-card" style={{background:"#fff",color:"#111827",border:"1px solid #d1d5db"}}><span>Gateway status</span><strong>{status?.status||opened.status}</strong><small>{opened.signer?.name||profile?.displayName||"Authenticated signer"}</small></div></section>
    <div style={{display:"flex",justifyContent:"flex-end",marginTop:12}}><button type="button" className="secondary-button" aria-label="Leave the Gateway signing session and clear the browser token" onClick={leaveSigningSession}>Leave signing session</button></div>
    {message&&<div className="auth-message" role="status" style={{margin:"14px 0"}}>{message}</div>}
    <div role="note" aria-label="Submission completion rule" style={{margin:"12px 0",padding:12,border:"1px solid #d1d5db",borderRadius:8,background:"#fff",color:"#111827"}}><strong>No submission without completion</strong><p style={{margin:"6px 0 0"}}>Complete every field assigned to you and confirm each signature or initials field. The Gateway rejects incomplete submissions; date fields are stamped by the Gateway at submission.</p></div>
    <section className="panel" style={{marginTop:16,background:"#fff",color:"#111827",border:"1px solid #d1d5db"}}>
      <h2>Controlled PDF</h2>
      <p className="muted">The Gateway validates the source PDF hash before signing and binds the completed PDF hash to persisted cryptographic evidence.</p>
      {pdfUrl&&<><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:10}}><div>Page {pageNum} / {pdfDocument?.numPages||0}</div><div style={{display:"flex",gap:6}}><button type="button" className="secondary-button" disabled={!pdfDocument||pageNum<=1} onClick={()=>setPageNum(n=>n-1)}>Previous page</button><button type="button" className="secondary-button" disabled={!pdfDocument||pageNum>=(pdfDocument?.numPages||1)} onClick={()=>setPageNum(n=>n+1)}>Next page</button></div></div><div style={{position:"relative",width:pageSize.width,maxWidth:"100%",margin:"0 auto",overflow:"hidden",background:"#fff",boxShadow:"0 2px 16px rgba(0,0,0,.3)"}}><canvas ref={canvasRef} style={{display:"block",width:"100%",height:"auto"}}/>{(pdfLoadError||pageError)&&<div role="alert" style={{position:"absolute",inset:0,zIndex:30,display:"flex",flexDirection:"column",justifyContent:"center",alignItems:"center",gap:10,padding:16,background:"rgba(255,255,255,.97)",color:"#7f1d1d",border:"2px solid #dc2626",overflowWrap:"anywhere"}}><strong>Page {pageNum} could not be displayed: {(pdfLoadError||pageError).name}: {(pdfLoadError||pageError).message}</strong><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={()=>{if(pdfLoadError){setPdfLoadError(null);setPdfLoadRetry(value=>value+1);}else setRenderRetry(value=>value+1)}}>Retry</button><a href={pdfUrl} target="_blank" rel="noreferrer">Open original file</a></div></div>}{(status?.status==="Completed"?[]:(opened.appliedFields||[])).filter(field=>Number(field.page||1)===pageNum&&["Signature","Initials"].includes(field.type)).map(field=><div key={"applied-"+field.fieldId} aria-label={"Previously applied "+field.type} style={{position:"absolute",zIndex:6,...signatureFieldCss(field),boxSizing:"border-box",border:"1px solid #15803d",background:"rgba(220,252,231,.35)",pointerEvents:"none",display:"flex",alignItems:"center",justifyContent:"center",overflow:"hidden"}}><img data-testid={"placed-"+field.fieldId} src={field.value} alt={"Previously confirmed "+field.type} style={{display:"block",width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",objectFit:"contain"}}/></div>)}{fields.filter(field=>Number(field.page||1)===pageNum).map(field=>{
        const applied=applications[field.fieldId]?.value;
        const isSignature=field.type==="Signature"||field.type==="Initials";
        const boxStyle={position:"absolute",zIndex:5,...signatureFieldCss(field),boxSizing:"border-box",border:"2px solid #16a34a",borderRadius:4,background:applied?"rgba(22,163,74,.12)":"rgba(255,255,255,.94)",color:"#14532d",fontWeight:700,fontSize:12,display:"flex",alignItems:"center",justifyContent:"center",overflow:"hidden",textAlign:"left",padding:4};
        if(isSignature)return <button key={field.fieldId} type="button" onClick={()=>setSignaturePad(field)} aria-label={"Open "+field.type+" confirmation pad"} style={{...boxStyle,cursor:"pointer"}}>{applied?<img data-testid={"placed-"+field.fieldId} src={applied} alt={"Confirmed "+field.type} style={{display:"block",width:"100%",height:"100%",maxWidth:"100%",maxHeight:"100%",objectFit:"contain"}}/>:<span>{field.type} · {field.required?"Required":"Optional"}<small style={{display:"block"}}>Tap to sign</small></span>}</button>;
        const shownValue=field.type==="Date"?"Gateway date & time on submission":(values[field.fieldId]||field.placeholder||"Enter "+String(field.type||"field").toLowerCase());
        return <div key={field.fieldId} data-testid={"preview-"+field.fieldId} aria-label={"Preview "+field.type+" field"} style={{...boxStyle,pointerEvents:"none"}}>{shownValue}</div>;
      })}</div><p><a href={pdfUrl} target="_blank" rel="noreferrer">Open PDF in a separate tab</a></p></>}
    </section>
    <section className="panel" style={{marginTop:16,background:"#fff",color:"#111827",border:"1px solid #d1d5db"}}>
      <h2>Your assigned fields</h2>
      <p role="note" style={{margin:"8px 0 12px",fontWeight:700}}>No submission without completion. Complete and confirm every field assigned to you before submitting.</p>
      {fields.length===0?<p className="muted">No additional fields are assigned. Your authenticated signer identity and transaction-specific declaration will be recorded in the signing evidence.</p>:fields.map(field=><label key={field.fieldId} style={{display:"block",marginTop:12}}>
        <strong>{field.type}{field.required?" *":""}</strong>
        {field.type==="Signature"||field.type==="Initials"?<button type="button" className="secondary-button" style={{display:"block",marginTop:6}} onClick={()=>setSignaturePad(field)}>{applications[field.fieldId]?"Confirmed — tap to change": "Tap to open "+field.type+" pad"} · Page {field.page||1}</button>:
         field.type==="Checkbox"?<span style={{display:"flex",gap:8,alignItems:"center",marginTop:6}}><input type="checkbox" checked={values[field.fieldId]==="true"} onChange={e=>setValues(previous=>({...previous,[field.fieldId]:e.target.checked?"true":"false"}))}/><span>{field.placeholder||"Confirm this item"}</span></span>:
         field.type==="Date"?<span role="status" style={{display:"block",marginTop:6,padding:10,border:"1px solid #d1d5db",borderRadius:6}}>The Gateway will insert the authenticated signing date and time (EAT) when you submit.</span>:
         <input style={{display:"block",width:"100%",marginTop:6}} value={values[field.fieldId]||""} type={field.type==="Number"?"number":"text"} placeholder={field.placeholder||("Enter "+String(field.type||"value").toLowerCase())} onChange={e=>setValues(previous=>({...previous,[field.fieldId]:e.target.value}))}/>
        }
      </label>)}
      <label style={{display:"block",marginTop:18}}><strong>Your name *</strong><input style={{display:"block",width:"100%",marginTop:6}} value={declarations.name} onChange={e=>setDeclarations(previous=>({...previous,name:e.target.value}))} placeholder="Enter your full name"/></label><label style={{display:"block",marginTop:12}}><strong>Title (optional)</strong><input style={{display:"block",width:"100%",marginTop:6}} value={declarations.occupation} onChange={e=>setDeclarations(previous=>({...previous,occupation:e.target.value}))} placeholder="Enter your title (optional)"/><small className="muted">This is your declaration for this transaction. It is recorded for traceability and is not checked against an IRPA Member or Employee Register.</small></label><label style={{display:"block",marginTop:12}}><strong>Additional details (optional)</strong><input style={{display:"block",width:"100%",marginTop:6}} value={declarations.capacity} onChange={e=>setDeclarations(previous=>({...previous,capacity:e.target.value}))} placeholder="e.g. Board Secretary, Technical Adviser"/></label>
      <div style={{display:"flex",gap:10,alignItems:"flex-start",marginTop:18}}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} id="gateway-signing-consent"/><label htmlFor="gateway-signing-consent">I consent to sign this controlled document electronically. Each signature field must be confirmed separately before it is applied.</label></div>
      <button type="button" disabled={busy||!consent||!declarations.name.trim()||!opened.canSign||status?.status==="Completed"} onClick={signNow} style={{marginTop:16}}>{busy?"Submitting authenticated signature…":status?.status==="Completed"?"Signing Completed":"Sign and Submit"}</button>
      {!opened.canSign&&status?.status!=="Completed"&&<p className="muted">This signing task is pending another authorized signer.</p>}
    </section>
    {status?.status==="Completed"&&<section className="panel" style={{marginTop:16,background:"#fff",color:"#111827",border:"1px solid #d1d5db"}}><h2>Cryptographic evidence</h2><p>Completed PDF SHA-256: <code>{status.completion?.finalHash||"Unavailable"}</code></p><p>Audit chain: {status.auditChainValid===true?"Verified":"Not verified"}</p>{evidence?.evidence?.map(item=><article className="stat-card" key={item.evidenceId} style={{marginTop:8}}><strong>{item.evidenceId}</strong><p>Envelope: {item.envelopeId}</p><p>Signer UID: {item.signerUid}</p><p>Algorithm: {item.algorithm}</p><p>Document hash: <code>{item.documentHash}</code></p><p>Evidence status: {item.status}</p></article>)}</section>}
    {/* Gateway fields are canonical visible-page fractions; preserve the marker so the server can reject unsupported coordinate versions. */}
    {signaturePad&&<SignatureFieldConfirmationPad field={signatureFieldToPercent(signaturePad)} savedSignatureUrl={profile?.signatureUrl||""} savedInitialsUrl={profile?.initialsUrl||""} onCancel={()=>setSignaturePad(null)} onConfirm={async value=>{const field=signaturePad;const application={fieldId:field.fieldId,confirmed:true,page:Number(field.page||1),x:Number(field.x??0),y:Number(field.y??0),width:Number(field.width??24),height:Number(field.height??9),coordinateSpace:field.coordinateSpace,value};setApplications(previous=>({...previous,[field.fieldId]:application}));setValues(previous=>({...previous,[field.fieldId]:value}));setSignaturePad(null);setMessage(field.type+" confirmed for page "+application.page+". It will be applied only when you submit this signing action.");}}/>}
  </main>;
}
