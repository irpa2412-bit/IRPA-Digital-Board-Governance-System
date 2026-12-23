import React from "react";

const phases=[
  {key:"REQUEST_SUBMITTED",label:"Dispatched"},
  {key:"AWAITING_AUTHORISATION",label:"Authorisation"},
  {key:"DOCUMENT_ISSUE",label:"Issue / PDF"},
  {key:"READY_FOR_SIGNATURE",label:"Signature prep"},
  {key:"AWAITING_SIGNATURES",label:"Signing"},
  {key:"POST_SIGNATURE_PENDING",label:"Post-signature"},
  {key:"FINAL_ARCHIVE_PENDING",label:"Final archive"},
  {key:"FINAL_ARCHIVED",label:"Archived"}
];
const phaseIndex=stage=>({
  REQUEST_SUBMITTED:0,
  AWAITING_AUTHORISATION:1,
  AWAITING_DOCUMENT_ISSUE:2,
  PDF_ARCHIVE_PENDING:2,
  DOCUMENT_ARCHIVED:3,
  READY_FOR_SIGNATURE:3,
  AWAITING_SIGNATURES:4,
  POST_SIGNATURE_PENDING:5,
  FINAL_ARCHIVE_PENDING:6,
  FINAL_ARCHIVED:7
}[stage]??-1);
const when=value=>{
  if(!value)return "—";
  const date=value?.seconds?new Date(Number(value.seconds)*1000):new Date(value);
  return Number.isNaN(date.getTime())?"—":date.toLocaleString("en-GB");
};
const label=value=>String(value||"").replaceAll("_"," ").toLowerCase().replace(/\b\w/g,char=>char.toUpperCase());

export default function DocumentAuthorizationProgressTracker({requests=[],loading=false,error="",onRefresh=()=>{}}){
  const rows=Array.isArray(requests)?requests:[];
  return <section className="panel" aria-label="My document authorisation tracking" style={{marginBottom:14}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <div>
        <span className="eyebrow">DOCUMENT GOVERNANCE · OWNER TRACKER</span>
        <h3 style={{margin:"5px 0"}}>My authorisation requests</h3>
        <p className="panel-description">Every request dispatched from this profile remains visible here through decision, document issue and final archive.</p>
      </div>
      <button type="button" className="secondary-button" onClick={onRefresh} disabled={loading}>{loading?"Refreshing…":"Refresh tracker"}</button>
    </div>
    {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
    {rows.length===0&&!loading&&<p className="panel-description">No document authorisation requests have been dispatched from this profile.</p>}
    {rows.map(request=>{
      const stage=String(request.progressStage||"REQUEST_SUBMITTED").toUpperCase();
      const rejected=stage==="REJECTED";
      const index=phaseIndex(stage);
      const status=String(request.status||"REQUESTED").toUpperCase();
      const displayType=request.documentTitle||request.details?.documentTitle||request.documentTypeLabel||request.type||"Document request";
      const archiveHref=request.finalArchiveFileWebViewLink||request.archiveFileWebViewLink||(request.finalArchiveFileId?"https://drive.google.com/file/d/"+encodeURIComponent(request.finalArchiveFileId)+"/view":request.archiveFolderId?"https://drive.google.com/drive/folders/"+encodeURIComponent(request.archiveFolderId):"");
      const history=(Array.isArray(request.audit)?request.audit:[]).slice(-3).reverse();
      return <article key={request.id} className="auth-message" style={{marginTop:10}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}>
          <div><strong>{displayType}</strong><p style={{margin:"4px 0"}}>Request {request.id}</p>{request.reference&&<p style={{margin:"4px 0"}}>Document reference: {request.reference}</p>}</div>
          <span className="status-pill" aria-label={"Request status "+label(status)}>{label(status)}</span>
        </div>
        {rejected?<p role="status"><strong>Progress:</strong> Rejected{request.decisionReason? " — "+request.decisionReason:""}</p>:<div aria-label="Request progress" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(74px,1fr))",gap:5,margin:"12px 0"}}>
          {phases.map((item,phase)=>{const complete=phase<index;const current=phase===index;return <div key={item.key} style={{minWidth:0}}>
            <div aria-hidden="true" style={{height:6,borderRadius:8,background:complete?"var(--success-color, #287a52)":current?"var(--focus-ring, #64748b)":"var(--border-color, #cbd5e1)",outline:current?"2px solid var(--focus-ring, #64748b)":"none",outlineOffset:1}}/>
            <span style={{display:"block",fontSize:11,lineHeight:1.25,marginTop:6,fontWeight:current?700:400,overflowWrap:"anywhere"}}>{item.label}</span>
          </div>})}
        </div>}
        <p><strong>Current progress:</strong> {request.progressLabel||label(stage)}</p>
        {!rejected&&<p><strong>Pending with:</strong> {request.pendingWithLabel||"Status not supplied"}</p>}
        <p><strong>Last activity:</strong> {when(request.lastActivityAt||request.updatedAt||request.createdAt)}</p>
        {(request.finalArchivePath||request.lifecycleArchivePath||request.archivePath)&&<p><strong>Archive location:</strong> {request.finalArchivePath||request.lifecycleArchivePath||request.archivePath}</p>}
        {archiveHref&&<p><a href={archiveHref} target="_blank" rel="noreferrer">{status==="COMPLETED"?"Open final archived document":"Open archived document / folder"}</a></p>}
        {history.length>0&&<details><summary>Recent activity ({request.audit?.length||history.length})</summary><ol>{history.map((event,i)=><li key={event.id||i}>{label(event.action)} · {when(event.createdAt)}{event.actorUid?" · "+event.actorUid:""}</li>)}</ol></details>}
      </article>;
    })}
    {loading&&rows.length===0&&<p role="status">Loading your authorization request history…</p>}
  </section>;
}
