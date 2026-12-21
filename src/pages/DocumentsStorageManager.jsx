import React,{useEffect,useMemo,useState}from"react";
import{deleteDocumentsStorageItems,listDocumentsStorage,previewDocumentsStorageDeletion}from"../firebase/documentLifecycle";

const formatBytes=value=>{
 const number=Number(value||0);if(!Number.isFinite(number)||number<0)return"—";
 if(number<1024)return number+" B";
 const units=["KB","MB","GB","TB"];let size=number/1024,index=0;
 while(size>=1024&&index<units.length-1){size/=1024;index++;}
 return size.toFixed(2)+" "+units[index];
};
const formatDate=value=>{if(!value)return"—";const date=new Date(value);return Number.isNaN(date.getTime())?"—":date.toLocaleDateString();};
const keyOf=item=>item.documentId+":"+item.fileId;

export default function DocumentsStorageManager({onBack}){
 const[items,setItems]=useState([]),[quota,setQuota]=useState(null),[duplicates,setDuplicates]=useState([]);
 const[selected,setSelected]=useState({}),[keepSelections,setKeepSelections]=useState({});
 const[reason,setReason]=useState(""),[preview,setPreview]=useState(null),[modalOpen,setModalOpen]=useState(false);
 const[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const selectedItems=useMemo(()=>Object.values(selected),[selected]);
 async function load(){
  setBusy(true);setError("");
  try{const result=await listDocumentsStorage();setItems(result.items||[]);setQuota(result.driveQuota||null);setDuplicates(result.duplicateGroups||[]);}
  catch(e){setError(e.message||"Unable to load your Documents Portal storage register.");}
  finally{setBusy(false);}
 }
 useEffect(()=>{load();},[]);
 function toggle(item,checked){
  setSelected(current=>{const next={...current};if(checked)next[item.key]={documentId:item.documentId,fileId:item.fileId};else delete next[item.key];return next;});
 }
 function setItemAuthorization(item,value){
  setSelected(current=>({...current,[item.key]:{...(current[item.key]||{documentId:item.documentId,fileId:item.fileId}),authorizationWorkflowId:value}}));
 }
 function chooseKeep(group,value){setKeepSelections(current=>({...current,[group.id]:value}));}
 function selectDuplicateCopies(group){
  const keep=group.items.find(item=>keyOf(item)===keepSelections[group.id]);
  if(!keep){setError("Choose the one copy to retain before selecting duplicate copies.");return;}
  setSelected(current=>{
   const next={...current};
   for(const item of group.items){if(keyOf(item)===keepSelections[group.id])continue;next[keyOf(item)]={documentId:item.documentId,fileId:item.fileId,keepDocumentId:keep.documentId,keepFileId:keep.fileId};}
   return next;
  });
  setError("");
 }
 async function prepareDeletion(){
  if(selectedItems.length!==1)return setError("Select exactly one verified Drive file. Bulk deletion is disabled.");
  if(!reason.trim())return setError("Enter the reason for disposal.");
  setBusy(true);setError("");setMessage("");
  try{
   const result=await previewDocumentsStorageDeletion({items:selectedItems,reason});
   setPreview(result);setModalOpen(true);
  }catch(e){setError(e.message||"The selected documents could not be checked for deletion.");}
  finally{setBusy(false);}
 }
 async function confirmDeletion(){
  if(selectedItems.length!==1||preview?.eligible?.length!==1||preview.eligible[0].documentId!==selectedItems[0].documentId||preview.eligible[0].fileId!==selectedItems[0].fileId){setError("The selected document no longer matches the reviewed deletion. Cancel and review the single document again.");return;}
  setBusy(true);setError("");setMessage("");
  try{
   const result=await deleteDocumentsStorageItems({items:preview.eligible,reason});
   const succeeded=(result.results||[]).filter(row=>row.deleted);
   const failed=(result.results||[]).filter(row=>!row.deleted||row.metadataReconciled===false);
   setMessage(succeeded.length+" Drive file(s) permanently deleted; "+formatBytes(result.freedBytes||0)+" released. "+(failed.length?failed.length+" item(s) require review.":"All metadata and audit updates reconciled."));
   setSelected({});setPreview(null);setModalOpen(false);await load();
  }catch(e){setError(e.message||"The permanent deletion request failed.");}
  finally{setBusy(false);}
 }
 const percent=quota?.available&&quota.total>0?Math.min(100,Math.round(quota.used/quota.total*100)):0;
 return <section className="panel documents-storage-manager" aria-label="Manage Documents Portal storage">
  <div className="panel-header" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><span className="eyebrow">DOCUMENTS PORTAL · PROFILE STORAGE</span><h2>Manage storage</h2><p className="panel-description">Review the files owned by your profile. Protected records remain blocked; non-TRIAL disposal requires the existing ED authorisation workflow and a prior DIO signature.</p><small>For each non-TRIAL file, use Authorization & Approvals: Asset / Property → Action Requested: Disposal. Assign the DIO as reviewer and the ED as approver; attach the separate authorisation document signed by the DIO before ED approval; link the target document in the workflow and include its exact ID and reference in the Asset / Property description.</small></div>
   <button type="button" className="secondary-button" onClick={onBack}>Back to Documents</button>
  </div>
  <div className="dashboard-grid" style={{marginBottom:14}}>
   <div className="stat-card"><span>Drive storage used</span><strong>{quota?.available?formatBytes(quota.used):"Not available"}</strong><small>{quota?.available?formatBytes(quota.total)+" total quota":"Current Drive authorization does not expose quota details."}</small></div>
   <div className="stat-card"><span>Files in this profile</span><strong>{items.length}</strong><small>{formatBytes(items.reduce((sum,item)=>sum+Number(item.size||0),0))} represented in the register</small></div>
   <div className="stat-card"><span>Selected Drive files</span><strong>{selectedItems.length}</strong><small>{formatBytes(selectedItems.reduce((sum,item)=>sum+Number(items.find(row=>row.documentId===item.documentId&&row.fileId===item.fileId)?.size||0),0))} selected</small></div>
  </div>
  {quota?.available&&<div style={{marginBottom:18}}><div style={{display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:5}}><span>Google Drive quota</span><strong>{percent}% used</strong></div><div style={{height:10,borderRadius:999,background:"var(--border)",overflow:"hidden"}}><div style={{height:"100%",width:percent+"%",background:"var(--accent)",borderRadius:999}}/></div></div>}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  <div className="panel-header" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
   <div><h3>My stored documents</h3><small>Only files whose registered owner is your authenticated profile are shown.</small></div>
   <div className="form-actions"><button type="button" className="secondary-button" onClick={load} disabled={busy}>Refresh</button></div>
  </div>
  <div className="table-wrapper" style={{overflowX:"auto"}}>
   <table><thead><tr><th>Select</th><th>Document</th><th>Size</th><th>Date</th><th>Type</th><th>Status</th><th>Storage / eligibility</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.key}>
     <td><input type="checkbox" aria-label={"Select "+item.title} checked={Boolean(selected[item.key])} disabled={item.provider!=="drive"||!item.verified||item.alreadyDeleted||busy} onChange={event=>toggle(item,event.target.checked)}/></td>
     <td><strong>{item.title}</strong><small style={{display:"block"}}>{item.fileName||item.fileId||"No Drive file"}</small></td>
     <td>{formatBytes(item.size)}</td><td>{formatDate(item.documentDate||item.createdAt)}</td><td>{item.documentType}</td><td>{item.status}</td>
     <td><span>{item.provider==="drive"?(item.alreadyDeleted?"Permanently deleted":item.trashed?"In Trash — permanent purge available":item.verified?"Drive file verified":"Not verified"):item.provider}</span><small style={{display:"block",maxWidth:260,whiteSpace:"normal"}}>{item.blockReason||item.policyReason||(!item.isTrial?"ED/DIO authorisation required unless a protected-record rule blocks disposal.":"Explicit TRIAL/test record.")}</small>
      {selected[item.key]&&!item.isTrial&&<input aria-label={"ED authorisation workflow ID for "+item.title} placeholder="ED authorisation workflow ID" value={selected[item.key].authorizationWorkflowId||""} onChange={event=>setItemAuthorization(item,event.target.value)} style={{marginTop:6,width:"100%"}}/>}
     </td>
    </tr>)}
    {!items.length&&<tr><td colSpan="7">{busy?"Loading storage register…":"No documents are currently stored in this profile."}</td></tr>}</tbody>
   </table>
  </div>
  <section style={{marginTop:20}}>
   <div className="panel-header"><div><h3>Duplicate finder</h3><small>SHA-256 matches are exact candidates. Equal-size matches are provisional until the Worker verifies the file hashes.</small></div></div>
   {!duplicates.length?<p className="muted">No duplicate candidates were found in the current profile register.</p>:duplicates.map(group=><div key={group.id} style={{border:"1px solid var(--border)",borderRadius:10,padding:12,marginBottom:10}}>
    <strong>{group.matchType==="SHA256"?"Verified SHA-256 duplicate group":"Same-size candidate group"}</strong><small style={{display:"block",marginTop:4}}>{group.items.length} files · {formatBytes(group.size)} each · {group.verified?"matching stored SHA-256":"hash verification required before deletion"}</small>
    <div className="form-grid" style={{marginTop:8}}><div className="form-field form-field-wide"><label>Keep this copy</label><select value={keepSelections[group.id]||""} onChange={event=>chooseKeep(group,event.target.value)}><option value="">Choose one copy to retain</option>{group.items.map(item=><option key={keyOf(item)} value={keyOf(item)}>{item.title} · {item.fileId}</option>)}</select></div></div>
    <button type="button" className="secondary-button" onClick={()=>selectDuplicateCopies(group)} disabled={busy||!keepSelections[group.id]}>Select the other copies for cleanup</button>
   </div>)}
  </section>
  <section style={{marginTop:20,borderTop:"1px solid var(--border)",paddingTop:16}}>
   <h3>Disposal request</h3>
   <div className="form-grid"><div className="form-field form-field-wide"><label>Reason for disposal</label><textarea rows="3" value={reason} onChange={event=>setReason(event.target.value)} placeholder="Explain why these files should be permanently removed." /></div></div>
   <div className="form-actions"><button type="button" onClick={prepareDeletion} disabled={busy||selectedItems.length!==1||!reason.trim()}>{busy?"Checking…":"Review selected deletion"}</button><small>{selectedItems.length} selected · {formatBytes(selectedItems.reduce((sum,item)=>sum+Number(items.find(row=>row.documentId===item.documentId&&row.fileId===item.fileId)?.size||0),0))}</small></div>
  </section>
  {modalOpen&&preview&&<div role="presentation" style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(0,0,0,.65)",display:"grid",placeItems:"center",padding:16}}>
   <section role="dialog" aria-modal="true" aria-labelledby="storage-delete-title" className="panel" style={{width:"min(640px,100%)",maxHeight:"85vh",overflowY:"auto",boxShadow:"0 20px 60px rgba(0,0,0,.35)"}}>
    <h2 id="storage-delete-title">Confirm permanent deletion</h2>
    <p>Only this explicitly selected file will be affected:</p><p><strong>{preview.eligible?.[0]?.title||"Selected document"}</strong><br/><small>Document ID: {preview.eligible?.[0]?.documentId} · Drive file ID: {preview.eligible?.[0]?.fileId}</small></p><p><strong>{preview.count} file</strong> selected · <strong>{formatBytes(preview.totalBytes)}</strong>.</p>
    <p style={{fontWeight:800}}>This cannot be undone. The Worker will use Google Drive files.delete and verify that each file is absent from Drive, including Trash, before tombstoning its metadata.</p>
    {preview.blocked?.length>0&&<div className="error-message"><strong>{preview.blocked.length} blocked item(s)</strong><ul>{preview.blocked.map((item,index)=><li key={index}>{item.selection?.documentId||"Document"}: {item.reason}</li>)}</ul></div>}
    <div className="form-actions"><button type="button" className="secondary-button" onClick={()=>setModalOpen(false)} disabled={busy}>Cancel</button><button type="button" onClick={confirmDeletion} disabled={busy||selectedItems.length!==1||preview.eligible?.length!==1||preview.eligible[0].documentId!==selectedItems[0]?.documentId||preview.eligible[0].fileId!==selectedItems[0]?.fileId}>{busy?"Deleting…":"Permanently delete this selected file"}</button></div>
   </section>
  </div>}
 </section>;
}
