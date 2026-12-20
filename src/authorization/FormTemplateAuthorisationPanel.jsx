import React,{useEffect,useMemo,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";

const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[char]));
const fieldDescription=field=>field.required?"Required": "Optional";
function printableTemplate(form){
 const fields=(form.fields||[]).map(field=>`<tr><th>${escapeHtml(field.label)}</th><td>${field.options?.length?"Select: "+escapeHtml(field.options.join(" / ")):""}</td></tr>`).join("");
 const preset=Object.entries(form.preset||{}).map(([key,value])=>`<p><strong>${escapeHtml(key)}:</strong> ${escapeHtml(value)}</p>`).join("");
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(form.label)} — IRPA authorised form</title><style>body{font:14px Arial,sans-serif;color:#17212b;margin:32px;line-height:1.45}header{border-bottom:3px solid #24533f;padding-bottom:14px;margin-bottom:20px}h1{font-size:22px;margin:8px 0}.marker{display:inline-block;border:1px solid #24533f;padding:6px 10px;font-weight:700;letter-spacing:.06em}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #cbd5e1;padding:10px;text-align:left;vertical-align:top}th{width:36%;background:#f1f5f9}a{overflow-wrap:anywhere}footer{margin-top:28px;border-top:1px solid #94a3b8;padding-top:14px;font-size:12px}.print{margin-top:18px}@media print{body{margin:16mm}.print{display:none}}</style></head><body><header><img src="${escapeHtml(form.letterheadUrl)}" alt="IRPA institutional letterhead" style="display:block;width:100%;max-height:110px;object-fit:contain;object-position:left center"><div class="marker">IRPA AUTHORISED FORM · ${escapeHtml(form.authorizationLabel)}</div><h1>${escapeHtml(form.label)}</h1><p>${escapeHtml(form.sourcePortal)} · Approved template version ${escapeHtml(form.version)}</p></header><h2>Blank form layout</h2>${preset}<table><tbody>${fields}</tbody></table><footer><strong>Authorised execution workflow:</strong><br><a href="${escapeHtml(form.workflowUrl)}">${escapeHtml(form.workflowUrl)}</a><p>This download is the approved blank template. The form remains in its original IRPA portal. The link above opens its execution workflow.</p></footer><button class="print" onclick="window.print()">Print / Save as PDF</button></body></html>`;
}
export default function FormTemplateAuthorisationPanel(){
 const[forms,setForms]=useState([]),[selectedId,setSelectedId]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[previewOpen,setPreviewOpen]=useState(false),[previewedFingerprint,setPreviewedFingerprint]=useState(""),[authoriser,setAuthoriser]=useState(null),[denied,setDenied]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const selected=useMemo(()=>forms.find(item=>item.id===selectedId)||forms[0]||null,[forms,selectedId]);
 async function api(method="GET",body=null){
  if(!auth.currentUser)throw new Error("Authentication is required.");
  const token=await auth.currentUser.getIdToken();let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
  const response=await fetch(getGoogleDriveGatewayUrl()+"/api/admin-profile/form-template-authorisations",{method,headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(result.error||"Form-template authorisation request failed."),{status:response.status,code:result.code});
  return result;
 }
 async function load(){
  setLoading(true);setError("");
  try{const result=await api();setForms(result.forms||[]);setAuthoriser(result.authoriser||null);setDenied(false);setSelectedId(current=>(result.forms||[]).some(item=>item.id===current)?current:(result.forms?.[0]?.id||""));}
  catch(reason){if(reason?.status===403){setDenied(true);setForms([]);}else setError(reason?.message||"Unable to load the executable form catalogue.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{load();},[]);
 function openReview(){if(!selected)return;setPreviewedFingerprint("");setPreviewOpen(true);}
 async function authorise(fingerprint=previewedFingerprint){
  if(!selected||fingerprint!==selected.templateFingerprint)return;
  setBusy(true);setError("");setMessage("");
  try{await api("POST",{action:"AUTHORISE",formId:selected.id,templateFingerprint:selected.templateFingerprint,reviewConfirmed:true});setPreviewOpen(false);setMessage("The reviewed blank form version is authorised for use. Its system label and workflow link are now available in the approved download.");await load();}
  catch(reason){setError(reason?.message||"The form could not be authorised.");}
  finally{setBusy(false);}
 }
 async function markRedundant(){
  if(!selected||selected.status!=="AUTHORISED")return;
  setBusy(true);setError("");setMessage("");
  try{await api("POST",{action:"REDUNDANT",formId:selected.id});setMessage("The form version is marked redundant. It remains in its original portal but is no longer an authorised template.");await load();}
  catch(reason){setError(reason?.message||"The form could not be marked redundant.");}
  finally{setBusy(false);}
 }
 function download(){
  if(!selected||selected.status!=="AUTHORISED"||!selected.authorisation?.authorizationLabel)return;
  const html=printableTemplate({...selected,authorizationLabel:selected.authorisation.authorizationLabel,version:selected.authorisation.version,workflowUrl:selected.authorisation.authorisedWorkflowUrl||selected.workflowUrl,letterheadUrl:window.location.origin+"/assets/letterhead.svg"});
  const blob=new Blob([html],{type:"text/html;charset=utf-8"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download=(selected.id+"-authorised-form.html").replace(/[^a-zA-Z0-9_.-]/g,"-");document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
 }
 if(denied)return null;
 return <section className="panel form-template-authorisation" aria-labelledby="form-template-authorisation-title">
  <div className="panel-header"><div><span className="eyebrow">ED OFFICE · FORM TEMPLATE CONTROL</span><h2 id="form-template-authorisation-title">Form execution authorisation</h2><p className="panel-description">Review each blank form once for its current version. Authorisation enables the approved template marker and its workflow link; the form remains in its originating portal.</p></div></div>
  {loading?<p role="status">Loading registered executable forms…</p>:<>
   <div className="form-grid">
    <div className="form-field form-field-wide"><label htmlFor="form-template-roller">Form roller</label><select id="form-template-roller" value={selected?.id||""} onChange={event=>{setSelectedId(event.target.value);setPreviewOpen(false);setPreviewedFingerprint("");setError("");setMessage("");}}>{["DOCUMENTS","STAFF","ORGANISATIONAL"].map(group=>{const names={DOCUMENTS:"Documents and Finance",STAFF:"Staff and employment",ORGANISATIONAL:"Other organisational forms"};return <optgroup key={group} label={names[group]}>{forms.filter(item=>item.group===group).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</optgroup>;})}</select></div>
   </div>
   {selected&&<article className="card" style={{padding:14,marginTop:12}}>
    <strong>{selected.label}</strong><p>{selected.sourcePortal} · {selected.fields.length} template fields</p>
    <p><strong>Execution workflow:</strong> <a href={selected.workflowUrl} target="_blank" rel="noreferrer">{selected.workflowUrl}</a></p>
    {selected.status==="AUTHORISED"?<><p role="status"><strong>AUTHORISED FOR USE</strong> · {selected.authorisation?.authorizationLabel} · Version {selected.authorisation?.version}</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={download} disabled={busy}>Download approved blank form</button><button type="button" className="secondary-button" onClick={markRedundant} disabled={busy}>Mark redundant</button></div></>:
     selected.status==="REDUNDANT"?<p role="status"><strong>REDUNDANT</strong> · This exact version has already been authorised and retired. A changed template version is required before re-authorisation.</p>:
     selected.status==="SUPERSEDED"?<p role="status"><strong>SUPERSEDED</strong> · This template version was previously authorised and later superseded. Reverting to this exact version does not reactivate it.</p>:
     <><p role="status">{selected.status==="REVIEW_REQUIRED"?"Template changed since its previous authorisation. A new review is required.":"Not yet authorised for execution."}</p><button type="button" onClick={openReview} disabled={busy}>Review blank form</button></>}
   </article>}
  </>}
  {authoriser&&<p className="panel-description">Current authorising authority: {authoriser.authorityRole}{authoriser.delegated?" · current ED delegation":""}.</p>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {previewOpen&&selected&&<div role="dialog" aria-modal="true" aria-label="Review blank form template" style={{position:"fixed",inset:0,zIndex:10020,overflowY:"auto",background:"rgba(15,23,42,.72)",padding:"24px 12px"}}>
   <section className="panel" style={{maxWidth:980,margin:"0 auto",background:"#fff",color:"#17212b"}}>
    <header style={{borderBottom:"3px solid #24533f",paddingBottom:12}}><img src="/assets/letterhead.svg" alt="IRPA institutional letterhead" style={{display:"block",width:"100%",maxHeight:130,objectFit:"contain",objectPosition:"left center"}}/><span className="eyebrow">BLANK FORM TEMPLATE REVIEW</span><h2>{selected.label}</h2><p>{selected.sourcePortal} · {selected.fields.length} fields · Version fingerprint {selected.templateFingerprint.slice(0,16).toUpperCase()}</p></header>
    <p><strong>Workflow link:</strong> <a href={selected.workflowUrl} target="_blank" rel="noreferrer">{selected.workflowUrl}</a></p>
    <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,2fr)",gap:0,borderTop:"1px solid #cbd5e1"}}>{selected.fields.map(field=><React.Fragment key={field.name}><strong style={{padding:9,background:"#f1f5f9",borderBottom:"1px solid #e2e8f0"}}>{field.label}{field.required?" *":""}</strong><div style={{padding:9,borderBottom:"1px solid #e2e8f0"}}>{field.options?.length?"Options: "+field.options.join(", "):field.type==="textarea"?"Blank multi-line field":field.type==="select"?"Blank selection":field.type==="date"?"Date field":field.type==="number"?"Numeric field":"Blank text field"} <span style={{color:"#64748b"}}>({fieldDescription(field)})</span></div></React.Fragment>)}</div>
    <p style={{marginTop:16}}>The approved download will carry a unique IRPA-AF system label and the workflow link above. Only this template version is authorised; an updated version must pass review again.</p>
    <div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button type="button" className="secondary-button" onClick={()=>setPreviewOpen(false)} disabled={busy}>Close review</button><button type="button" onClick={()=>{setPreviewedFingerprint(selected.templateFingerprint);authorise(selected.templateFingerprint);}} disabled={busy||previewedFingerprint===selected.templateFingerprint}>{busy?"Authorising…":"Authorise reviewed form"}</button></div>
   </section>
  </div>}
 </section>;
}
