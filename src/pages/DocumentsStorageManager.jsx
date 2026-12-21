import React,{useEffect,useState}from"react";
import{listDocumentsStorage}from"../firebase/documentLifecycle";

const formatBytes=value=>{
 const number=Number(value||0);if(!Number.isFinite(number)||number<0)return"—";
 if(number<1024)return number+" B";
 const units=["KB","MB","GB","TB"];let size=number/1024,index=0;
 while(size>=1024&&index<units.length-1){size/=1024;index++;}
 return size.toFixed(2)+" "+units[index];
};
const formatDate=value=>{if(!value)return"—";const date=new Date(value);return Number.isNaN(date.getTime())?"—":date.toLocaleDateString();};

export default function DocumentsStorageManager({onBack}){
 const[items,setItems]=useState([]),[quota,setQuota]=useState(null),[duplicates,setDuplicates]=useState([]);
 const[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function load(){
  setBusy(true);setError("");
  try{const result=await listDocumentsStorage();setItems(result.items||[]);setQuota(result.driveQuota||null);setDuplicates(result.duplicateGroups||[]);}
  catch(e){setError(e.message||"Unable to load your Documents Portal storage register.");}
  finally{setBusy(false);}
 }
 useEffect(()=>{load();},[]);
 const percent=quota?.available&&quota.total>0?Math.min(100,Math.round(quota.used/quota.total*100)):0;
 return <section className="panel documents-storage-manager" aria-label="Review Documents Portal storage">
  <div className="panel-header" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><span className="eyebrow">DOCUMENTS PORTAL · PROFILE STORAGE</span><h2>Manage storage</h2><p className="panel-description">Review files owned by your profile. All deletion and duplicate-cleanup actions are suspended while document recovery and selection safeguards are repaired.</p><small>No stored file, institutional record, or archive item can be deleted from this screen.</small></div>
   <div style={{display:"flex",gap:8}}><button type="button" className="secondary-button" onClick={load} disabled={busy}>Refresh</button><button type="button" className="secondary-button" onClick={onBack}>Back to Documents</button></div>
  </div>
  <div className="dashboard-grid" style={{marginBottom:14}}>
   <div className="stat-card"><span>Drive storage used</span><strong>{quota?.available?formatBytes(quota.used):"Not available"}</strong><small>{quota?.available?formatBytes(quota.total)+" total quota":"Current Drive authorization does not expose quota details."}</small></div>
   <div className="stat-card"><span>Files in this profile</span><strong>{items.length}</strong><small>{formatBytes(items.reduce((sum,item)=>sum+Number(item.size||0),0))} represented in the register</small></div>
   <div className="stat-card"><span>Deletion controls</span><strong>Disabled</strong><small>Read-only until recovery is verified.</small></div>
  </div>
  {quota?.available&&<div style={{marginBottom:18}}><div style={{display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:5}}><span>Google Drive quota</span><strong>{percent}% used</strong></div><div style={{height:10,borderRadius:999,background:"var(--border)",overflow:"hidden"}}><div style={{height:"100%",width:percent+"%",background:"var(--accent)",borderRadius:999}}/></div></div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  <div className="panel-header"><div><h3>My stored documents</h3><small>Only files whose registered owner is your authenticated profile are shown.</small></div></div>
  <div className="table-wrapper" style={{overflowX:"auto"}}>
   <table><thead><tr><th>Document</th><th>Size</th><th>Date</th><th>Type</th><th>Status</th><th>Storage verification</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.key}>
     <td><strong>{item.title}</strong><small style={{display:"block"}}>{item.fileName||item.fileId||"No Drive file"}</small></td>
     <td>{formatBytes(item.size)}</td><td>{formatDate(item.documentDate||item.createdAt)}</td><td>{item.documentType}</td><td>{item.status}</td>
     <td><span>{item.provider==="drive"?(item.alreadyDeleted?"Previously deleted":item.trashed?"In Trash":item.verified?"Drive file verified":"Not verified"):item.provider}</span><small style={{display:"block",maxWidth:260,whiteSpace:"normal"}}>{item.blockReason||item.policyReason||"Read-only inventory."}</small></td>
    </tr>)}
    {!items.length&&<tr><td colSpan="6">{busy?"Loading storage register…":"No documents are currently stored in this profile."}</td></tr>}</tbody>
   </table>
  </div>
  <section style={{marginTop:20}}>
   <div className="panel-header"><div><h3>Duplicate finder</h3><small>Read-only candidates; no files can be selected or removed.</small></div></div>
   {!duplicates.length?<p className="muted">No duplicate candidates were found in the current profile register.</p>:duplicates.map(group=><div key={group.id} style={{border:"1px solid var(--border)",borderRadius:10,padding:12,marginBottom:10}}>
    <strong>{group.matchType==="SHA256"?"Verified SHA-256 duplicate group":"Same-size candidate group"}</strong><small style={{display:"block",marginTop:4}}>{group.items.length} files · {formatBytes(group.size)} each · {group.verified?"matching stored SHA-256":"hash verification required"}</small>
    <ul>{group.items.map(item=><li key={item.key}>{item.title||item.fileName||item.documentId} · {item.fileId}</li>)}</ul>
   </div>)}
  </section>
 </section>;
}
