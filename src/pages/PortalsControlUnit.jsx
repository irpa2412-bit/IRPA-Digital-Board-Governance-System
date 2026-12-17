import React,{useEffect,useState,useCallback} from "react";
import {collection,doc,getDocs,getDoc,setDoc,serverTimestamp,query,where,limit,startAfter,writeBatch} from "firebase/firestore";
import {db} from "../firebase/config";
import seed from "../../config/pcu/irpa-organisation.seed.json";
import {validateOrganisation,createDutyDefinition,createDutyAssignment} from "../governance/pcuEngine";
import PcuGovernanceConsole from "./PcuGovernanceConsole";
import PcuMandateJobDescriptionManager from "./PcuMandateJobDescriptionManager";
const tenant="irpa",base="pcuTenants/"+tenant;
const isActiveIdentity=record=>{const status=String(record.status||record.employmentStatus||"");return status==="Active"||status==="Activated"||(!status&&record.registrationStatus==="Activated");};
export default function PortalsControlUnit({user,isAdmin=false}){
 const [tenantConfig,setTenantConfig]=useState(null),[orgNodes,setOrgNodes]=useState([]),[orgEdges,setOrgEdges]=useState([]),[duties,setDuties]=useState([]),[assignments,setAssignments]=useState([]),[staff,setStaff]=useState([]);
 const org=tenantConfig?{...tenantConfig,nodes:orgNodes,reportingEdges:orgEdges}:null;
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[sync,setSync]=useState({state:"connecting",at:null});
 const [pageCursors,setPageCursors]=useState({}),[pageHasMore,setPageHasMore]=useState({}),[pageBusy,setPageBusy]=useState(false);
 const [name,setName]=useState(""),[type,setType]=useState("department"),[parent,setParent]=useState(""),[title,setTitle]=useState(""),[description,setDescription]=useState(""),[cadence,setCadence]=useState("AD_HOC"),[dutyId,setDutyId]=useState(""),[assigneeType,setAssigneeType]=useState("ORG_NODE"),[assigneeId,setAssigneeId]=useState("");
 const runAction=useCallback(async(label,operation)=>{if(busy)return;setBusy(true);setError("");setMessage(label+" — processing…");try{const id=await operation();setMessage(label+" — confirmed"+(id?" · record "+id:"")+" · "+new Date().toLocaleString());return id;}catch(e){const detail=e?.code?e.code+": ":"";setError(label+" failed: "+detail+(e?.message||"Unexpected error")+". No success was reported; check the live register before retrying.");setMessage("");return undefined;}finally{setBusy(false);}},[busy]);
 const refreshPcuRegisters=useCallback(async()=>{
  if(!isAdmin||!user?.uid)return;
  setSync({state:"loading",at:null});setError("");
  try{
   const [tenantSnap,nodesSnap,edgesSnap,dutiesSnap,assignmentsSnap,...staffSnaps]=await Promise.all([
    getDoc(doc(db,base)),
    getDocs(query(collection(db,base,"nodes"),limit(100))),
    getDocs(query(collection(db,base,"reportingEdges"),limit(100))),
    getDocs(query(collection(db,base,"duties"),limit(100))),
    getDocs(query(collection(db,base,"dutyAssignments"),limit(100))),
    query(collection(db,"members"),where("status","==","Active"),limit(100)),
    query(collection(db,"members"),where("status","==","Activated"),limit(100)),
    query(collection(db,"members"),where("registrationStatus","==","Activated"),limit(100)),
    query(collection(db,"employees"),where("status","==","Active"),limit(100)),
    query(collection(db,"employees"),where("employmentStatus","==","Active"),limit(100)),
    query(collection(db,"employees"),where("registrationStatus","==","Activated"),limit(100))
   ].map((item,index)=>index<5?item:getDocs(item)));
   setTenantConfig(tenantSnap.exists()?tenantSnap.data():null);
   const rows=snap=>snap.docs.map(d=>({id:d.id,...d.data()}));
   setOrgNodes(rows(nodesSnap));setOrgEdges(rows(edgesSnap));setDuties(rows(dutiesSnap));setAssignments(rows(assignmentsSnap));
   const staffRows=staffSnaps.flatMap((snap,index)=>snap.docs.map(d=>({id:d.id,...d.data(),recordKind:index<3?"Member":"Employee",recordLabel:index<3?"Member":"Employee"})));
   const eligible=staffRows.filter(x=>isActiveIdentity(x)&&typeof x.uid==="string"&&x.uid.trim()&&x.firebaseAuthDisabled!==true&&typeof x.name==="string"&&x.name.trim());
   setStaff([...new Map(eligible.map(x=>[x.uid,x])).values()].sort((a,b)=>a.name.localeCompare(b.name)));
    const pageSnaps={nodes:nodesSnap,reportingEdges:edgesSnap,duties:dutiesSnap,dutyAssignments:assignmentsSnap,...Object.fromEntries(staffSnaps.map((snap,index)=>["staff"+index,snap]))};
    setPageCursors(Object.fromEntries(Object.entries(pageSnaps).map(([key,snap])=>[key,snap.docs.at(-1)||null])));
    setPageHasMore(Object.fromEntries(Object.entries(pageSnaps).map(([key,snap])=>[key,snap.size===100])));
   setSync({state:"live",at:new Date()});
   setMessage("Registers loaded as bounded pages of 100. Use Load next page for additional records.");
  }catch(e){setSync({state:"error",at:new Date()});setError("PCU register retrieval failed: "+(e?.message||"Permission or network error"));}
 },[isAdmin,user?.uid]);
 useEffect(()=>{refreshPcuRegisters();},[refreshPcuRegisters]);
 async function loadNextPcuPage(){
  if(!isAdmin||!user?.uid||pageBusy)return;
  const registerRefs={nodes:collection(db,base,"nodes"),reportingEdges:collection(db,base,"reportingEdges"),duties:collection(db,base,"duties"),dutyAssignments:collection(db,base,"dutyAssignments")};
  const staffQueries=[
   query(collection(db,"members"),where("status","==","Active")),
   query(collection(db,"members"),where("status","==","Activated")),
   query(collection(db,"members"),where("registrationStatus","==","Activated")),
   query(collection(db,"employees"),where("status","==","Active")),
   query(collection(db,"employees"),where("employmentStatus","==","Active")),
   query(collection(db,"employees"),where("registrationStatus","==","Activated"))
  ];
  const refs={...registerRefs,...Object.fromEntries(staffQueries.map((q,index)=>["staff"+index,q]))};
  const pending=Object.entries(refs).filter(([key])=>pageHasMore[key]&&pageCursors[key]);
  if(!pending.length)return;
  setPageBusy(true);setError("");
  try{
   const pages=await Promise.all(pending.map(async([key,ref])=>[key,await getDocs(query(ref,startAfter(pageCursors[key]),limit(100)))]));
   const nextCursors={...pageCursors},nextHasMore={...pageHasMore};
   for(const [key,snap] of pages){
    nextCursors[key]=snap.docs.at(-1)||pageCursors[key];nextHasMore[key]=snap.size===100;
    const rows=snap.docs.map(d=>({id:d.id,...d.data()}));
    if(key==="nodes")setOrgNodes(current=>[...new Map([...current,...rows].map(x=>[x.id,x])).values()]);
    else if(key==="reportingEdges")setOrgEdges(current=>[...new Map([...current,...rows].map(x=>[x.id,x])).values()]);
    else if(key==="duties")setDuties(current=>[...new Map([...current,...rows].map(x=>[x.id,x])).values()]);
    else if(key==="dutyAssignments")setAssignments(current=>[...new Map([...current,...rows].map(x=>[x.id,x])).values()]);
    else if(key.startsWith("staff")){
     const index=Number(key.slice(5));
     const staffRows=rows.map(x=>({...x,recordKind:index<3?"Member":"Employee",recordLabel:index<3?"Member":"Employee"})).filter(x=>isActiveIdentity(x)&&typeof x.uid==="string"&&x.uid.trim()&&x.firebaseAuthDisabled!==true&&typeof x.name==="string"&&x.name.trim());
     setStaff(current=>[...new Map([...current,...staffRows].map(x=>[x.uid,x])).values()].sort((a,b)=>a.name.localeCompare(b.name)));
    }
   }
   setPageCursors(nextCursors);setPageHasMore(nextHasMore);setSync({state:"live",at:new Date()});
   setMessage("Loaded the next bounded page for registers with additional records.");
  }catch(e){setError("PCU next-page retrieval failed: "+(e?.message||"Permission or network error"));}
  finally{setPageBusy(false);}
 }

 const auditInBatch=(batch,action,entityType,entityId,details)=>batch.set(doc(collection(db,base,"auditEvents")),{tenantId:tenant,actorUid:user.uid,action,entityType,entityId,details:details||{},occurredAt:serverTimestamp(),recordOrigin:"ACTUAL"});
 const seedOrg=()=>runAction("Initialize IRPA organisation",async()=>{const existing=await getDocs(collection(db,base,"nodes"));if(!existing.empty)throw Error("Existing PCU nodes detected; seed will not overwrite them.");const {nodes,...config}=seed;const batch=writeBatch(db);batch.set(doc(db,base),{...config,recordType:"PCU Tenant Configuration",tenantId:tenant,updatedByUid:user.uid,updatedAt:serverTimestamp(),recordOrigin:"ACTUAL"});nodes.forEach(n=>batch.set(doc(db,base,"nodes",n.id),{...n,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"}));auditInBatch(batch,"IRPA_SEED_INITIALIZED","TENANT",tenant,{directorateCount:7});await batch.commit();const check=await getDoc(doc(db,base));if(!check.exists())throw Error("Write committed but verification read did not find tenant configuration.");return tenant;});
 const addNode=()=>runAction("Add organisation node",async()=>{if(!org)throw Error("Organisation configuration is not loaded.");const id=crypto.randomUUID(),item={id,tenantId:tenant,typeId:type,name:name.trim(),parentIds:parent?[parent]:[]};validateOrganisation({...org,nodes:[...org.nodes,item]});const batch=writeBatch(db);batch.set(doc(db,base,"nodes",id),{...item,createdByUid:user.uid,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"});auditInBatch(batch,"ORG_NODE_CREATED","ORG_NODE",id,{name:item.name,typeId:type,parentIds:item.parentIds});await batch.commit();const saved=await getDoc(doc(db,base,"nodes",id));if(!saved.exists())throw Error("Write committed but node verification failed.");setName("");setParent("");return id;});
 const addDuty=()=>runAction("Create duty",async()=>{const id=crypto.randomUUID(),item=createDutyDefinition({id,tenantId:tenant,title,description,cadence,createdBy:user.uid});const batch=writeBatch(db);batch.set(doc(db,base,"duties",id),{...item,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"});auditInBatch(batch,"DUTY_DEFINED","DUTY",id,{title,cadence});await batch.commit();if(!(await getDoc(doc(db,base,"duties",id))).exists())throw Error("Write committed but duty verification failed.");setTitle("");setDescription("");return id;});
 const assign=()=>runAction("Assign duty",async()=>{if(!duties.some(x=>x.id===dutyId))throw Error("Select an existing duty.");if(assigneeType==="ORG_NODE"&&(!org||!org.nodes.some(x=>x.id===assigneeId)))throw Error("Select an existing node.");if(assigneeType==="IDENTITY"&&!staff.some(x=>x.uid===assigneeId))throw Error("Select an active, UID-linked staff or member record.");const id=crypto.randomUUID(),item=createDutyAssignment({id,tenantId:tenant,assigneeType,assigneeId,dutyId,createdBy:user.uid,effectiveFrom:new Date().toISOString()});const batch=writeBatch(db);batch.set(doc(db,base,"dutyAssignments",id),{...item,createdAt:serverTimestamp(),recordOrigin:"ACTUAL"});auditInBatch(batch,"DUTY_ASSIGNED","DUTY_ASSIGNMENT",id,{dutyId,assigneeType,assigneeId,permissionsActivated:false});await batch.commit();if(!(await getDoc(doc(db,base,"dutyAssignments",id))).exists())throw Error("Write committed but assignment verification failed.");return id;});
 if(!isAdmin)return <section className="panel"><h2>Portals Control Unit</h2><p>Administrator authorization required.</p></section>;
 return <main className="panel"><header><p className="role-description-kicker">ADMINISTRATOR PORTAL · GOVERNANCE CONFIGURATION</p><h1>Portals Control Unit (PCU)</h1><p>Tenant-configurable structure, duties and reporting. Assignments never grant Firebase claims, portal permissions, financial authority or signature authority.</p></header>
 <section aria-live="polite" aria-atomic="true"><strong>PCU system status: </strong><span>{sync.state==="live"?"One-time registers loaded":sync.state==="error"?"Register read error":"Loading registers"}</span>{sync.at&&<small> · Last refresh: {sync.at.toLocaleString()}</small>}<button type="button" disabled={sync.state==="loading"} onClick={refreshPcuRegisters}> {sync.state==="loading"?"Refreshing…":"Refresh registers"} </button>{Object.values(pageHasMore).some(Boolean)&&<button type="button" disabled={pageBusy} onClick={loadNextPcuPage}>{pageBusy?"Loading next page…":"Load next page"}</button>}{busy&&<p role="status">Processing operation. Do not submit again…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</section>
 {!org?<section><h2>IRPA organisation seed</h2><p>Initial seed: exactly seven directorates; no assumed personnel, vacancies or reporting edges.</p><button disabled={busy||sync.state!=="live"} onClick={seedOrg}>Initialize seven-directorate seed</button></section>:<>
 <section><h2>Organisation structure</h2><p>{org.nodes?.length||0} nodes · {org.nodeTypes?.length||0} node types · first page</p><ul>{(org.nodes||[]).map(n=><li key={n.id}><strong>{n.name}</strong> — {org.nodeTypes?.find(t=>t.id===n.typeId)?.label||n.typeId}</li>)}</ul><h3>Add node</h3><label>Name <input value={name} onChange={e=>setName(e.target.value)} maxLength={180}/></label><label>Type <select value={type} onChange={e=>setType(e.target.value)}>{(org.nodeTypes||[]).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><label>Parent <select value={parent} onChange={e=>setParent(e.target.value)}><option value="">None</option>{org.nodes.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></label><button disabled={busy||sync.state!=="live"||!name.trim()} onClick={addNode}>Add node</button></section>
 <section><h2>Duty catalogue</h2><p>{duties.length} duties · first page</p><ul>{duties.map(d=><li key={d.id}>{d.title} · {d.cadence} · v{d.version}</li>)}</ul><label>Title <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={180}/></label><label>Description <textarea value={description} onChange={e=>setDescription(e.target.value)}/></label><label>Cadence <select value={cadence} onChange={e=>setCadence(e.target.value)}>{["AD_HOC","DAILY","WEEKLY","MONTHLY","QUARTERLY","ANNUALLY"].map(x=><option key={x}>{x}</option>)}</select></label><button disabled={busy||sync.state!=="live"||!title.trim()} onClick={addDuty}>Create duty</button></section>
 <section><h2>Duty assignments</h2><p>{assignments.length} assignments · first page</p><label>Duty <select value={dutyId} onChange={e=>setDutyId(e.target.value)}><option value="">Select</option>{duties.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label><label>Assignee type <select value={assigneeType} onChange={e=>{setAssigneeType(e.target.value);setAssigneeId("");}}><option value="ORG_NODE">Organisation node</option><option value="IDENTITY">Named staff / member</option></select></label>{assigneeType==="ORG_NODE"?<label>Organisation node <select value={assigneeId} onChange={e=>setAssigneeId(e.target.value)}><option value="">Select organisation node</option>{(org.nodes||[]).map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></label>:<label>Named staff / member <select value={assigneeId} onChange={e=>setAssigneeId(e.target.value)}><option value="">Select active, linked person</option>{staff.map(person=><option key={person.uid} value={person.uid}>{person.name} — {person.recordKind||"Verified identity"}</option>)}</select><small>Only active records with a verified linked Firebase UID are available. {staff.length} eligible record(s).</small></label>}<button disabled={busy||sync.state!=="live"||!dutyId||!assigneeId} onClick={assign}>Assign duty</button><ul>{assignments.map(a=><li key={a.id}>{a.dutyId} → {a.assigneeType} {a.assigneeId} · {a.status} · permissions: No</li>)}</ul></section>
 </>}
 <PcuMandateJobDescriptionManager user={user} isAdmin={isAdmin}/><PcuGovernanceConsole user={user} isAdmin={isAdmin}/>
 </main>;
}
