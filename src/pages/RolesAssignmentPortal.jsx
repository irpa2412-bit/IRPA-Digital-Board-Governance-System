import React,{useCallback,useEffect,useMemo,useState}from"react";
import{collection,doc,getDocs,query,where,runTransaction,serverTimestamp}from"firebase/firestore";
import{auth,db}from"../firebase/config";
import authority from"../../config/org-structure-authority.json";
import PortalsControlUnit from "./PortalsControlUnit";
import "./RolesAssignmentPortal.css";

const RELEASES="jobDescriptionReleases",ASSIGNMENTS="roleAssignments";
const RESERVED_ROLE_IDS=new Set(["administrator","board-chairperson","board-vice-chairperson","board-secretary","board-treasurer","board-member","executive-director"]);
const clean=v=>String(v??"").trim();
const displayName=d=>clean(d.name||d.fullName||d.displayName||[d.firstName,d.middleName,d.lastName].filter(Boolean).join(" ")||d.email||"Unnamed account");
const activeRecord=d=>["active","activated"].includes(clean(d.status||d.employmentStatus||d.registrationStatus).toLowerCase())&&String(d.recordOrigin||"ACTUAL").toUpperCase()!=="TRIAL"&&d.trialData!==true&&d.isTrial!==true&&d.firebaseAuthDisabled!==true;
const activeOn=(entry,date=new Date().toISOString().slice(0,10))=>entry?.status==="ACTIVE"&&clean(entry.effectiveFrom)<=date&&(!clean(entry.reviewBy)||clean(entry.reviewBy)>=date);

function Status({children}){return <span className="ra-status">{children}</span>}
function RoleCard({role,release,assignedCount,onRelease,busy}){return <article className="ra-card"><div className="ra-card-heading"><div><strong>{role.title}</strong><p>{role.directorate} · {role.department}</p></div><Status>{release?.status||"NOT RELEASED"}</Status></div><p className="ra-muted">{role.purpose}</p><div className="ra-meta"><span>Version {release?.version||"—"}</span><span>{assignedCount} active assignment(s)</span></div>{release?<p className="ra-muted">Released to the Administrator. The approved duties and authority limits are fixed for assignment.</p>:<button type="button" disabled={busy} onClick={()=>onRelease(role)}>Release job description to Administrator</button>}</article>}

export default function RolesAssignmentPortal({selectedAuthority,isAdmin=false,user}){
 const uid=auth.currentUser?.uid||user?.uid||"";
 const isExecutiveDirector=clean(selectedAuthority).toLowerCase()==="executive director";
 const canView=Boolean(isAdmin||isExecutiveDirector);
 const [releases,setReleases]=useState([]),[assignments,setAssignments]=useState([]),[identities,setIdentities]=useState([]);
 const [selectedPerson,setSelectedPerson]=useState({}),[effectiveFrom,setEffectiveFrom]=useState(new Date().toISOString().slice(0,10)),[reviewBy,setReviewBy]=useState("");
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState("");
 const roles=useMemo(()=>((authority.roles||[]).filter(role=>!RESERVED_ROLE_IDS.has(role.id)&&role.id!=="interim-sole-approver")),[]);

 const load=useCallback(async()=>{
  if(!uid){setLoading(false);setError("Sign-in is required.");return}
  setLoading(true);setError("");
  try{
   const [releaseSnap,assignmentSnap,identitySnaps]=await Promise.all([
    canView?getDocs(collection(db,RELEASES)):Promise.resolve({docs:[]}),
    canView?getDocs(collection(db,ASSIGNMENTS)):getDocs(query(collection(db,ASSIGNMENTS),where("assignedToUid","==",uid))),
    isAdmin?Promise.all([getDocs(collection(db,"employees")),getDocs(collection(db,"members"))]):Promise.resolve(null)
   ]);
   setReleases(releaseSnap.docs.map(d=>({id:d.id,...d.data()})));
   setAssignments(assignmentSnap.docs.map(d=>({id:d.id,...d.data()})));
   if(identitySnaps){
    const rows=[...identitySnaps[1].docs.map(d=>({id:d.id,sourceCollection:"members",sourceKind:"Member",...d.data()})),...identitySnaps[0].docs.map(d=>({id:d.id,sourceCollection:"employees",sourceKind:"Employee",...d.data()}))]
     .filter(row=>activeRecord(row)&&clean(row.uid||row.firebaseAuthUid||row.authUid||row.id)&&!(row.boardMember===true||row.boardPosition||String(row.role||"").toLowerCase().includes("board")));
    const unique=new Map();
    for(const row of rows){const personUid=clean(row.uid||row.firebaseAuthUid||row.authUid||row.id);if(!unique.has(personUid))unique.set(personUid,{...row,uid:personUid})}
    setIdentities([...unique.values()].sort((a,b)=>displayName(a).localeCompare(displayName(b))));
   }
  }catch(e){setError(e?.message||"Unable to load role assignment records.")}
  finally{setLoading(false)}
 },[uid,canView,isAdmin]);
 useEffect(()=>{load()},[load]);

 const releaseByRole=useMemo(()=>new Map(releases.map(row=>[row.roleId,row])),[releases]);
 const assignmentsByRole=useMemo(()=>{const out=new Map();for(const item of assignments){if(activeOn(item))out.set(item.roleId,(out.get(item.roleId)||0)+1)}return out},[assignments]);
 const assignmentFor=(roleId,personUid)=>assignments.some(item=>item.roleId===roleId&&item.assignedToUid===personUid&&activeOn(item));
 const assignableReleases=releases.filter(item=>item.status==="RELEASED_TO_ADMINISTRATOR"&&!RESERVED_ROLE_IDS.has(item.roleId));
 const activeMine=assignments.filter(item=>activeOn(item));

 // @role-capability job-description-amendment
 async function releaseRole(role){
  if(!isExecutiveDirector||!uid)return;
  setBusy(true);setError("");setMessage("");
  try{
   const ref=doc(db,RELEASES,role.id);
   await runTransaction(db,async tx=>{
    const snap=await tx.get(ref),current=snap.exists()?snap.data():null,version=Number(current?.version||0)+1;
    tx.set(ref,{roleId:role.id,roleTitle:role.title,roleSnapshot:role,version,status:"RELEASED_TO_ADMINISTRATOR",releasedByUid:uid,releasedByCapacity:"Executive Director",releasedAt:serverTimestamp(),updatedAt:serverTimestamp(),permissionsActivated:false,assignmentRequiresBoardResolution:false,appointmentAuthority:"Executive Director",recordOrigin:"ACTUAL"});
   });
   setMessage("Job description released to the Administrator.");await load();
  }catch(e){setError(e?.message||"The job description could not be released.")}
  finally{setBusy(false)}
 }

 async function assignRole(release){
  if(!isAdmin||!uid)return;
  const personUid=clean(selectedPerson[release.roleId]),person=identities.find(row=>row.uid===personUid);
  if(!person||person.uid===uid){setError("Select a different active employee or Secretariat delegate.");return}
  if(!effectiveFrom||(reviewBy&&reviewBy<effectiveFrom)){setError("Review/expiry date must be on or after the effective date.");return}
  if(assignmentFor(release.roleId,personUid)){setError("This person already has an active assignment for this role.");return}
  setBusy(true);setError("");setMessage("");
  try{
   const releaseRef=doc(db,RELEASES,release.roleId),personRef=doc(db,person.sourceCollection,person.id),assignmentRef=doc(collection(db,ASSIGNMENTS));
   await runTransaction(db,async tx=>{
    const [releaseSnap,personSnap]=await Promise.all([tx.get(releaseRef),tx.get(personRef)]);
    if(!releaseSnap.exists()||releaseSnap.data().status!=="RELEASED_TO_ADMINISTRATOR")throw new Error("The Executive Director's released job description is no longer available.");
    if(!personSnap.exists()||!activeRecord(personSnap.data()))throw new Error("The selected person is no longer active in the register.");
    const source=releaseSnap.data(),profile=personSnap.data();
    if(source.roleId!==release.roleId||source.roleSnapshot?.id!==release.roleId||RESERVED_ROLE_IDS.has(source.roleId))throw new Error("This role is not eligible for Secretariat administrative assignment.");
    const current=Array.isArray(profile.assignedRoleEntries)?profile.assignedRoleEntries:[];
    if(current.some(entry=>entry.roleId===release.roleId&&activeOn(entry)))throw new Error("The employee register already contains an active assignment for this role.");
    const assignment={id:assignmentRef.id,roleId:source.roleId,roleTitle:source.roleTitle,roleSnapshot:source.roleSnapshot,sourceReleaseId:releaseRef.id,sourceReleaseVersion:source.version,assignedToUid:personUid,assignedToName:displayName(profile),assignedToEmail:clean(profile.email),subjectRecordId:person.id,sourceRecordId:person.id,sourceCollection:person.sourceCollection,assignmentType:"SECRETARIAT_ADMINISTRATIVE_ROLE",status:"ACTIVE",assignedByUid:uid,assignedByCapacity:"Administrator",effectiveFrom,reviewBy:reviewBy||"",createdAt:serverTimestamp(),updatedAt:serverTimestamp(),permissionsActivated:false,grantedClaims:[],recordOrigin:"ACTUAL"};
    const projection={assignmentId:assignmentRef.id,roleId:source.roleId,roleTitle:source.roleTitle,roleSnapshot:source.roleSnapshot,assignmentType:assignment.assignmentType,status:"ACTIVE",effectiveFrom,reviewBy:reviewBy||"",assignedByUid:uid,sourceCollection:person.sourceCollection,sourceRecordId:person.id,permissionsActivated:false};
    tx.set(assignmentRef,assignment);
    tx.update(personRef,{assignedRoleEntries:[...current,projection],updatedAt:serverTimestamp(),roleAssignmentsUpdatedByUid:uid});
   });
   setSelectedPerson(current=>({...current,[release.roleId]:""}));setMessage("Role assignment recorded and linked to the personnel register.");await load();
  }catch(e){setError(e?.message||"The role assignment was rejected.")}
  finally{setBusy(false)}
 }

 async function endAssignment(item){
  if(!isAdmin||!uid)return;
  setBusy(true);setError("");setMessage("");
  try{
   const assignmentRef=doc(db,ASSIGNMENTS,item.id),personRef=doc(db,item.sourceCollection,item.subjectRecordId);
   await runTransaction(db,async tx=>{
    const [assignmentSnap,personSnap]=await Promise.all([tx.get(assignmentRef),tx.get(personRef)]);
    if(!assignmentSnap.exists()||assignmentSnap.data().status!=="ACTIVE")throw new Error("The assignment is no longer active.");
    const profile=personSnap.exists()?personSnap.data():null,entries=Array.isArray(profile?.assignedRoleEntries)?profile.assignedRoleEntries:[];
    tx.update(assignmentRef,{status:"ENDED",endedByUid:uid,endedAt:serverTimestamp(),updatedAt:serverTimestamp()});
    if(profile)tx.update(personRef,{assignedRoleEntries:entries.map(entry=>entry.assignmentId===item.id?{...entry,status:"ENDED",endedByUid:uid}:entry),updatedAt:serverTimestamp(),roleAssignmentsUpdatedByUid:uid});
   });
   setMessage("Role assignment ended. The historical record was retained.");await load();
  }catch(e){setError(e?.message||"The role assignment could not be ended.")}
  finally{setBusy(false)}
 }

 return <main className="roles-assignment-shell" aria-label="Roles Assignment Portal" data-testid="roles-assignment-portal">
  <header className="ra-hero"><p className="ra-eyebrow">IRPA SECRETARIAT · ROLE ADMINISTRATION</p><h1>Roles Assignment Portal</h1><p>Version-controlled job descriptions, Secretariat assignments and assignment history.</p><div className="ra-guardrail"><strong>Authority boundary:</strong> The Executive Director is IRPA's employer. Administrative role assignment is separate from employment appointment and does not create approval, finance, procurement, signature, bank or Firebase-claim authority. Secretariat assignments do not require a Board resolution.</div></header>
  {error&&<div className="ra-message ra-error" role="alert">{error}</div>}{message&&<div className="ra-message" role="status">{message}</div>}
  {loading?<p role="status">Loading role assignment records…</p>:<>
   {isExecutiveDirector&&<section className="ra-panel"><div className="ra-panel-heading"><div><h2>Executive Director — Job description release</h2><p>Release approved job descriptions to the Administrator. Employment appointments remain a separate ED action.</p></div><Status>EMPLOYER / RELEASE AUTHORITY</Status></div><div className="ra-grid">{roles.map(role=><RoleCard key={role.id} role={role} release={releaseByRole.get(role.id)} assignedCount={assignmentsByRole.get(role.id)||0} onRelease={releaseRole} busy={busy}/>)}</div></section>}
   {isAdmin&&<section className="ra-panel"><div className="ra-panel-heading"><div><h2>Administrator — Approved role assignment queue</h2><p>Assign a released Secretariat role to an active employee or delegate. The approved job description is read-only here.</p></div><Status>ASSIGNMENT AUTHORITY</Status></div>{assignableReleases.length===0?<p className="ra-muted">No job descriptions have been released for assignment.</p>:<div className="ra-grid">{assignableReleases.map(release=><article className="ra-card" key={release.roleId}><div className="ra-card-heading"><div><strong>{release.roleTitle}</strong><p>{release.roleSnapshot?.directorate} · {release.roleSnapshot?.department}</p></div><Status>RELEASED · v{release.version}</Status></div><p>{release.roleSnapshot?.purpose}</p><div className="ra-fields"><label>Assign to active employee / delegate<select value={selectedPerson[release.roleId]||""} onChange={e=>setSelectedPerson(old=>({...old,[release.roleId]:e.target.value}))}><option value="">Select employee / delegate</option>{identities.filter(person=>!assignmentFor(release.roleId,person.uid)).map(person=><option key={person.uid} value={person.uid}>{displayName(person)} · {person.sourceKind}</option>)}</select></label><label>Effective from<input type="date" value={effectiveFrom} onChange={e=>setEffectiveFrom(e.target.value)}/></label><label>Review / expiry date (optional)<input type="date" value={reviewBy} min={effectiveFrom} onChange={e=>setReviewBy(e.target.value)}/></label></div><p className="ra-muted">No employment appointment or Board-resolution reference is requested. Duties and authority limits cannot be changed here.</p><button type="button" disabled={busy||!selectedPerson[release.roleId]} onClick={()=>assignRole(release)}>Assign approved role</button></article>)}</div>}</section>}
   {(isAdmin||isExecutiveDirector)&&<section className="ra-panel"><div className="ra-panel-heading"><div><h2>Assignment register</h2><p>Current and ended assignments, with the responsible Administrator and effective dates.</p></div></div>{assignments.length===0?<p>No assignment records.</p>:<div className="ra-assignment-list">{[...assignments].sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).map(item=><article className="ra-card ra-assignment-row" key={item.id}><div><strong>{item.roleTitle}</strong><p>{item.assignedToName} · {item.assignedToUid}</p><small>{item.effectiveFrom} to {item.reviewBy||"No expiry"}</small></div><Status>{item.status}</Status>{isAdmin&&item.status==="ACTIVE"&&<button type="button" className="ra-secondary" disabled={busy} onClick={()=>endAssignment(item)}>End assignment</button>}</article>)}</div>}</section>}
   {isAdmin&&<PortalsControlUnit user={user} isAdmin={isAdmin}/>}
   {!canView&&!isAdmin&&<section className="ra-panel"><div className="ra-panel-heading"><div><h2>My assigned roles</h2><p>Only assignments linked to your authenticated account are shown.</p></div><Status>PERSONNEL RECORD</Status></div>{activeMine.length===0?<p>No active role assignments are linked to this account.</p>:activeMine.map(item=><article className="ra-card" key={item.id}><div className="ra-card-heading"><div><strong>{item.roleTitle}</strong><p>{item.roleSnapshot?.directorate} · {item.roleSnapshot?.department}</p></div><Status>{item.status}</Status></div><p>{item.roleSnapshot?.purpose}</p><h3>Key duties</h3><ul>{(item.roleSnapshot?.keyDuties||[]).map((d,i)=><li key={i}>{d}</li>)}</ul><p><strong>Reporting line:</strong> {item.roleSnapshot?.reportingLine||"As stated in the approved role description."}</p><p><strong>Effective:</strong> {item.effectiveFrom} · <strong>Review:</strong> {item.reviewBy||"Not set"}</p></article>)}</section>}
  </>}
 </main>;
}
