import React,{useEffect,useMemo,useState}from"react";
import{auth}from"../firebase/config";
import{getAuthorizationWorkflows}from"../firebase/authorizationWorkflow";

const stageOf=row=>String(row?.status||row?.workflowStage||"Unknown");
const dateOf=row=>String(row?.updatedAt||row?.createdAt||"");

export default function ApprovalPortalDashboard(){
 const[rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let live=true;(async()=>{try{const records=await getAuthorizationWorkflows();const uid=String(auth.currentUser?.uid||"");const assigned=records.filter(row=>[row.reviewerUid,row.approverUid,row.implementerUid,row.assignedReviewerUid,row.assignedApproverUid].some(value=>String(value||"")===uid)&&String(row.requestedByUid||"")!==uid);if(live)setRows(assigned.sort((a,b)=>dateOf(b).localeCompare(dateOf(a))))}catch(e){if(live)setError(e?.message||"Unable to load your authorization inbox.")}finally{if(live)setLoading(false)}})();return()=>{live=false}},[]);
 const pending=useMemo(()=>rows.filter(row=>["submitted","under review","pending","returned"].includes(stageOf(row).toLowerCase())),[rows]);
 return <section className="panel approval-portal-dashboard" aria-label="My authorization inbox">
  <header><h2>My authorization inbox</h2><p>Requests assigned to your active authority for review, approval or implementation. The requester is excluded from their own decision inbox.</p></header>
  <div className="approval-count-grid"><article className="card"><strong>{pending.length}</strong><span>Pending action</span></article><article className="card"><strong>{rows.length-pending.length}</strong><span>Other assigned records</span></article></div>
  {loading&&<p role="status">Loading your assigned authorization tasks…</p>}
  {error&&<div className="auth-message" role="alert">{error}</div>}
  <div className="table-responsive"><table><thead><tr><th>Reference</th><th>Request</th><th>Stage</th><th>Action assigned</th><th>Updated</th></tr></thead><tbody>
   {pending.map((row,index)=>{const uid=String(auth.currentUser?.uid||"");const assignment=row.reviewerUid===uid?"Review":row.approverUid===uid?"Approval":row.implementerUid===uid?"Implementation":"Assigned action";return <tr key={row.id||row.reference||index}><td>{row.reference||"—"}</td><td>{row.title||row.requestCategory||"Organisational request"}</td><td>{stageOf(row)}</td><td>{assignment}</td><td>{dateOf(row)||"—"}</td></tr>})}
   {!loading&&!error&&!pending.length&&<tr><td colSpan="5">No pending authorization tasks are assigned to your active authority.</td></tr>}
  </tbody></table></div>
 </section>;
}
