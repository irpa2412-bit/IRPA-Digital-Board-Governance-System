import React,{useEffect,useMemo,useState}from"react";
import{
 getProfileStorageOverview,deleteProfileStorageFiles,requestProfileStorageDeletionAuthorization,
 uploadProfileStorageAuthorizationDocument
}from"../firebase/documentLifecycle";

const bytesLabel=value=>{
 const n=Number(value)||0;
 if(n<1024)return n+" B";
 const units=["KB","MB","GB","TB"];let size=n/1024,index=0;
 while(size>=1024&&index<units.length-1){size/=1024;index++;}
 return size.toFixed(size>=100?0:1)+" "+units[index];
};
const dateLabel=value=>{try{return value?new Date(value).toLocaleDateString():"—"}catch{return "—"}};
const statusLabel=value=>String(value||"—").replaceAll("_"," ");
const groupItems=items=>{
 const groups=new Map();
 for(const item of items||[]){
  const key=item.duplicateGroup||"";
  if(!key)continue;
  const group=groups.get(key)||[];group.push(item);groups.set(key,group);
 }
 return groups;
};

export default function ProfileStorageManager({profile,employee}){
 const uid=profile?.uid||employee?.uid||"";
 const[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[items,setItems]=useState([]),[quota,setQuota]=useState(null);
 const[error,setError]=useState(""),[message,setMessage]=useState(""),[reason,setReason]=useState("");
 const[selected,setSelected]=useState({}),[keep,setKeep]=useState({}),[authorizationFiles,setAuthorizationFiles]=useState({});
 const[requestBusy,setRequestBusy]=useState(""),[deleteBusy,setDeleteBusy]=useState(false);
 const exactGroups=useMemo(()=>groupItems(items),[items]);
 const selectedItems=useMemo(()=>items.filter(item=>selected[item.fileId]&&item.canDelete),[items,selected]);
 const selectedBytes=selectedItems.reduce((sum,item)=>sum+(Number(item.sizeBytes)||0),0);
 const load=async()=>{
  setLoading(true);setError("");
  try{
   const result=await getProfileStorageOverview();
   const next=result.items||[];
   setItems(next);setQuota(result.quota||null);
   setKeep(current=>{
    const value={...current};
    for(const [group,entries]of groupItems(next)){
     if(!value[group]||!entries.some(item=>item.fileId===value[group]))value[group]=entries[0]?.fileId||"";
    }
    return value;
   });
  }catch(e){setError(e.message||"Unable to load profile storage.");}
  finally{setLoading(false);}
 };
 useEffect(()=>{if(open&&uid)load();},[open,uid]);
 const requestAuthorization=async item=>{
  if(!reason.trim()){setError("Enter a reason before requesting ED authorization.");return;}
  setRequestBusy(item.fileId);setError("");setMessage("");
  try{
   const result=await requestProfileStorageDeletionAuthorization({
    documentId:item.documentId,fileId:item.fileId,fileName:item.fileName,sizeBytes:item.sizeBytes,
    sha256:item.sha256,reason:reason.trim(),recordOrigin:item.recordOrigin
   });
   setMessage("ED authorization request submitted: "+(result.requestId||result.request?.id||"request created")+". The ED must approve it before the DIO authorization PDF can be uploaded.");
   await load();
  }catch(e){setError(e.message||"Unable to request ED authorization.");}
  finally{setRequestBusy("");}
 };
 const uploadAuthorization=async item=>{
  const file=authorizationFiles[item.fileId];
  if(!file){setError("Select the DIO authorization PDF first.");return;}
  if(!item.storageDeletionRequestId||item.storageDeletionRequestStatus!=="APPROVED"){setError("The matching ED approval must be complete before uploading the DIO authorization PDF.");return;}
  setRequestBusy(item.fileId);setError("");setMessage("");
  try{
   const result=await uploadProfileStorageAuthorizationDocument({
    requestId:item.storageDeletionRequestId,documentId:item.documentId,fileId:item.fileId,
    reason:item.storageDeletionReason||reason.trim(),file
   });
   setMessage("DIO authorization PDF uploaded as "+result.authorizationDocumentId+". Open that document in the Documents Workspace, send it to the Director of Internal Oversight for signature, then refresh this screen.");
   setAuthorizationFiles(current=>({...current,[item.fileId]:null}));
   await load();
  }catch(e){setError(e.message||"Unable to upload the DIO authorization PDF.");}
  finally{setRequestBusy("");}
 };
 const deleteSelected=async()=>{
  if(!reason.trim()){setError("Enter a reason for the permanent deletion.");return;}
  if(!selectedItems.length){setError("Select at least one eligible file.");return;}
  const count=selectedItems.length,total=bytesLabel(selectedBytes);
  if(!window.confirm("Permanently delete "+count+" Drive file(s) and free approximately "+total+"? This cannot be undone."))return;
  const payload=selectedItems.map(item=>({
   documentId:item.documentId,fileId:item.fileId,
   ...(item.duplicateGroup?{keepFileId:keep[item.duplicateGroup]}:{}),
   ...(item.authorizationReady?{authorizationDocumentId:item.storageDeletionAuthorizationDocumentId}:{})
  }));
  setDeleteBusy(true);setError("");setMessage("");
  try{
   const result=await deleteProfileStorageFiles(payload,reason.trim());
   const deleted=(result.results||[]).filter(item=>item.deleted);
   const failed=(result.results||[]).filter(item=>!item.deleted);
   setSelected({});
   setMessage(deleted.length+" file(s) permanently deleted and verified absent from Drive and Trash; "+failed.length+" failed. Drive usage has been refreshed.");
   if(failed.length)setError(failed.map(item=>item.fileId+": "+item.error).join(" · "));
   await load();
  }catch(e){setError(e.message||"Permanent deletion failed.");}
  finally{setDeleteBusy(false);}
 };
 const toggleSelected=(fileId,checked)=>setSelected(current=>({...current,[fileId]:checked}));
 const percent=quota?.totalBytes?Math.min(100,Math.round((quota.usedBytes/quota.totalBytes)*100)):0;
 return <section className="panel profile-storage-manager" style={{marginBottom:14}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><span className="eyebrow">PROFILE STORAGE</span><h3 style={{margin:"5px 0"}}>Manage Storage</h3><p className="panel-description" style={{margin:0}}>Review your Documents Portal files, find duplicates and permanently remove eligible Drive copies.</p></div>
   <div style={{display:"flex",gap:8,alignItems:"center"}}><button type="button" className="secondary-button" onClick={()=>setOpen(value=>!value)}>{open?"Close":"Open Manage Storage"}</button>{open&&<button type="button" className="secondary-button" disabled={loading} onClick={load}>Refresh</button>}</div>
  </div>
  {open&&<>
   {error&&<div className="error-message action-feedback" role="alert" style={{marginTop:12}}>{error}</div>}
   {message&&<div className="success-message action-feedback" role="status" style={{marginTop:12}}>{message}</div>}
   <div style={{marginTop:14,padding:12,border:"1px solid rgba(148,163,184,.25)",borderRadius:10}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><strong>Google Drive storage</strong><strong>{quota?bytesLabel(quota.usedBytes)+" / "+(quota.totalBytes?bytesLabel(quota.totalBytes):"quota not reported"):"Loading…"}</strong></div>
    <div style={{height:9,background:"rgba(148,163,184,.2)",borderRadius:99,overflow:"hidden",marginTop:8}}><div style={{height:"100%",width:percent+"%",background:"var(--accent,#6d5dfc)"}}/></div>
    <small style={{display:"block",marginTop:6,opacity:.8}}>Trash: {quota?bytesLabel(quota.trashBytes):"—"} · Used includes Drive account storage; a permanent files.delete operation is required to release storage.</small>
   </div>
   <div style={{marginTop:12,display:"grid",gridTemplateColumns:"minmax(220px,1fr) auto",gap:10,alignItems:"end"}}>
    <div className="form-field"><label>Reason for deletion (required for every deletion)</label><textarea rows={2} value={reason} onChange={event=>setReason(event.target.value)} placeholder="State why these files are being removed from Google Drive."/></div>
    <button type="button" onClick={deleteSelected} disabled={deleteBusy||loading||!selectedItems.length||!reason.trim()}>{deleteBusy?"Deleting…":"Permanently Delete Selected"}</button>
   </div>
   <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap",margin:"8px 0 12px"}}><small>{selectedItems.length} eligible file(s) selected · {bytesLabel(selectedBytes)} to be freed</small><small>Deletion is permanent and cannot be undone.</small></div>
   <div className="table-wrapper">
    <table>
     <thead><tr><th>Select</th><th>Document / Drive file</th><th>Type</th><th>Date</th><th>Status</th><th>Size</th><th>Origin</th><th>Duplicate / Keep</th><th>Eligibility / action</th></tr></thead>
     <tbody>
      {items.map(item=>{
       const group=item.duplicateGroup||"";
       const isKeep=Boolean(group&&keep[group]===item.fileId);
       const canSelect=Boolean(item.canDelete&&!isKeep);
       const requestStatus=String(item.storageDeletionRequestStatus||"");
       return <tr key={item.fileId}>
        <td><input aria-label={"Select "+item.fileName} type="checkbox" checked={Boolean(selected[item.fileId])} disabled={!canSelect||loading||deleteBusy} onChange={event=>toggleSelected(item.fileId,event.target.checked)}/></td>
        <td><strong>{item.fileName||item.fileId}</strong><small style={{display:"block",opacity:.75}}>{item.reference||item.documentId} · {item.copyRole} · {item.storageProvider}</small>{item.trashed&&<small style={{display:"block"}}>Currently in Trash — permanent deletion will remove it entirely.</small>}</td>
        <td>{item.documentType||"—"}</td>
        <td>{dateLabel(item.createdAt)}</td>
        <td>{statusLabel(item.status)}</td>
        <td>{bytesLabel(item.sizeBytes)}</td>
        <td>{item.recordOrigin}</td>
        <td>
         {item.duplicateKind==="SHA256"?<><strong>Exact SHA-256 duplicate ({item.duplicateCount})</strong><label style={{display:"block",marginTop:5}}><input type="radio" name={"keep-"+group} checked={isKeep} onChange={()=>setKeep(current=>({...current,[group]:item.fileId}))}/> Keep this copy</label></>:item.duplicateKind==="SIZE_CANDIDATE"?<small>{item.duplicateNotice}</small>:"—"}
        </td>
        <td>
         {item.blockedReason?<small>{item.blockedReason}</small>:item.isTrial?<small>TRIAL — direct deletion allowed.</small>:item.authorizationReady?<small>ED approval and DIO signature verified.</small>:<div>
          <small>{item.storageDeletionRequestId?"ED request: "+requestStatus:"ED authorization and DIO signature required."}</small>
          {!item.storageDeletionRequestId&&<button type="button" className="secondary-button" disabled={Boolean(requestBusy)||!reason.trim()} onClick={()=>requestAuthorization(item)}>{requestBusy===item.fileId?"Submitting…":"Request ED Approval"}</button>}
          {item.storageDeletionRequestId&&requestStatus!=="APPROVED"&&<button type="button" className="secondary-button" disabled={loading} onClick={load}>Refresh approval</button>}
          {item.storageDeletionRequestId&&requestStatus==="APPROVED"&&!item.storageDeletionAuthorizationDocumentId&&<div style={{marginTop:6}}><input type="file" accept="application/pdf" onChange={event=>setAuthorizationFiles(current=>({...current,[item.fileId]:event.target.files?.[0]||null}))}/><button type="button" className="secondary-button" disabled={!authorizationFiles[item.fileId]||Boolean(requestBusy)} onClick={()=>uploadAuthorization(item)}>{requestBusy===item.fileId?"Uploading…":"Upload DIO Authorization PDF"}</button></div>}
          {item.storageDeletionAuthorizationDocumentId&&!item.authorizationReady&&<small style={{display:"block",marginTop:5}}>Authorization document {item.storageDeletionAuthorizationDocumentId} is awaiting a cryptographically verified DIO signature.</small>}
         </div>}
        </td>
       </tr>;
      })}
      {!items.length&&<tr><td colSpan="9">{loading?"Loading profile documents…":"No Documents Portal Drive files or emergency references were found for this profile."}</td></tr>}
     </tbody>
    </table>
   </div>
   <p className="muted" style={{marginTop:12}}>Protection rules: real meeting records, documents within ten-year retention, approval/finance-linked documents, and the only verified copy of a governance record are blocked. Non-trial files require an ED-approved request and a cryptographically verified signature from the active Director of Internal Oversight. TRIAL files may be deleted directly when ownership and duplicate-retention checks pass. Signature Portal personal copies are managed in the Signature Portal; Firestore emergency references are shown but are not Google Drive files.</p>
  </>}
 </section>;
}
