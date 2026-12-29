import React,{useEffect,useMemo,useState} from "react";
import {collection,doc,getDoc,onSnapshot,serverTimestamp,writeBatch} from "firebase/firestore";
import {db} from "../firebase/config";

const tenant="irpa",base="pcuTenants/"+tenant;
const REVIEWABLE=new Set(["DRAFT_FOR_EXECUTIVE_DIRECTOR_REVIEW","RETURNED_FOR_REVISION"]);
const clean=value=>String(value??"").trim();
const showValue=value=>Array.isArray(value)?(value.length?value.map(item=>typeof item==="string"?item:JSON.stringify(item)).join(" · "):"—"):value&&typeof value==="object"?JSON.stringify(value,null,2):String(value??"—");
const entryMatches=(record,search)=>!search||Object.entries(record).some(([key,value])=>(key+" "+showValue(value)).toLowerCase().includes(search));

export default function PcuExecutiveAuthorizationExtension({user,isExecutive=false,verified=false}){
 const [nodes,setNodes]=useState([]),[mandates,setMandates]=useState([]),[descriptions,setDescriptions]=useState([]);
 const [live,setLive]=useState("connecting"),[lastSync,setLastSync]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [search,setSearch]=useState(""),[reviewForms,setReviewForms]=useState({}),[busyId,setBusyId]=useState("");
 const uid=user?.uid||"";
 useEffect(()=>{
  if(!isExecutive||!verified||!uid){setLive("unavailable");setNodes([]);setMandates([]);setDescriptions([]);return;}
  let active=true,ready=0;
  const fail=e=>{if(active){setLive("error");setError("PCU records could not be read: "+(e?.message||"Permission or network error"));}};
  const subscribe=(name,setter)=>onSnapshot(collection(db,base,name),snap=>{
   if(!active)return;
   setter(snap.docs.map(d=>({id:d.id,...d.data()})));
   ready++;
   setLastSync(new Date());
   if(ready>=3)setLive("live");
  },fail);
  const unsubs=[subscribe("nodes",setNodes),subscribe("mandates",setMandates),subscribe("jobDescriptions",setDescriptions)];
  return()=>{active=false;unsubs.forEach(fn=>fn());};
 },[isExecutive,verified,uid]);
 const queryText=search.trim().toLowerCase();
 const visibleNodes=useMemo(()=>nodes.filter(x=>entryMatches(x,queryText)),[nodes,queryText]);
 const visibleMandates=useMemo(()=>mandates.filter(x=>entryMatches(x,queryText)),[mandates,queryText]);
 const visibleDescriptions=useMemo(()=>descriptions.filter(x=>entryMatches(x,queryText)),[descriptions,queryText]);
 const changeForm=(id,key,value)=>setReviewForms(current=>({...current,[id]:{...(current[id]||{}),[key]:value}}));
 const decide=async(record,decision)=>{
  if(!uid||busyId)return;
  const form=reviewForms[record.id]||{},note=clean(form.note),evidenceReference=clean(form.evidenceReference);
  if(!note){setError(decision==="APPROVE"?"Add a review note before authorising this job description.":"State the corrections required before returning this job description.");return;}
  if(decision==="APPROVE"&&!evidenceReference){setError("An approval evidence reference is required.");return;}
  if(!REVIEWABLE.has(record.status)){setError("This job description is not awaiting Executive Director review.");return;}
  const nextStatus=decision==="APPROVE"?"APPROVED_BY_EXECUTIVE_DIRECTOR":"RETURNED_FOR_REVISION";
  setBusyId(record.id);setError("");setMessage("Recording Executive Director review…");
  try{
   const ref=doc(db,base,"jobDescriptions",record.id),batch=writeBatch(db),auditRef=doc(collection(db,base,"auditEvents"));
   const review={decision,actorUid:uid,actorCapacity:"Executive Director",note,evidenceReference:decision==="APPROVE"?evidenceReference:"",decidedAt:serverTimestamp()};
   batch.update(ref,{status:nextStatus,executiveDirectorReview:review,updatedAt:serverTimestamp()});
   batch.set(auditRef,{tenantId:tenant,actorUid:uid,action:decision==="APPROVE"?"PCU_JOB_DESCRIPTION_APPROVED":"PCU_JOB_DESCRIPTION_RETURNED",entityType:"JOB_DESCRIPTION",entityId:record.id,details:{title:record.title||"",fromStatus:record.status,toStatus:nextStatus,note,evidenceReference:review.evidenceReference},occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
   await batch.commit();
   const saved=await getDoc(ref);
   if(!saved.exists()||saved.data().status!==nextStatus||saved.data().executiveDirectorReview?.actorUid!==uid)throw Error("Decision commit was not confirmed by read-back.");
   setMessage(decision==="APPROVE"?"Executive Director review recorded. This approves the job-description content only; it does not appoint a person or grant access, delegation, signing or financial authority.":"Job description returned for correction. The reason and decision are recorded in the audit trail.");
   setReviewForms(current=>({...current,[record.id]:{note:"",evidenceReference:""}}));
  }catch(e){setError(e?.message||"The Executive Director decision could not be recorded.");setMessage("");}
  finally{setBusyId("");}
 };
 if(!isExecutive||!verified)return null;
 return <section className="panel" aria-labelledby="pcu-ed-authorization-heading" style={{minWidth:0,overflowWrap:"anywhere"}}>
  <div className="panel-header"><div><span className="eyebrow">EXECUTIVE DIRECTOR PROFILE · PCU EXTENSION</span><h2 id="pcu-ed-authorization-heading">PCU operating-model review and authorisation</h2><span>Verify registered organisation entries and review job descriptions from the Portals Control Unit.</span></div><strong role="status">{live==="live"?"LIVE READ":live==="error"?"READ ERROR":live==="connecting"?"CONNECTING":"NOT AVAILABLE"}</strong></div>
  <p>Review access is tied to the verified Executive Director authority session. Decisions apply only to job-description content. They do not appoint personnel, activate portal access, issue Firebase claims, delegate approval powers, or confer signature or financial authority.</p>
  {lastSync&&<p><small>Last register update: {lastSync.toLocaleString()}</small></p>}
  {error&&<p className="error-message action-feedback" role="alert">{error}</p>}{message&&<p className="success-message action-feedback" role="status">{message}</p>}
  <div className="form-field"><label htmlFor="pcu-ed-search">Search PCU entries</label><input id="pcu-ed-search" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search directorate, mandate, job title or reference"/></div>
  <section><h3>Organisation nodes ({visibleNodes.length})</h3><p>Read-only verification of directorates, departments, units and other configured nodes.</p>
   {visibleNodes.map(record=><article className="panel" key={record.id} style={{margin:"8px 0",padding:12}}><strong>{record.name||"Unnamed node"}</strong><p>{record.typeId||"Type not recorded"} · {record.id} · {record.status||"Status not recorded"}</p><details><summary>Inspect complete node record</summary><dl>{Object.entries(record).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><div key={key}><dt>{key}</dt><dd><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{showValue(value)}</pre></dd></div>)}</dl></details></article>)}
   {!visibleNodes.length&&<p>No organisation nodes match this search.</p>}
  </section>
  <section><h3>Mandate register ({visibleMandates.length})</h3><p>Read-only verification of directorate, department, unit and central-office mandates.</p>
   {visibleMandates.map(record=><article className="panel" key={record.id} style={{margin:"8px 0",padding:12}}><strong>{record.name||"Unnamed mandate"}</strong><p>{record.level||"Level not recorded"} · v{record.version||1} · {record.status||"Status not recorded"}</p><details><summary>Inspect complete mandate</summary><dl>{Object.entries(record).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><div key={key}><dt>{key}</dt><dd><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{showValue(value)}</pre></dd></div>)}</dl></details></article>)}
   {!visibleMandates.length&&<p>No mandates match this search.</p>}
  </section>
  <section><h3>Job descriptions ({visibleDescriptions.length})</h3><p>Inspect the complete saved description and its current review state. Drafts and returned entries can be approved or returned for correction.</p>
   {visibleDescriptions.map(record=>{
    const form=reviewForms[record.id]||{},canDecide=REVIEWABLE.has(record.status);
    return <article className="panel" key={record.id} style={{margin:"8px 0",padding:12}}>
     <strong>{record.title||"Untitled job description"}</strong><p>{record.directorate||record.department||"Department not recorded"} · v{record.version||1} · {record.status||"Status not recorded"}</p>
     {record.executiveDirectorReview&&<p>Last ED decision: {record.executiveDirectorReview.decision||"—"} · {record.executiveDirectorReview.actorUid||"Actor not recorded"} · {record.executiveDirectorReview.note||""}</p>}
     <details><summary>Inspect complete job description</summary><dl>{Object.entries(record).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><div key={key}><dt>{key}</dt><dd><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{showValue(value)}</pre></dd></div>)}</dl></details>
     {canDecide&&<div className="jdwf-panel" style={{marginTop:12}}>
      <h4>Executive Director decision</h4>
      <label>Review note / required corrections<textarea rows={3} value={form.note||""} onChange={e=>changeForm(record.id,"note",e.target.value)}/></label>
      <label>Approval evidence reference (required to approve)<input value={form.evidenceReference||""} onChange={e=>changeForm(record.id,"evidenceReference",e.target.value)} placeholder="Official review / authorisation reference"/></label>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" disabled={!!busyId||!clean(form.note)||!clean(form.evidenceReference)} onClick={()=>decide(record,"APPROVE")}>{busyId===record.id?"Saving…":"Approve job-description content"}</button><button type="button" className="secondary-button" disabled={!!busyId||!clean(form.note)} onClick={()=>decide(record,"RETURN")}>{busyId===record.id?"Saving…":"Return for correction"}</button></div>
     </div>}
    </article>;
   })}
   {!visibleDescriptions.length&&<p>No job descriptions match this search.</p>}
  </section>
 </section>;
}
