import React,{useEffect,useMemo,useState}from"react";
import{auth}from"../firebase/config";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";

const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[char]));
const fieldDescription=field=>field.required?"Required":"Optional";
const GROUP_LABELS={DOCUMENTS:"Documents and Finance",STAFF:"Staff and employment",ORGANISATIONAL:"Other organisational forms"};
function printableTemplate(form){
 const fields=(form.fields||[]).map(field=>`<tr><th>${escapeHtml(field.label)}</th><td>${field.options?.length?"Select: "+escapeHtml(field.options.join(" / ")):""}</td></tr>`).join("");
 const preset=Object.entries(form.preset||{}).map(([key,value])=>`<p><strong>${escapeHtml(key)}:</strong> ${escapeHtml(value)}</p>`).join("");
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(form.label)} — IRPA authorised form</title><style>body{font:14px Arial,sans-serif;color:#17212b;margin:32px;line-height:1.45}header{border-bottom:3px solid #24533f;padding-bottom:14px;margin-bottom:20px}h1{font-size:22px;margin:8px 0}.marker{display:inline-block;border:1px solid #24533f;padding:6px 10px;font-weight:700;letter-spacing:.06em}table{width:100%;border-collapse:collapse;margin-top:18px}th,td{border:1px solid #cbd5e1;padding:10px;text-align:left;vertical-align:top}th{width:36%;background:#f1f5f9}a{overflow-wrap:anywhere}footer{margin-top:28px;border-top:1px solid #94a3b8;padding-top:14px;font-size:12px}.print{margin-top:18px}@media print{body{margin:16mm}.print{display:none}}</style></head><body><header><img src="${escapeHtml(form.letterheadUrl)}" alt="IRPA institutional letterhead" style="display:block;width:100%;max-height:110px;object-fit:contain;object-position:left center"><div class="marker">IRPA AUTHORISED FORM · ${escapeHtml(form.authorizationLabel)}</div><h1>${escapeHtml(form.label)}</h1><p>${escapeHtml(form.sourcePortal)} · Approved template version ${escapeHtml(form.version)}</p></header><h2>Blank form layout</h2>${preset}<table><tbody>${fields}</tbody></table><footer><strong>Authorised execution workflow:</strong><br><a href="${escapeHtml(form.workflowUrl)}">${escapeHtml(form.workflowUrl)}</a><p>This download is the approved blank template. The form remains in its original IRPA portal. The link above opens its execution workflow.</p></footer><button class="print" onclick="window.print()">Print / Save as PDF</button></body></html>`;
}
export default function FormTemplateAuthorisationPanel(){
 const[forms,setForms]=useState([]),[folders,setFolders]=useState([]),[selectedScope,setSelectedScope]=useState("FOLDER:DOCUMENTS"),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[previewOpen,setPreviewOpen]=useState(false),[previewedFingerprint,setPreviewedFingerprint]=useState(""),[authoriser,setAuthoriser]=useState(null),[denied,setDenied]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const isFolder=selectedScope.startsWith("FOLDER:");
 const selectedGroup=isFolder?selectedScope.slice(7):"";
 const selectedFolder=useMemo(()=>folders.find(item=>item.group===selectedGroup)||null,[folders,selectedGroup]);
 const selected=useMemo(()=>!isFolder?forms.find(item=>item.id===selectedScope.slice(5))||null:null,[forms,selectedScope,isFolder]);
 const target=isFolder?selectedFolder:selected;
 const groups=useMemo(()=>["DOCUMENTS","STAFF","ORGANISATIONAL"].filter(group=>folders.some(folder=>folder.group===group)),[folders]);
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
  try{
   const result=await api();setForms(result.forms||[]);setFolders(result.folders||[]);setAuthoriser(result.authoriser||null);setDenied(false);
   setSelectedScope(current=>{
    if(current.startsWith("FOLDER:")&&(result.folders||[]).some(item=>item.group===current.slice(7)))return current;
    if(current.startsWith("FORM:")&&(result.forms||[]).some(item=>item.id===current.slice(5)))return current;
    return result.folders?.length?"FOLDER:"+result.folders[0].group:result.forms?.length?"FORM:"+result.forms[0].id:"";
   });
  }catch(reason){if(reason?.status===403){setDenied(true);setForms([]);setFolders([]);}else setError(reason?.message||"Unable to load the executable form catalogue.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{load();},[]);
 function selectScope(value){setSelectedScope(value);setPreviewOpen(false);setPreviewedFingerprint("");setError("");setMessage("");}
 function openReview(){if(!target)return;setPreviewedFingerprint("");setPreviewOpen(true);}
 async function authorise(fingerprint=previewedFingerprint){
  if(!target||fingerprint!==target.templateFingerprint)return;
  setBusy(true);setError("");setMessage("");
  try{
   await api("POST",{action:"AUTHORISE",scopeType:isFolder?"FOLDER":"FORM",...(isFolder?{folderGroup:selectedFolder.group}:{formId:selected.id}),templateFingerprint:target.templateFingerprint,reviewConfirmed:true});
   setPreviewOpen(false);setMessage(isFolder?"The category folder and every form and field within it are authorised for use by this single approval.":"The selected form and all its fields are authorised for use by this single approval.");await load();
  }catch(reason){setError(reason?.message||"The selected scope could not be authorised.");}
  finally{setBusy(false);}
 }
 async function markRedundant(){
  if(!target||target.status!=="AUTHORISED")return;
  setBusy(true);setError("");setMessage("");
  try{
   await api("POST",{action:"REDUNDANT",scopeType:isFolder?"FOLDER":"FORM",...(isFolder?{folderGroup:selectedFolder.group}:{formId:selected.id})});
   setMessage(isFolder?"The category authorisation is marked redundant; its record and audit trail are retained.":"The individual form authorisation is marked redundant; its record and audit trail are retained.");await load();
  }catch(reason){setError(reason?.message||"The selected scope could not be marked redundant.");}
  finally{setBusy(false);}
 }
 function download(){
  if(!selected||selected.status!=="AUTHORISED"||!selected.authorisation?.authorizationLabel)return;
  const html=printableTemplate({...selected,authorizationLabel:selected.authorisation.authorizationLabel,version:selected.authorisation.version,workflowUrl:selected.authorisation.authorisedWorkflowUrl||selected.workflowUrl,letterheadUrl:window.location.origin+"/assets/letterhead.svg"});
  const blob=new Blob([html],{type:"text/html;charset=utf-8"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;anchor.download=(selected.id+"-authorised-form.html").replace(/[^a-zA-Z0-9_.-]/g,"-");document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
 }
 const statusLabel=item=>item?.status==="AUTHORISED"?(item.authorisationScope==="FOLDER"?"AUTHORISED · FOLDER":"AUTHORISED"):item?.status==="REVIEW_REQUIRED"?"REVIEW REQUIRED":item?.status||"UNAUTHORISED";
 if(denied)return null;
 return <section className="panel form-template-authorisation" aria-labelledby="form-template-authorisation-title">
  <div className="panel-header"><div><span className="eyebrow">ED OFFICE · FORM TEMPLATE CONTROL</span><h2 id="form-template-authorisation-title">Form execution authorisation</h2><p className="panel-description">Select a category folder to authorise all its forms at once, or select an individual form to authorise only that form and its contents. A valid folder authorisation covers its child forms; a second form-level approval is not required.</p></div></div>
  {loading?<p role="status">Loading registered executable forms…</p>:<>
   <details className="form-authorisation-roller" open>
    <summary>Category and forms roller <span>{groups.length} categories · {forms.length} forms</span></summary>
    <div className="form-authorisation-roller-list" role="group" aria-label="Form category and individual form selector" style={{maxHeight:"min(58vh,440px)",overflowY:"auto",overscrollBehavior:"contain"}}>
     {groups.map(group=>{
      const folder=folders.find(item=>item.group===group),children=forms.filter(item=>item.group===group);
      return <div className="form-authorisation-category" key={group}>
       <button type="button" className={"form-authorisation-category-main"+(selectedScope==="FOLDER:"+group?" is-selected":"")} aria-pressed={selectedScope==="FOLDER:"+group} onClick={()=>selectScope("FOLDER:"+group)}>
        <span><strong>{GROUP_LABELS[group]||folder?.label||group}</strong><small>Category folder · {children.length} forms</small></span><span className="form-authorisation-status">{statusLabel(folder)}</span>
       </button>
       <div className="form-authorisation-branches">
        {children.map(item=><button type="button" key={item.id} className={"form-authorisation-form-branch"+(selectedScope==="FORM:"+item.id?" is-selected":"")} aria-pressed={selectedScope==="FORM:"+item.id} onClick={()=>selectScope("FORM:"+item.id)}>
         <span aria-hidden="true" className="form-authorisation-branch-mark">└</span><span className="form-authorisation-branch-label">{item.label}</span><small>{statusLabel(item)}</small>
        </button>)}
       </div>
      </div>;
     })}
    </div>
   </details>
   {target&&<article className="card" style={{padding:14,marginTop:12}}>
    {isFolder?<><span className="eyebrow">CATEGORY FOLDER AUTHORISATION</span><h3>{selectedFolder.label}</h3><p>One approval covers all {selectedFolder.formCount} registered forms in this category and all fields and contents within each form. It does not authorise forms in other categories.</p>
     {selectedFolder.status==="AUTHORISED"?<><p role="status"><strong>AUTHORISED FOR USE</strong> · {selectedFolder.authorisation?.authorizationLabel} · Version {selectedFolder.authorisation?.version}</p><button type="button" className="secondary-button" onClick={markRedundant} disabled={busy}>Mark category authorisation redundant</button></>:
      selectedFolder.status==="REDUNDANT"||selectedFolder.status==="SUPERSEDED"?<p role="status"><strong>{selectedFolder.status}</strong> · A new folder version must be reviewed before use.</p>:
      <><p role="status">{selectedFolder.status==="REVIEW_REQUIRED"?"Category contents changed since the prior approval. Review the complete folder again.":"This category folder is not yet authorised."}</p><button type="button" onClick={openReview} disabled={busy}>Review and authorise entire category</button></>}
    </>:<><span className="eyebrow">INDIVIDUAL FORM AUTHORISATION</span><h3>{selected.label}</h3><p>{selected.sourcePortal} · {selected.fields.length} template fields · Category: {GROUP_LABELS[selected.group]||selected.group}</p><p><strong>Execution workflow:</strong> <a href={selected.workflowUrl} target="_blank" rel="noreferrer">{selected.workflowUrl}</a></p>
     {selected.status==="AUTHORISED"?<><p role="status"><strong>AUTHORISED FOR USE</strong> · {selected.authorisation?.authorizationLabel} · Version {selected.authorisation?.version} · {selected.authorisationScope==="FOLDER"?"Covered by category folder authorisation":"Individual form approval"}</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={download} disabled={busy}>Download approved blank form</button>{selected.authorisationScope==="FORM"&&<button type="button" className="secondary-button" onClick={markRedundant} disabled={busy}>Mark redundant</button>}</div>{selected.authorisationScope==="FOLDER"&&<p className="panel-description">No additional form approval is required. The parent category approval covers this form and its complete contents.</p>}</>:
      selected.status==="REDUNDANT"||selected.status==="SUPERSEDED"?<p role="status"><strong>{selected.status}</strong> · This exact version is no longer active.</p>:
      <><p role="status">{selected.status==="REVIEW_REQUIRED"?"The form changed since its previous approval. A new review is required.":"Not yet authorised for execution."}</p><button type="button" onClick={openReview} disabled={busy}>Review and authorise this form</button></>}
    </>}
   </article>}
  </>}
  {authoriser&&<p className="panel-description">Current authorising authority: {authoriser.authorityRole}{authoriser.delegated?" · current ED delegation":""}.</p>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {previewOpen&&target&&<div role="dialog" aria-modal="true" aria-label={isFolder?"Review category folder authorisation":"Review blank form template"} style={{position:"fixed",inset:0,zIndex:10020,overflowY:"auto",background:"rgba(15,23,42,.72)",padding:"24px 12px"}}>
   <section className="panel" style={{maxWidth:980,margin:"0 auto",background:"#fff",color:"#17212b"}}>
    <header style={{borderBottom:"3px solid #24533f",paddingBottom:12}}><img src="/assets/letterhead.svg" alt="IRPA institutional letterhead" style={{display:"block",width:"100%",maxHeight:130,objectFit:"contain",objectPosition:"left center"}}/><span className="eyebrow">{isFolder?"CATEGORY FOLDER REVIEW":"BLANK FORM TEMPLATE REVIEW"}</span><h2>{isFolder?selectedFolder.label:selected.label}</h2><p>{isFolder?selectedFolder.formCount+" forms and all their fields":selected.sourcePortal+" · "+selected.fields.length+" fields"} · Version fingerprint {target.templateFingerprint.slice(0,16).toUpperCase()}</p></header>
    {isFolder?<><p>Review the complete category inventory. One confirmation authorises every listed form and its complete contents.</p><div style={{maxHeight:360,overflowY:"auto",border:"1px solid #cbd5e1",borderRadius:8}}>{forms.filter(item=>item.group===selectedFolder.group).map(item=><div key={item.id} style={{padding:10,borderBottom:"1px solid #e2e8f0"}}><strong>{item.label}</strong><small style={{display:"block",color:"#475569"}}>{item.sourcePortal} · {item.fields.length} fields</small><ul style={{margin:"6px 0 0",paddingLeft:20}}>{item.fields.map(field=><li key={field.name}>{field.label}{field.required?" · Required":""}</li>)}</ul></div>)}</div></>:
     <><p><strong>Workflow link:</strong> <a href={selected.workflowUrl} target="_blank" rel="noreferrer">{selected.workflowUrl}</a></p><div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,2fr)",gap:0,borderTop:"1px solid #cbd5e1"}}>{selected.fields.map(field=><React.Fragment key={field.name}><strong style={{padding:9,background:"#f1f5f9",borderBottom:"1px solid #e2e8f0"}}>{field.label}{field.required?" *":""}</strong><div style={{padding:9,borderBottom:"1px solid #e2e8f0"}}>{field.options?.length?"Options: "+field.options.join(", "):field.type==="textarea"?"Blank multi-line field":field.type==="select"?"Blank selection":field.type==="date"?"Date field":field.type==="number"?"Numeric field":"Blank text field"} <span style={{color:"#64748b"}}>({fieldDescription(field)})</span></div></React.Fragment>)}</div></>}
    <p style={{marginTop:16}}>The authorisation covers the exact reviewed template fingerprint. Any change to a form or field requires review of the changed scope before it is authorised.</p>
    <div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button type="button" className="secondary-button" onClick={()=>setPreviewOpen(false)} disabled={busy}>Close review</button><button type="button" onClick={()=>{setPreviewedFingerprint(target.templateFingerprint);authorise(target.templateFingerprint);}} disabled={busy||previewedFingerprint===target.templateFingerprint}>{busy?"Authorising…":isFolder?"Authorise entire category":"Authorise reviewed form"}</button></div>
   </section>
  </div>}
  <style>{`
   .form-authorisation-roller{border:1px solid var(--irpa-readable-border,#cbd9d2);border-radius:10px;overflow:hidden;background:var(--irpa-readable-surface,#fff)}
   .form-authorisation-roller>summary{cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:13px 15px;font-weight:750;list-style-position:inside}
   .form-authorisation-roller>summary span{font-size:12px;font-weight:600;color:var(--text-secondary,#52645c)}
   .form-authorisation-roller-list{border-top:1px solid var(--irpa-readable-border,#cbd9d2);padding:8px;display:grid;gap:8px}
   .form-authorisation-category{border:1px solid var(--irpa-readable-border,#d7e0da);border-radius:8px;overflow:hidden}
   .form-authorisation-category-main,.form-authorisation-form-branch{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;border:0;border-radius:0;padding:11px 12px;background:transparent;color:inherit;cursor:pointer}
   .form-authorisation-category-main{background:var(--irpa-readable-muted,#f2f6f3);border-bottom:1px solid var(--irpa-readable-border,#d7e0da)}
   .form-authorisation-category-main>span:first-child{display:grid;gap:3px}
   .form-authorisation-category-main small,.form-authorisation-form-branch small{font-size:11px;color:var(--text-secondary,#52645c)}
   .form-authorisation-category-main.is-selected,.form-authorisation-form-branch.is-selected{outline:2px solid var(--irpa-accent,#24533f);outline-offset:-2px;background:var(--irpa-selected-surface,#e8f1eb)}
   .form-authorisation-branches{padding:3px 8px 7px 16px}
   .form-authorisation-form-branch{justify-content:flex-start;gap:9px;min-height:39px;border-bottom:1px solid var(--irpa-readable-border,#edf1ee)}
   .form-authorisation-form-branch:last-child{border-bottom:0}
   .form-authorisation-branch-mark{color:var(--text-secondary,#65756c);font-weight:800}
   .form-authorisation-branch-label{flex:1}
   .form-authorisation-status{font-size:10px;font-weight:750;white-space:nowrap;color:var(--text-secondary,#52645c)}
   @media(max-width:600px){.form-authorisation-category-main,.form-authorisation-form-branch{align-items:flex-start;flex-wrap:wrap}.form-authorisation-status,.form-authorisation-form-branch small{margin-left:24px;white-space:normal}}
  `}</style>
 </section>;
}
