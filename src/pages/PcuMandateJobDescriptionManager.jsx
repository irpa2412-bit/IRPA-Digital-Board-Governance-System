import React,{useEffect,useState} from "react";
import {collection,doc,getDoc,getDocs,onSnapshot,writeBatch,serverTimestamp} from "firebase/firestore";
import {db} from "../firebase/config";
import model from "../../config/pcu/irpa-operating-model.seed.json";

const tenant="irpa",base="pcuTenants/"+tenant;
const uid=()=>crypto.randomUUID();
const rhythmKeys=["DAILY","WEEKLY","MONTHLY","QUARTERLY","ANNUALLY"];
const blankRhythm=()=>Object.fromEntries(rhythmKeys.map(k=>[k,[]]));
const textValue=v=>String(v??"").trim();

export default function PcuMandateJobDescriptionManager({user,isAdmin=false}){
 const [mandates,setMandates]=useState([]),[descriptions,setDescriptions]=useState([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[live,setLive]=useState("connecting"),[lastSync,setLastSync]=useState(null);
 const [entryType,setEntryType]=useState("MANDATE"),[level,setLevel]=useState("UNIT"),[name,setName]=useState(""),[parent,setParent]=useState(""),[mandate,setMandate]=useState(""),[purpose,setPurpose]=useState(""),[duties,setDuties]=useState(""),[reportsTo,setReportsTo]=useState(""),[recordSearch,setRecordSearch]=useState("");
 useEffect(()=>{if(!isAdmin||!user?.uid)return;let active=true,ready=0;const fail=e=>{if(active){setLive("error");setError("Live operating-model subscription failed: "+(e?.message||"Permission or network error"));}};const unsub=[["mandates",setMandates],["jobDescriptions",setDescriptions]].map(([name,setter])=>onSnapshot(collection(db,base,name),snap=>{if(!active)return;setter(snap.docs.map(d=>({id:d.id,...d.data()})));ready++;setLastSync(new Date());if(ready>=2)setLive("live");},fail));return()=>{active=false;unsub.forEach(fn=>fn());};},[isAdmin,user?.uid]);
 const runAction=async(label,operation)=>{if(busy)return;setBusy(true);setError("");setMessage(label+" — processing…");try{const id=await operation();setMessage(label+" — confirmed"+(id?" · record "+id:"")+" · "+new Date().toLocaleString());return id;}catch(e){setMessage("");setError(label+" failed: "+(e?.code?e.code+": ":"")+(e?.message||"Unexpected error")+". Check live registers before retrying.");return undefined;}finally{setBusy(false);}};
 const writeAudit=(batch,action,details)=>batch.set(doc(collection(db,base,"auditEvents")),{tenantId:tenant,actorUid:user.uid,action,entityType:"PCU_OPERATING_MODEL",entityId:tenant,details,occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
 const importMissing=()=>runAction("Import missing IRPA baseline records",async()=>{
  let addedMandates=0,existingMandates=0,addedDescriptions=0,existingDescriptions=0;const batch=writeBatch(db);
  for(const item of model.mandates){const ref=doc(db,base,"mandates",item.id),snap=await getDoc(ref);if(snap.exists()){existingMandates++;continue;}batch.set(ref,{...item,tenantId:tenant,recordType:"MANDATE",permissionsActivated:false,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"});addedMandates++;}
  for(const item of model.jobDescriptions){
   const ref=doc(db,base,"jobDescriptions",item.id),snap=await getDoc(ref);
   const isExecutiveDirector=item.positionId==="executive-director";
   if(snap.exists()){
    existingDescriptions++;
    const existing=snap.data()||{};
    const patch={};
    if(!textValue(existing.positionUid)){
     patch.positionUid="IRPA-PCU-POS-"+uid().replace(/-/g,"").toUpperCase();
     patch.positionIdentityKey="PCU_POSITION_UID";
     patch.positionUidGeneratedAt=serverTimestamp();
     patch.positionUidGeneratedByUid=user.uid;
     patch.positionUidGenerationVersion="PCU-UID-2026-12-29";
    }
    if(isExecutiveDirector){
     patch.uidLifecycle="PERMANENT";
     patch.identityPurpose="ORGANISATION_SYSTEM_OWNER";
     patch.ownerIdentityDesignation="EXECUTIVE_DIRECTOR";
    }
    if(Object.keys(patch).length){batch.set(ref,{...patch,updatedAt:serverTimestamp()},{merge:true});addedDescriptions++;}
    continue;
   }
   const positionUid=textValue(item.positionUid)||"IRPA-PCU-POS-"+uid().replace(/-/g,"").toUpperCase();
   batch.set(ref,{...item,tenantId:tenant,recordType:"JOB_DESCRIPTION",positionUid,positionIdentityKey:"PCU_POSITION_UID",positionUidGeneratedAt:serverTimestamp(),positionUidGeneratedByUid:user.uid,positionUidGenerationVersion:"PCU-UID-2026-12-29",...(isExecutiveDirector?{uidLifecycle:"PERMANENT",identityPurpose:"ORGANISATION_SYSTEM_OWNER",ownerIdentityDesignation:"EXECUTIVE_DIRECTOR"}:{}),permissionsActivated:false,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"});
   addedDescriptions++;
  }
  writeAudit(batch,"PCU_OPERATING_MODEL_BASELINE_IMPORTED",{addedMandates,existingMandates,addedDescriptions,existingDescriptions,seedVersion:model.schemaVersion});
  if(addedMandates+addedDescriptions>0||true)await batch.commit();
  setMessage("Baseline import committed. Existing records were preserved; live registers will reflect the saved state.");return "baseline";
 });
 const addEntry=()=>runAction("Add draft "+entryType.toLowerCase().replace("_"," "),async()=>{
  const title=textValue(name),id=(entryType==="MANDATE"?"custom-mandate-":"custom-jd-")+uid();if(!title)throw Error("Enter a title or position name.");
  let record;
  if(entryType==="MANDATE"){if(!textValue(mandate))throw Error("Enter the mandate statement.");const operatingRhythm=blankRhythm();operatingRhythm.DAILY=["Review assigned priorities, record work completed and escalate urgent issues."];operatingRhythm.WEEKLY=["Review progress against the work plan and submit a concise supervisor update."];operatingRhythm.MONTHLY=["Report outputs, indicators, resource use and risks."];operatingRhythm.QUARTERLY=["Review targets, risks and corrective actions."];operatingRhythm.ANNUALLY=["Contribute to annual planning, budgeting and performance review."];record={id,tenantId:tenant,recordType:"MANDATE",level,name:title,parentId:textValue(parent)||null,mandate:textValue(mandate),responsibilities:textValue(duties).split("\n").map(textValue).filter(Boolean),operatingRhythm,reportingLine:textValue(reportsTo),version:1,status:"DRAFT",additionalEntriesEnabled:true,permissionsActivated:false,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"};}
  else{if(!textValue(purpose))throw Error("Enter the job purpose.");record={id,tenantId:tenant,recordType:"JOB_DESCRIPTION",positionId:id.replace("custom-jd-",""),positionUid:uid(),positionIdentityKey:"PCU_POSITION_UID",title,department:textValue(parent)||"To be assigned",unit:"To be assigned",reportingLine:textValue(reportsTo),purpose:textValue(purpose),keyDuties:textValue(duties).split("\n").map(textValue).filter(Boolean),dailyActions:["Complete assigned tasks and maintain work/evidence logs.","Escalate urgent issues to the reporting supervisor."],weeklyActions:["Review work plan and report progress, blockers and dependencies."],monthlyActions:["Update KPIs and submit monthly activity/output report."],quarterlyActions:["Review targets, risks and corrective actions."],annualActions:["Contribute to annual planning and complete performance/development review."],authorityBoundary:"Draft description only; not an appointment, delegation, permission grant, signature authority or bank mandate.",status:"DRAFT_FOR_EXECUTIVE_DIRECTOR_REVIEW",version:1,additionalEntriesEnabled:true,permissionsActivated:false,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"};}
  const batch=writeBatch(db),ref=doc(db,base,entryType==="MANDATE"?"mandates":"jobDescriptions",id);batch.set(ref,record);writeAudit(batch,entryType==="MANDATE"?"PCU_CUSTOM_MANDATE_CREATED":"PCU_CUSTOM_JOB_DESCRIPTION_CREATED",{recordId:id,title});await batch.commit();if(!(await getDoc(ref)).exists())throw Error("Write committed but read-back verification failed.");setName("");setParent("");setMandate("");setPurpose("");setDuties("");setReportsTo("");return id;
 });
 if(!isAdmin)return null;
 const byLevel=mandates.reduce((out,x)=>(out[x.level]=(out[x.level]||0)+1,out),{});
 const searchText=recordSearch.trim().toLowerCase();
 const matchesRecord=x=>!searchText||[x.id,x.name,x.title,x.level,x.department,x.unit,x.purpose,x.mandate,x.reportingLine].some(v=>String(v||"").toLowerCase().includes(searchText));
 const fullValue=value=>Array.isArray(value)?(value.length?value.map(item=>typeof item==="string"?item:JSON.stringify(item)).join(" · "):"—"):value&&typeof value==="object"?JSON.stringify(value,null,2):String(value??"—");
 return <section className="jdwf-panel" aria-labelledby="pcu-mandates-heading">
  <div className="jdwf-panel-heading"><div><p className="jdwf-eyebrow">IRPA INSTITUTIONAL OPERATING MODEL</p><h2 id="pcu-mandates-heading">Mandates, job descriptions and operating rhythm</h2><p>Versioned directorate, department and unit mandates; position descriptions; daily-to-annual operating cycles. Existing records are never overwritten by baseline import.</p></div><span role="status">Live data: {live}{lastSync?" · "+lastSync.toLocaleTimeString():""}</span></div>
  {busy&&<p role="status">Processing operation. Please wait…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{busy&&<p role="status">Processing operating-model records…</p>}
  <div className="jdwf-fields">
   <article className="jdwf-message"><strong>{mandates.length}</strong><p>Mandates recorded</p></article>
   <article className="jdwf-message"><strong>{descriptions.length}</strong><p>Job descriptions recorded</p></article>
   <article className="jdwf-message"><strong>{byLevel.DIRECTORATE||0}</strong><p>Directorates</p></article>
   <article className="jdwf-message"><strong>{byLevel.DEPARTMENT||0}</strong><p>Departments</p></article>
   <article className="jdwf-message"><strong>{byLevel.UNIT||0}</strong><p>Units</p></article>
  </div>
  <p><strong>Baseline catalogue:</strong> {model.mandates.length} mandate entries across 13 directorates, 25 departments, 55 units and the Executive Office; {model.jobDescriptions.length} position descriptions. The canonical organisational authority catalogue remains the structure source; the Executive Office remains a central office, not a directorate.</p>
  <button type="button" disabled={busy||live!=="live"} onClick={importMissing}>Import missing IRPA baseline records</button>
  <p className="muted">Import is additive and idempotent: records with existing IDs are skipped, never replaced. Job descriptions remain drafts for Executive Director review. No appointments, delegations, portal permissions, Firebase claims, bank authority or signature rights are created.</p>
  <section aria-label="Add organisational entry">
   <h3>Add an additional entry</h3>
   <div className="jdwf-fields">
    <label>Entry type<select value={entryType} onChange={e=>setEntryType(e.target.value)}><option value="MANDATE">Mandate</option><option value="JOB_DESCRIPTION">Job description / position</option></select></label>
    {entryType==="MANDATE"&&<label>Organisational level<select value={level} onChange={e=>setLevel(e.target.value)}>{["DIRECTORATE","DEPARTMENT","UNIT","CENTRAL_OFFICE","SECTION","TEAM"].map(x=><option key={x}>{x}</option>)}</select></label>}
    <label>Title / position name<input value={name} onChange={e=>setName(e.target.value)} maxLength={180}/></label>
    <label>Parent / department<input value={parent} onChange={e=>setParent(e.target.value)} maxLength={180}/></label>
    <label>Reports to<input value={reportsTo} onChange={e=>setReportsTo(e.target.value)} maxLength={180}/></label>
    {entryType==="MANDATE"?<label>Mandate statement<textarea value={mandate} onChange={e=>setMandate(e.target.value)} rows={3}/></label>:<label>Job purpose<textarea value={purpose} onChange={e=>setPurpose(e.target.value)} rows={3}/></label>}
    <label>Responsibilities / key duties (one per line)<textarea value={duties} onChange={e=>setDuties(e.target.value)} rows={4}/></label>
   </div>
   <button type="button" disabled={busy||live!=="live"||!textValue(name)||(entryType==="MANDATE"?!textValue(mandate):!textValue(purpose))} onClick={addEntry}>Add draft entry</button>
  </section>
  <section aria-label="Saved entry verification">
   <h3>Saved entries — verification register</h3>
   <p>Open any entry to inspect its complete saved fields, responsibilities, reporting information, operating cycles, status and version. These records are displayed from the live PCU registers; no changes are made by opening them.</p>
   <label>Find an entry<input type="search" value={recordSearch} onChange={e=>setRecordSearch(e.target.value)} placeholder="Search name, title, directorate, department or reference"/></label>
   <h4>Mandate register ({mandates.filter(matchesRecord).length})</h4>
   {mandates.filter(matchesRecord).map(x=><article className="jdwf-item" key={x.id}>
    <strong>{x.name}</strong><p>{x.level} · v{x.version||1} · {x.status||"ACTIVE"} · {x.id}</p>
    <details><summary>View complete mandate entry</summary>
     <dl>{Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><div key={key}><dt>{key}</dt><dd><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{fullValue(value)}</pre></dd></div>)}</dl>
    </details>
   </article>)}
   {!mandates.filter(matchesRecord).length&&<p>No mandate entries match this search.</p>}
   <h4>Job-description register ({descriptions.filter(matchesRecord).length})</h4>
   {descriptions.filter(matchesRecord).map(x=><article className="jdwf-item" key={x.id}>
    <strong>{x.title}</strong><p>{x.directorate||x.department||"Additional position"} · v{x.version||1} · {x.status||"DRAFT"} · {x.id}</p>
    <details><summary>View complete job description</summary>
     <dl>{Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=><div key={key}><dt>{key}</dt><dd><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{fullValue(value)}</pre></dd></div>)}</dl>
    </details>
   </article>)}
   {!descriptions.filter(matchesRecord).length&&<p>No job-description entries match this search.</p>}
  </section>
 </section>;
}
