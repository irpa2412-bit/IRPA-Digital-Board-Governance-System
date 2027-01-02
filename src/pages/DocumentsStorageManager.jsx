import React,{useEffect,useState}from"react";
import{listDocumentsStorage,previewDocumentsStorageDeletion,deleteDocumentsStorageItems}from"../firebase/documentLifecycle";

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
 const[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const[selectedKeys,setSelectedKeys]=useState([]),[retainedCopies,setRetainedCopies]=useState({}),[reason,setReason]=useState(""),[authorizationWorkflowId,setAuthorizationWorkflowId]=useState(""),[preview,setPreview]=useState(null),[deleteBusy,setDeleteBusy]=useState(false);
 async function load(){
  setBusy(true);setError("");
  try{const result=await listDocumentsStorage();setItems(result.items||[]);setQuota(result.driveQuota||null);setDuplicates(result.duplicateGroups||[]);}
  catch(e){setError(e.message||"Unable to load your Documents Portal storage register.");}
  finally{setBusy(false);}
 }
 useEffect(()=>{load();},[]);
 const percent=quota?.available&&quota.total>0?Math.min(100,Math.round(quota.used/quota.total*100)):0;
 const selectedItems=items.filter(item=>selectedKeys.includes(item.key));
 const selectedBytes=selectedItems.reduce((sum,item)=>sum+Number(item.size||0),0);
 const deletionPayload=selectedItems.map(item=>{const keep=retainedCopies[item.key];if(!keep)return{documentId:item.documentId,fileId:item.fileId};const[keepDocumentId,keepFileId]=keep.split("|");return{documentId:item.documentId,fileId:item.fileId,keepDocumentId,keepFileId};});
 const toggleSelected=(key,checked)=>{setSelectedKeys(current=>checked?[...new Set([...current,key])]:current.filter(value=>value!==key));setPreview(null);};
 const keepOptions=item=>duplicates.filter(group=>group.matchType==="SHA256"&&group.verified&&group.items.some(row=>row.documentId===item.documentId&&row.fileId===item.fileId)).flatMap(group=>group.items.filter(row=>row.documentId!==item.documentId||row.fileId!==item.fileId));
 async function reviewDeletion(){setError("");setMessage("");if(!reason.trim()){setError("Enter a disposal reason before reviewing deletion.");return;}setDeleteBusy(true);try{const result=await previewDocumentsStorageDeletion({items:deletionPayload,reason,authorizationWorkflowId});setPreview(result);}catch(e){setError(e.message||"Unable to validate the selected documents.");}finally{setDeleteBusy(false);}}
 async function confirmDeletion(){if(!preview?.canDelete)return;const count=preview.totalCount||0,size=formatBytes(preview.totalBytes||0);if(!window.confirm("PERMANENTLY DELETE "+count+" Drive file(s) and free approximately "+size+"? This cannot be undone. Institutional records linked to approvals, Finance, or real meetings remain blocked."))return;setDeleteBusy(true);setError("");setMessage("");try{const result=await deleteDocumentsStorageItems({items:deletionPayload,reason,authorizationWorkflowId,confirmation:"DELETE PERMANENTLY"});setMessage("Permanently deleted "+(result.deletedCount||0)+" file(s); "+formatBytes(result.totalBytesFreed||0)+" freed. "+(result.failedCount?result.failedCount+" item(s) require review.":""));setSelectedKeys([]);setRetainedCopies({});setPreview(null);await load();}catch(e){setError(e.message||"Permanent Drive deletion failed.");}finally{setDeleteBusy(false);}}
 return <section className="panel documents-storage-manager" aria-label="Review Documents Portal storage">
  <div className="panel-header" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><span className="eyebrow">DOCUMENTS PORTAL · PROFILE STORAGE</span><h2>Manage storage</h2><p className="panel-description">Review and manage Google Drive files owned by your profile. Institutional retention, approval, Finance, meeting and audit safeguards are enforced by the Gateway before any permanent deletion.</p><small>Permanent deletion is irreversible. Blocked records remain in the register.</small></div>
   <div style={{display:"flex",gap:8}}><button type="button" className="secondary-button" onClick={load} disabled={busy}>Refresh</button><button type="button" className="secondary-button" onClick={onBack}>Back to Documents</button></div>
  </div>
  <div className="dashboard-grid" style={{marginBottom:14}}>
   <div className="stat-card"><span>Drive storage used</span><strong>{quota?.available?formatBytes(quota.used):"Not available"}</strong><small>{quota?.available?formatBytes(quota.total)+" total quota":"Current Drive authorization does not expose quota details."}</small></div>
   <div className="stat-card"><span>Files in this profile</span><strong>{items.length}</strong><small>{formatBytes(items.reduce((sum,item)=>sum+Number(item.size||0),0))} represented in the register</small></div>
   <div className="stat-card"><span>Selected files</span><strong>{selectedItems.length}</strong><small>{formatBytes(selectedBytes)} selected for review</small></div>
  </div>
  {quota?.available&&<div style={{marginBottom:18}}><div style={{display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:5}}><span>Google Drive quota</span><strong>{percent}% used</strong></div><div style={{height:10,borderRadius:999,background:"var(--border)",overflow:"hidden"}}><div style={{height:"100%",width:percent+"%",background:"var(--accent)",borderRadius:999}}/></div></div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
  <div className="panel-header"><div><h3>My stored documents</h3><small>Only files whose registered owner is your authenticated profile are shown.</small></div></div>
  <div className="table-wrapper" style={{overflowX:"auto"}}>
   <table><thead><tr><th><input type="checkbox" aria-label="Select all listed files" checked={items.filter(item=>item.provider==="drive"&&item.fileId&&!item.alreadyDeleted).length>0&&selectedKeys.length===items.filter(item=>item.provider==="drive"&&item.fileId&&!item.alreadyDeleted).length} onChange={event=>{setSelectedKeys(event.target.checked?items.filter(item=>item.provider==="drive"&&item.fileId&&!item.alreadyDeleted).map(item=>item.key):[]);setPreview(null);}}/></th><th>Document</th><th>Size</th><th>Date</th><th>Type</th><th>Status</th><th>Storage verification</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.key}>
     <td><input type="checkbox" aria-label={"Select "+item.title} checked={selectedKeys.includes(item.key)} onChange={event=>toggleSelected(item.key,event.target.checked)} disabled={item.provider!=="drive"||!item.fileId||item.alreadyDeleted}/></td><td><strong>{item.title}</strong><small style={{display:"block"}}>{item.fileName||item.fileId||"No Drive file"}</small>{!item.isTrial&&item.policyReason?.includes("identical copy")&&<label style={{display:"block",marginTop:6}}>Retain identical copy<select value={retainedCopies[item.key]||""} onChange={event=>setRetainedCopies(current=>({...current,[item.key]:event.target.value}))}><option value="">Select a verified SHA-256 copy</option>{keepOptions(item).map(row=><option key={row.documentId+"|"+row.fileId} value={row.documentId+"|"+row.fileId}>{row.title} · {row.fileId}</option>)}</select></label>}</td>
     <td>{formatBytes(item.size)}</td><td>{formatDate(item.documentDate||item.createdAt)}</td><td>{item.documentType}</td><td>{item.status}</td>
     <td><span>{item.provider==="drive"?(item.alreadyDeleted?"Previously deleted":item.trashed?"In Trash":item.verified?"Drive file verified":"Not verified"):item.provider}</span><small style={{display:"block",maxWidth:260,whiteSpace:"normal"}}>{item.blockReason||item.policyReason||"Read-only inventory."}</small></td>
    </tr>)}
    {!items.length&&<tr><td colSpan="7">{busy?"Loading storage register…":"No documents are currently stored in this profile."}</td></tr>}</tbody>
   </table>
  </div>
    <section className="panel" style={{marginTop:18,border:"1px solid var(--border)"}}>
   <div className="panel-header"><div><h3>Permanent Drive deletion</h3><small>Only your own verified Drive files can be submitted. TRIAL/test files may be deleted directly; all non-TRIAL files require the existing ED approval workflow and a separate DIO-signed authorisation document.</small></div></div>
   <label style={{display:"block",marginBottom:10}}>Disposal reason<textarea value={reason} onChange={event=>{setReason(event.target.value);setPreview(null);}} rows={2} maxLength={1000} placeholder="Explain why this personal file should be permanently removed."/></label>
   {selectedItems.some(item=>!item.isTrial)&&<label style={{display:"block",marginBottom:10}}>Approved ED authorisation workflow ID<input value={authorizationWorkflowId} onChange={event=>{setAuthorizationWorkflowId(event.target.value);setPreview(null);}} placeholder="Existing Authorization & Approvals workflow ID"/></label>}
   <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><strong>{selectedItems.length} selected · {formatBytes(selectedBytes)}</strong><button type="button" onClick={reviewDeletion} disabled={deleteBusy||!selectedItems.length}>{deleteBusy?"Reviewing…":"Review selected for permanent deletion"}</button><button type="button" className="secondary-button" onClick={()=>{setSelectedKeys([]);setPreview(null);setReason("");setAuthorizationWorkflowId("");}} disabled={deleteBusy||!selectedItems.length}>Clear selection</button></div>
   {preview&&<div className="auth-message" role="status" style={{marginTop:12}}><strong>{preview.canDelete?"All selected files passed the policy review.":"Deletion blocked for one or more selected files."}</strong><p>{preview.totalCount||0} selected · {formatBytes(preview.totalBytes||0)} eligible size · {preview.blockedCount||0} blocked.</p>{(preview.items||[]).map(row=><div key={row.documentId+":"+row.fileId} style={{marginTop:6}}><strong>{row.fileName||row.documentId}:</strong> {row.allowed?"Eligible":row.reason}</div>)}{preview.canDelete&&<button type="button" style={{marginTop:12}} onClick={confirmDeletion} disabled={deleteBusy}>{deleteBusy?"Deleting…":"Permanently delete selected files"}</button>}</div>}
  </section>
<section style={{marginTop:20}}>
   <div className="panel-header"><div><h3>Duplicate finder</h3><small>Read-only candidates; no files can be selected or removed.</small></div></div>
   {!duplicates.length?<p className="muted">No duplicate candidates were found in the current profile register.</p>:duplicates.map(group=><div key={group.id} style={{border:"1px solid var(--border)",borderRadius:10,padding:12,marginBottom:10}}>
    <strong>{group.matchType==="SHA256"?"Verified SHA-256 duplicate group":"Same-size candidate group"}</strong><small style={{display:"block",marginTop:4}}>{group.items.length} files · {formatBytes(group.size)} each · {group.verified?"matching stored SHA-256":"hash verification required"}</small>
    <ul>{group.items.map(item=><li key={item.key}>{item.title||item.fileName||item.documentId} · {item.fileId}</li>)}</ul>
   </div>)}
  </section>
 </section>;
}
