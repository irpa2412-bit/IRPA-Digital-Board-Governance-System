import React,{useEffect,useMemo,useState}from"react";
import{getRecords,COLLECTIONS}from"../firebase/data";

// Read-only aggregation of existing workflow collections. Decisions remain delegated
// to their existing origin-portal/server workflows until each migration slice lands.
const SOURCES=[
 {portal:"Documents",collection:COLLECTIONS.authorizationRequests},
 {portal:"Finance",collection:COLLECTIONS.financeApprovals},
 {portal:"Procurement",collection:COLLECTIONS.procurementRequests},
 {portal:"Meetings",collection:COLLECTIONS.decisions},
 {portal:"Signature",collection:COLLECTIONS.signatures},
 {portal:"Grants",collection:COLLECTIONS.researchInformationGrants}
];
const statusOf=row=>String(row?.status||row?.workflowStage||row?.approvalStatus||"Unknown");
const originOf=(row,fallback)=>String(row?.originPortal||row?.sourceModule||row?.portal||fallback);
export default function ApprovalPortalDashboard(){
 const[rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let live=true;(async()=>{try{const results=await Promise.all(SOURCES.map(async source=>({source,rows:await getRecords(source.collection).catch(()=>[])})));if(!live)return;setRows(results.flatMap(({source,rows})=>rows.map(row=>({...row,__source:source.portal,__collection:source.collection}))));}catch(e){if(live)setError(e?.message||"Unable to load approval records.");}finally{if(live)setLoading(false)}})();return()=>{live=false}},[]);
 const statuses=useMemo(()=>rows.reduce((a,r)=>{const key=statusOf(r);a[key]=(a[key]||0)+1;return a},{}),[rows]);
 const origins=useMemo(()=>rows.reduce((a,r)=>{const key=originOf(r,r.__source);a[key]=(a[key]||0)+1;return a},{}),[rows]);
 const ordered=useMemo(()=>[...rows].sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||""))),[rows]);
 return <section className="panel approval-portal-dashboard" aria-label="Authorisation and Approval dashboard">
  <header><h2>Authorisation and Approval</h2><p>Unified, read-only view of existing approval records. Actions continue to use their current origin workflows until each migration slice is released.</p></header>
  {loading&&<p role="status">Loading existing approval records…</p>}{error&&<p role="alert" className="error-message">{error}</p>}
  <h3>Records by status</h3><div className="approval-count-grid">{Object.entries(statuses).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=><article className="card" key={name}><strong>{count}</strong><span>{name}</span></article>)}</div>
  <h3>Records by origin portal</h3><div className="approval-count-grid">{Object.entries(origins).sort(([a],[b])=>a.localeCompare(b)).map(([name,count])=><article className="card" key={name}><strong>{count}</strong><span>{name}</span></article>)}</div>
  <h3>Existing approval records</h3><div className="table-responsive"><table><thead><tr><th>Reference</th><th>Origin</th><th>Type</th><th>Status</th><th>Updated</th></tr></thead><tbody>{ordered.map((r,i)=><tr key={r.id||r.uid||i}><td>{r.reference||r.documentReference||r.requestReference||r.id||"—"}</td><td>{originOf(r,r.__source)}</td><td>{r.documentType||r.type||r.requestCategory||r.title||r.__collection}</td><td>{statusOf(r)}</td><td>{r.updatedAt||r.createdAt||"—"}</td></tr>)}{!loading&&!ordered.length&&<tr><td colSpan="5">No existing approval records were returned.</td></tr>}</tbody></table></div>
 </section>
}
