import React,{useEffect,useMemo,useState}from"react";
import{getRecords,COLLECTIONS}from"../firebase/data";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import{auth}from"../firebase/config";
import{getAuthorizationWorkflows}from"../firebase/authorizationWorkflow";

const SOURCES=[
 {portal:"Authorisation & Approval",collection:"workflowActions"},
 {portal:"Documents",collection:COLLECTIONS.authorizationRequests},
 {portal:"Finance",collection:COLLECTIONS.financeApprovals},
 {portal:"Procurement",collection:COLLECTIONS.procurementRequests},
];
const statusOf=row=>String(row?.status||row?.workflowStage||row?.approvalStatus||"Unknown");
const originOf=(row,fallback)=>String(row?.originPortal||row?.sourceModule||row?.portal||fallback);
const statusGroup=value=>{
 const status=String(value||"").toLowerCase();
 if(status.includes("reject"))return"rejected";
 if(status.includes("return"))return"returned";
 if(status.includes("approv")||status==="complete"||status==="completed")return"approved";
 if(status.includes("pending")||status.includes("submit")||status.includes("review"))return"pending";
 return"other";
};
const dateOf=row=>String(row?.updatedAt||row?.createdAt||row?.timestamp||"");

export default function ApprovalPortalDashboard(){
 const[rows,setRows]=useState([]),[auditRows,setAuditRows]=useState([]),[delegations,setDelegations]=useState([]),[delegationHistory,setDelegationHistory]=useState([]);
 const[loading,setLoading]=useState(true),[errors,setErrors]=useState([]),[delegationError,setDelegationError]=useState(""),[statusFilter,setStatusFilter]=useState("all"),[historyRecord,setHistoryRecord]=useState("all");
 useEffect(()=>{
  let live=true;
  const read=async(label,collection)=>{
   try{return{label,rows:await getRecords(collection)}}
   catch(error){return{label,rows:[],error:error?.message||"Read unavailable"}}
  };
  const readSource=async source=>{
   if(source.portal!=="Authorisation & Approval")return read(source.portal,source.collection);
   try{return{label:source.portal,rows:await getAuthorizationWorkflows()}}
   catch(error){return{label:source.portal,rows:[],error:error?.message||"Read unavailable"}}
  };
  const readDelegationsThroughWorker=async()=>{
   try{
    const currentUser=auth.currentUser;
    if(!currentUser)throw new Error("Sign in with the active Executive Director authority to view delegation records.");
    const token=await currentUser.getIdToken();
    let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
    const response=await fetch(getGoogleDriveGatewayUrl()+"/api/admin-profile/approver-authorisations",{method:"GET",headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{})}});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||"Delegation register is restricted to the active Executive Director authority.");
    return{delegations:result.delegations||[],history:result.history||[]};
   }catch(error){return{delegations:[],history:[],error:error?.message||"Delegation register is unavailable under the current authority."}}
  };
  (async()=>{
   const [results,delegationResult]=await Promise.all([
    Promise.all([...SOURCES.map(readSource),read("Audit trail","audit")]),
    readDelegationsThroughWorker(),
   ]);
   if(!live)return;
   const failed=results.filter(item=>item.error).map(item=>item.label+": "+item.error);
   setErrors(failed);
   setRows(results.slice(0,SOURCES.length).flatMap(({label,rows})=>rows.filter(row=>label!=="Authorisation & Approval"||(row.workflowType==="Authorization"&&row.module==="Authorization & Approvals")).map(row=>({...row,__source:label,__collection:SOURCES.find(x=>x.portal===label)?.collection}))));
   setAuditRows(results[SOURCES.length].rows||[]);
   setDelegations(delegationResult.delegations||[]);
   setDelegationHistory(delegationResult.history||[]);
   setDelegationError(delegationResult.error||"");
   setLoading(false);
  })();
  return()=>{live=false};
 },[]);
 const counts=useMemo(()=>rows.reduce((result,row)=>{const group=statusGroup(statusOf(row));result[group]=(result[group]||0)+1;return result;},{pending:0,approved:0,rejected:0,returned:0,other:0}),[rows]);
 const origins=useMemo(()=>rows.reduce((result,row)=>{const key=originOf(row,row.__source);result[key]=(result[key]||0)+1;return result},{}),[rows]);
 const ordered=useMemo(()=>[...rows].sort((a,b)=>dateOf(b).localeCompare(dateOf(a))),[rows]);
 const visible=useMemo(()=>ordered.filter(row=>statusFilter==="all"||statusGroup(statusOf(row))===statusFilter),[ordered,statusFilter]);
 const selected=useMemo(()=>rows.find(row=>String(row.id||row.uid||row.reference)===historyRecord),[rows,historyRecord]);
 const auditForSelected=useMemo(()=>{
  if(historyRecord==="all")return [...auditRows].sort((a,b)=>dateOf(b).localeCompare(dateOf(a)));
  const id=String(selected?.id||selected?.uid||"");
  const reference=String(selected?.reference||selected?.documentReference||selected?.requestReference||"");
  return auditRows.filter(item=>String(item.recordId||item.documentId||item.requestId||"")===id||String(item.reference||item.documentReference||"")===reference).sort((a,b)=>dateOf(b).localeCompare(dateOf(a)));
 },[auditRows,historyRecord,selected]);
 const activeDelegations=useMemo(()=>delegations.filter(item=>String(item.status||"").toUpperCase()==="ACTIVE"&&String(item.grantType||"APPROVER").toUpperCase()==="APPROVER"),[delegations]);
 const recentAudit=useMemo(()=>[...delegationHistory].sort((a,b)=>dateOf(b).localeCompare(dateOf(a))),[delegationHistory]);
 return <section className="panel approval-portal-dashboard" aria-label="Authorisation and Approval dashboard">
  <header><h2>Authorisation and Approval</h2><p>Unified, read-only dashboard of central organisational authorisation requests, legacy source registers, audit history and ED-managed delegations. Operational request decisions must be recorded through the Authorisation & Approval workflow; legacy registers remain visible for reconciliation during migration.</p></header>
  {loading&&<p role="status">Loading existing approval records and history…</p>}
  {!!errors.length&&<div className="auth-message" role="status"><strong>Some existing registers were not readable under the current access rules.</strong><ul>{errors.map(item=><li key={item}>{item}</li>)}</ul></div>}
  <h3>Approval status</h3>
  <div className="approval-count-grid">
   {["pending","approved","rejected","returned","other"].map(group=><button type="button" className="card" key={group} aria-pressed={statusFilter===group} onClick={()=>setStatusFilter(statusFilter===group?"all":group)}><strong>{counts[group]||0}</strong><span>{group[0].toUpperCase()+group.slice(1)}</span></button>)}
  </div>
  <div className="form-field" style={{maxWidth:260,marginTop:12}}><label htmlFor="approval-status-filter">Filter records</label><select id="approval-status-filter" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="returned">Returned</option><option value="other">Other</option></select></div>
  <h3>Records by origin portal</h3><div className="approval-count-grid">{Object.entries(origins).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=><article className="card" key={name}><strong>{count}</strong><span>{name}</span></article>)}</div>
  <h3>Existing approval records</h3><div className="table-responsive"><table><thead><tr><th>Reference</th><th>Origin</th><th>Type</th><th>Status</th><th>Updated</th><th>History</th></tr></thead><tbody>
   {visible.map((row,index)=>{const id=String(row.id||row.uid||row.reference||index);return <tr key={id}><td>{row.reference||row.documentReference||row.requestReference||row.id||"—"}</td><td>{originOf(row,row.__source)}</td><td>{row.documentType||row.type||row.requestCategory||row.title||row.__collection}</td><td>{statusOf(row)}</td><td>{dateOf(row)||"—"}</td><td><button type="button" className="secondary-button" onClick={()=>setHistoryRecord(id)}>View history</button></td></tr>})}
   {!loading&&!visible.length&&<tr><td colSpan="6">No existing approval records match this filter.</td></tr>}
  </tbody></table></div>
  <h3>Audit trail</h3><div className="form-field" style={{maxWidth:360}}><label htmlFor="approval-history-record">Audit history scope</label><select id="approval-history-record" value={historyRecord} onChange={event=>setHistoryRecord(event.target.value)}><option value="all">All accessible audit events</option>{rows.map((row,index)=><option key={String(row.id||row.uid||index)} value={String(row.id||row.uid||row.reference||index)}>{row.reference||row.documentReference||row.requestReference||row.id||"Approval record "+(index+1)}</option>)}</select></div>
  <div className="table-responsive"><table><thead><tr><th>Event</th><th>Actor</th><th>Record</th><th>Time</th></tr></thead><tbody>{auditForSelected.slice(0,200).map((item,index)=><tr key={item.id||index}><td>{item.action||item.event||item.type||"Audit event"}</td><td>{item.actorUid||item.userUid||item.createdByUid||"—"}</td><td>{item.recordId||item.reference||item.collection||"—"}</td><td>{dateOf(item)||"—"}</td></tr>)}{!loading&&!auditForSelected.length&&<tr><td colSpan="4">No accessible audit events for this selection.</td></tr>}</tbody></table></div>
  <h3>Current ED delegations</h3>{delegationError&&<p className="muted" role="status">{delegationError}</p>}<div className="table-responsive"><table><thead><tr><th>Officer UID</th><th>Grant</th><th>Portal</th><th>Document scope</th><th>Effective period</th><th>Status</th></tr></thead><tbody>{activeDelegations.map((item,index)=><tr key={item.id||index}><td>{item.employeeUid||"—"}</td><td>{item.grantType||"APPROVER"}</td><td>{item.portal||"—"}</td><td>{(item.docTypes||[]).includes("*")?"All Documents":(item.docTypes||[]).join(", ")}</td><td>{String(item.effectiveFrom||"").slice(0,10)} – {String(item.effectiveTo||"").slice(0,10)}</td><td>{item.status}</td></tr>)}{!loading&&!activeDelegations.length&&<tr><td colSpan="6">No active delegations are visible under the current access rules.</td></tr>}</tbody></table></div>
  <h3>Delegation audit history</h3><div className="table-responsive"><table><thead><tr><th>Action</th><th>Executive Director</th><th>Officer</th><th>Portal</th><th>Time</th></tr></thead><tbody>{recentAudit.slice(0,100).map((item,index)=><tr key={item.id||index}><td>{item.action||"—"}</td><td>{item.edUid||"—"}</td><td>{item.approverUid||item.initiatorUid||"—"}</td><td>{item.portal||"—"}</td><td>{dateOf(item)||"—"}</td></tr>)}{!loading&&!recentAudit.length&&<tr><td colSpan="5">No delegation history is visible under the current access rules.</td></tr>}</tbody></table></div>
 </section>;
}
