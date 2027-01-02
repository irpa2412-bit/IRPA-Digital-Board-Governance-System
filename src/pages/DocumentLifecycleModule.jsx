import React,{useEffect,useMemo,useState}from"react";
import{collection as firestoreCollection,getDocs as firestoreGetDocs,query as firestoreQuery,where}from"firebase/firestore";
import{runSignatureFirestore}from"../firebase/signatureFirestoreDiagnostics.js";
import{db}from"../firebase/config";
import{createRecord,COLLECTIONS}from"../firebase/data";
import SignaturePlatform from "./SignaturePlatform";
import DocumentReader from "../documents/LifecycleDocumentReader";
import DocumentTranslationWorkspace from "../documents/DocumentTranslationWorkspace";
import { listLifecycleDocuments,uploadLifecycleDocument,downloadLifecycleDocument,transitionLifecycleDocument,completeLifecycleSignature,shareLifecycleDocument,getDocumentsStorageManagerStatus } from "../firebase/documentLifecycle";
import DocumentsStorageManager from "./DocumentsStorageManager";
import SharedDocumentUpload from "../components/SharedDocumentUpload";
import IrpaDocumentIssueWorkspace from "../documents/IrpaDocumentIssueWorkspace";

const collection=(...args)=>runSignatureFirestore({operation:"collection",collectionPath:String(args[1]||"unknown"),screen:"Document Lifecycle / Translation Requests",userType:"logged-in document owner"},()=>firestoreCollection(...args));
const query=(ref,...constraints)=>runSignatureFirestore({operation:"query",target:ref,screen:"Document Lifecycle / Translation Requests",userType:"logged-in document owner"},()=>firestoreQuery(ref,...constraints));
const getDocs=ref=>runSignatureFirestore({operation:"getDocs",target:ref,screen:"Document Lifecycle / Translation Requests",userType:"logged-in document owner"},()=>firestoreGetDocs(ref));

const TYPES=["Governance","Finance","Procurement","Administrative","HR","Research","Research Archive","Policy and Strategic Plan","Project","Other"];
const FORMAT_REQUIREMENTS={
 Governance:[".pdf",".doc",".docx",".ppt",".pptx",".txt",".png",".jpg",".jpeg"],
 Finance:[".pdf",".doc",".docx",".xls",".xlsx",".csv",".txt",".png",".jpg",".jpeg"],
 Procurement:[".pdf",".doc",".docx",".xls",".xlsx",".csv",".txt",".png",".jpg",".jpeg"],
 Administrative:[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".txt",".csv",".png",".jpg",".jpeg",".webp"],
 HR:[".pdf",".doc",".docx",".xls",".xlsx",".csv",".txt",".png",".jpg",".jpeg"],
 Research:[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".csv",".txt",".png",".jpg",".jpeg",".webp"],
 "Research Archive":[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".csv",".txt",".png",".jpg",".jpeg",".webp"],
 "Policy and Strategic Plan":[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".csv",".txt",".png",".jpg",".jpeg",".webp"],
 Project:[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".csv",".txt",".png",".jpg",".jpeg",".webp"],
 Other:[".pdf",".doc",".docx",".xls",".xlsx",".ppt",".pptx",".odt",".ods",".odp",".rtf",".txt",".csv",".tsv",".md",".html",".xhtml",".epub",".json",".xml",".png",".jpg",".jpeg",".webp",".svg"]
};
const formatAccept=type=>(FORMAT_REQUIREMENTS[type]||FORMAT_REQUIREMENTS.Other).join(",");
const formatLabel=type=>(FORMAT_REQUIREMENTS[type]||FORMAT_REQUIREMENTS.Other).join(", ");
const CATEGORIES=["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"];
const CLASSIFICATIONS=["Public","Internal","Confidential","Restricted"];
const DOCUMENT_WORKSPACE_PANE_STYLE=`
#root .app-shell .content-area :is(.document-lifecycle-module,.page.document-lifecycle) .irpa-workspace-pane-collapsed > .irpa-workspace-pane-collapse-bar {
  display:flex !important;
  justify-content:flex-start !important;
  align-items:center !important;
  flex-wrap:nowrap !important;
  gap:0 !important;
  width:100% !important;
  max-width:100% !important;
  min-width:0 !important;
  box-sizing:border-box !important;
}
#root .app-shell .content-area :is(.document-lifecycle-module,.page.document-lifecycle) .irpa-workspace-pane-collapsed > .irpa-workspace-pane-collapse-bar > .irpa-workspace-pane-collapse-title {
  display:none !important;
  flex:0 0 0 !important;
  width:0 !important;
  max-width:0 !important;
  min-width:0 !important;
  margin:0 !important;
  padding:0 !important;
}
#root .app-shell .content-area :is(.document-lifecycle-module,.page.document-lifecycle) .irpa-workspace-pane-collapsed > .irpa-workspace-pane-collapse-bar > .irpa-workspace-pane-collapse-toggle {
  flex:0 0 auto !important;
  margin:0 !important;
  margin-inline-start:0 !important;
}
#root .app-shell .content-area :is(.document-lifecycle-module,.page.document-lifecycle) .irpa-workspace-pane-collapsed {
  width:100% !important;
  max-width:100% !important;
  min-width:0 !important;
  box-sizing:border-box !important;
}
@media screen and (min-width:601px) and (max-width:900px) {
  #root .app-shell .content-area .document-lifecycle-module {
    width:100% !important;
    max-width:100% !important;
    min-width:0 !important;
    box-sizing:border-box !important;
  }
  #root .app-shell .content-area .document-lifecycle-module > .panel {
    width:100% !important;
    max-width:100% !important;
    min-width:0 !important;
    box-sizing:border-box !important;
  }
  #root .app-shell .content-area .document-lifecycle-workspace-grid {
    grid-template-columns:minmax(0,1fr) !important;
    width:100% !important;
    max-width:100% !important;
    min-width:0 !important;
  }
  #root .app-shell .content-area .document-lifecycle-module .irpa-workspace-pane-collapsed > .irpa-workspace-pane-collapse-bar {
    flex-wrap:wrap !important;
    width:100% !important;
    max-width:100% !important;
    min-width:0 !important;
    box-sizing:border-box !important;
  }
}
`;

const STAGES=["WORKING","PENDING_SIGNATURE","SIGNED","POST_SIGNATURE","FINAL_ARCHIVE"];

function fmt(value){try{return value?new Date(value).toLocaleString():"—"}catch{return String(value||"—")}}
function badge(status){return String(status||"WORKING").replaceAll("_"," ")}
function readStatus(doc){return doc?.status||"WORKING"}
function documentStatusLabel(doc){return doc?.status==="SIGNED"&&doc?.signatureAssurance==="ELECTRONIC_UNVERIFIED"?"Signed - not cryptographically verified":badge(doc?.status)}

export default function DocumentLifecycleModule({profile,employee,admin=false,initiatorOnly=false,initiatorDocumentTypes=[]}){
 const[documents,setDocuments]=useState([]),[selected,setSelected]=useState(null),[tab,setTab]=useState("MY_WORK"),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[reader,setReader]=useState(false),[signing,setSigning]=useState(false),[uploadOpen,setUploadOpen]=useState(false),[shareOpen,setShareOpen]=useState(false),[shareUid,setShareUid]=useState(""),[file,setFile]=useState(null),[title,setTitle]=useState(""),[documentType,setDocumentType]=useState(""),[archiveCategory,setArchiveCategory]=useState("Administrative Documents"),[classification,setClassification]=useState("Internal"),[version,setVersion]=useState("1.0"),[translationRequestOpen,setTranslationRequestOpen]=useState(false),[translationSource,setTranslationSource]=useState("AUTO"),[translationTarget,setTranslationTarget]=useState("sw"),[translationNotes,setTranslationNotes]=useState(""),[translationRequests,setTranslationRequests]=useState([]),[storageEnabled,setStorageEnabled]=useState(false);
 useEffect(()=>{const handlePortalBranch=e=>{const detail=e?.detail||{};if(detail.portal!=="Documents")return;const branch=detail.branch;if(branch==="UPLOAD"){setUploadOpen(true);setTab("MY_WORK");return;}if(["MY_WORK","DEPARTMENT","SHARED","SIGNATURE","POST","FINAL"].includes(branch)||(branch==="STORAGE"&&storageEnabled)){setTab(branch);setUploadOpen(false);}};window.addEventListener("irpa:portal-branch",handlePortalBranch);return()=>window.removeEventListener("irpa:portal-branch",handlePortalBranch)},[storageEnabled]);
 const currentUid=profile?.uid||employee?.uid;
 useEffect(()=>{let active=true;if(!currentUid)return()=>{active=false};getDocumentsStorageManagerStatus().then(result=>{if(active)setStorageEnabled(result.enabled===true)}).catch(()=>{if(active)setStorageEnabled(false)});return()=>{active=false}},[currentUid]);
 const researchArchiveAccess=admin||[profile,employee].some(record=>{
  if(!record)return false;
  const active=["Active","Activated"].includes(String(record.status||record.employmentStatus||record.registrationStatus||""));
  if(!active)return false;
  const roles=[record.role,...(Array.isArray(record.roles)?record.roles:[]),...(Array.isArray(record.assignedRoles)?record.assignedRoles:[]),...(Array.isArray(record.selectedRoles)?record.selectedRoles:[]),...(Array.isArray(record.roleAssignments)?record.roleAssignments:[])].filter(Boolean);
  return String(record.department||"").toLowerCase().includes("research")||roles.some(role=>String(role).toLowerCase().includes("research"));
 });
 const load=async()=>{setBusy(true);setError("");try{const r=await listLifecycleDocuments();setDocuments(r.documents||[]);if(selected){const fresh=(r.documents||[]).find(x=>x.documentId===selected.documentId);if(fresh)setSelected(fresh)}}catch(e){setError(e.message||"Unable to load the document workspace.")}finally{setBusy(false)}};
 useEffect(()=>{
  const hasEnvironment=()=>{try{return ["TRIAL","ACTUAL"].includes(window.sessionStorage.getItem("irpaDataEnvironment"))}catch{return false}};
  const refresh=()=>{if(hasEnvironment())load()};
  refresh();
  window.addEventListener("irpa:data-environment-changed",refresh);
  return()=>window.removeEventListener("irpa:data-environment-changed",refresh);
 },[]);
 useEffect(()=>{let cancelled=false;(async()=>{if(!currentUid||!selected?.documentId){setTranslationRequests([]);return;}try{const snap=await getDocs(query(collection(db,COLLECTIONS.documentTranslationRequests),where("documentOwnerUid","==",currentUid)));if(!cancelled)setTranslationRequests(snap.docs.map(item=>({id:item.id,...item.data()})).filter(item=>item.documentId===selected.documentId).sort((a,b)=>String(b.createdAt?.toDate?.()||b.createdAt||"").localeCompare(String(a.createdAt?.toDate?.()||a.createdAt||""))));}catch(e){if(!cancelled)setError(e.message||"Unable to load translation requests.");}})();return()=>{cancelled=true}},[selected?.documentId,currentUid]);
 const filtered=useMemo(()=>documents.filter(d=>{const s=readStatus(d);if(tab==="STORAGE")return false;if(tab==="MY_WORK")return d.ownerUid===profile?.uid||d.ownerUid===employee?.uid; if(tab==="DEPARTMENT")return d.department&&(d.department===profile?.department||d.department===employee?.department);if(tab==="SHARED")return Array.isArray(d.authorizedUids)&&d.authorizedUids.includes(profile?.uid||employee?.uid);if(tab==="SIGNATURE")return s==="PENDING_SIGNATURE"||s==="SIGNED";if(tab==="POST")return s==="POST_SIGNATURE";if(tab==="FINAL")return s==="FINAL_ARCHIVE";return true}),[documents,tab,profile,employee]);
 const select=doc=>{setSelected(doc);setMessage("");setError("")};
 const action=async(fn,success)=>{setBusy(true);setError("");setMessage("");try{const r=await fn();setMessage(success||"Document workflow updated.");await load();window.dispatchEvent(new Event("irpa:document-governance-changed"));if(r?.documentId){const fresh=(documents||[]).find(d=>d.documentId===r.documentId);if(fresh)setSelected(fresh)}}catch(e){setError(e.message||"Document action failed.")}finally{setBusy(false)}};
 const requestDocumentTranslation=async e=>{e.preventDefault();if(!selected||!currentUid)return setError("Sign in as the document owner to request translation.");if(String(selected.ownerUid||"")!==String(currentUid))return setError("Only the registered document owner may request translation.");if(!selected.fileId)return setError("The controlled archive file ID is missing. Refresh the document register before requesting translation.");if(translationSource==="maa"&&translationTarget==="maa")return setError("Select English or Kiswahili as the target when the source document is in Maa.");setBusy(true);setError("");setMessage("");try{const request={requestType:"DOCUMENT_TRANSLATION",documentId:selected.documentId,documentReference:String(selected.reference||""),documentTitle:String(selected.title||selected.fileName||"Untitled document"),documentFileId:String(selected.fileId||""),documentFileName:String(selected.fileName||selected.title||"document.txt"),documentContentType:String(selected.contentType||"application/octet-stream"),documentSha256:String(selected.sha256||""),documentOwnerUid:currentUid,requestedByUid:currentUid,sourceLanguage:translationSource,targetLanguage:translationTarget,targetLanguageLabel:({"maa":"Maa (dictionary-assisted; human review)",sw:"Kiswahili",en:"English",fr:"French",es:"Spanish",ar:"Arabic",pt:"Portuguese",hi:"Hindi",zh:"Chinese (Simplified)",de:"German",it:"Italian",ja:"Japanese"}[translationTarget]||translationTarget),requestNotes:String(translationNotes||"").trim(),documentClassification:String(selected.classification||"Internal"),documentArchiveCategory:String(selected.archiveCategory||"Administrative Documents"),documentStage:String(selected.status||"WORKING"),status:"REQUESTED",dictionaryAssistRequested:translationTarget==="maa",humanReviewRequired:true,contentTransferAuthorized:false,restrictedTransferAuthorized:false,contentTransferred:false,requestOrigin:"Documents Portal"};const id=await createRecord(COLLECTIONS.documentTranslationRequests,request);setTranslationRequests(v=>[{id,...request,createdAt:new Date().toISOString()},...v]);setTranslationRequestOpen(false);setTranslationNotes("");setMessage("Translation request submitted and logged. The original document remains unchanged; no document content was sent to the AI service by submitting this request.");}catch(err){setError(err.message||"Unable to submit translation request.");}finally{setBusy(false)}};
 const upload=async e=>{e.preventDefault();if(!file)return;const allowed=FORMAT_REQUIREMENTS[documentType]||FORMAT_REQUIREMENTS.Other;const extension="."+String(file.name||"").split(".").pop().toLowerCase();if(!allowed.includes(extension)){setError("The selected file format does not meet the requirements for "+documentType+". Allowed: "+allowed.join(", "));return;}await action(async()=>{const r=await uploadLifecycleDocument({file,title,documentType,archiveCategory,classification,version});setUploadOpen(false);setFile(null);setTitle("");setDocumentType("");setClassification("Internal");setArchiveCategory("Administrative Documents");return r},"Document uploaded into the Working Documents archive.");};
 if(initiatorOnly)return <div className="page document-lifecycle initiator-only"><style>{DOCUMENT_WORKSPACE_PANE_STYLE}</style><IrpaDocumentIssueWorkspace portal="Documents Portal" profile={profile} employee={employee} initiatorOnly={initiatorOnly} allowedDocumentTypes={initiatorDocumentTypes}/></div>;
 if(tab==="STORAGE"&&storageEnabled)return <section className="document-lifecycle-module"><style>{DOCUMENT_WORKSPACE_PANE_STYLE}</style><IrpaDocumentIssueWorkspace portal="Documents Portal" profile={profile} employee={employee}/><DocumentsStorageManager onBack={()=>setTab("MY_WORK")}/></section>;
 return <section className="document-lifecycle-module">
  <style>{DOCUMENT_WORKSPACE_PANE_STYLE}</style>
  <IrpaDocumentIssueWorkspace portal="Documents Portal" profile={profile} employee={employee}/>
  <div className="panel" style={{marginBottom:14}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:14,flexWrap:"wrap",alignItems:"flex-start"}}>
    <div><span className="eyebrow">IRPA DOCUMENT LIFECYCLE</span><h2 style={{margin:"5px 0"}}>Documents Workspace</h2><p className="panel-description" style={{margin:0}}>Upload → work → sign → channel after signature → continue working → final archive. Each document remains under its registered access policy.</p></div>
    <button type="button" onClick={()=>setUploadOpen(v=>!v)}>{uploadOpen?"Close Upload":"Upload Document"}</button>
   </div>
  </div>
  {uploadOpen&&(import.meta.env.VITE_DOCUMENT_PATHWAY_V2_DOCUMENTS==="true"?<SharedDocumentUpload onUploaded={()=>{setUploadOpen(false);load();}}/>:<form className="panel" onSubmit={upload} style={{marginBottom:14}}>
   <div className="form-grid">
    <div className="form-field"><label>Document Title</label><input value={title} onChange={e=>setTitle(e.target.value)} required/></div>
    <div className="form-field"><label>Document Type</label><select value={documentType} onChange={e=>{const value=e.target.value;setDocumentType(value);if(value==="Research Archive"){setArchiveCategory("Research Documents");setClassification("Confidential");}else if(value==="Policy and Strategic Plan"){setArchiveCategory("Policies and Strategic Plans");setClassification("Confidential");}else if(["Research Documents","Policies and Strategic Plans"].includes(archiveCategory)){setArchiveCategory("Administrative Documents");}}} required><option value="">Select</option>{TYPES.map(x=><option key={x} value={x} disabled={x==="Research Archive"&&!researchArchiveAccess}>{x}{x==="Research Archive"?" — Research personnel only":x==="Policy and Strategic Plan"?" — Confidential governance archive":""}</option>)}</select></div>
    <div className="form-field"><label>Archive Category</label><select value={archiveCategory} onChange={e=>setArchiveCategory(e.target.value)}>{CATEGORIES.map(x=><option key={x}>{x}</option>)}</select></div>
    <div className="form-field"><label>Classification</label><select value={classification} onChange={e=>setClassification(e.target.value)}>{CLASSIFICATIONS.map(x=><option key={x} disabled={x==="Public"&&documentType==="Research Archive"}>{x}</option>)}</select></div>
    <div className="form-field"><label>Version</label><input value={version} onChange={e=>setVersion(e.target.value)}/></div>
    <div className="form-field"><label>Document File</label><input type="file" accept={formatAccept(documentType)} onChange={e=>setFile(e.target.files?.[0]||null)} required/><small style={{display:"block",marginTop:5,opacity:.78}}>Required format(s) for {documentType||"the selected document type"}: {documentType?formatLabel(documentType):"select a document type first"}</small>{file&&<small style={{display:"block",marginTop:4}}>Selected: {file.name} ({file.type||"format not identified"})</small>}</div>
   </div>
   <div className="form-actions"><button type="submit" disabled={busy||!file}>{busy?"Uploading…":"Upload to Working Archive"}</button></div>
  </form>)}
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}{error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  <div className="panel" style={{marginTop:12}}>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>{[["MY_WORK","My Documents"],["DEPARTMENT","Department"],["SHARED","Shared With Me"],["SIGNATURE","Signing"],["POST","Post-Signature Work"],["FINAL","Final Archive"],...(storageEnabled?[["STORAGE","Manage Storage"]]:[])].map(([id,label])=><button key={id} type="button" className={tab===id?"":"secondary-button"} onClick={()=>setTab(id)}>{label}</button>)}</div>
   <div className="document-lifecycle-workspace-grid" style={{display:"grid",gridTemplateColumns:"minmax(300px,1.1fr) minmax(360px,1fr)",gap:14}}>
    <div style={{minWidth:0}}>
     <div className="panel-header"><div><strong>{filtered.length} document{filtered.length===1?"":"s"}</strong><small style={{display:"block",marginTop:4}}>{busy?"Refreshing…":"Controlled results for the selected workspace."}</small></div><button type="button" className="secondary-button" onClick={load}>Refresh</button></div>
     <div style={{display:"grid",gap:8}}>{filtered.map(doc=><button key={doc.documentId} type="button" onClick={()=>select(doc)} style={{textAlign:"left",padding:12,borderRadius:10,border:selected?.documentId===doc.documentId?"2px solid rgba(109,93,252,.8)":"1px solid rgba(148,163,184,.25)",background:"transparent",color:"inherit"}}>
       <strong>{doc.title||doc.fileName}</strong><small style={{display:"block",marginTop:5}}>{doc.reference} · {documentStatusLabel(doc)} · {doc.classification}</small><small style={{display:"block",marginTop:3,opacity:.78}}>{doc.department||"Institutional"} · updated {fmt(doc.updatedAt)}</small>
     </button>)}{!filtered.length&&<div className="auth-message">No documents are visible in this workspace under the current authorization policy.</div>}</div>
    </div>
    <div>
     {!selected?<div className="auth-message"><strong>Select a document.</strong><div style={{marginTop:5}}>The workflow actions will appear only after an authorized document is selected.</div></div>:<div className="panel" style={{margin:0}}>
      <span className="eyebrow">DOCUMENT CONTROL</span><h3 style={{margin:"5px 0"}}>{selected.title}</h3><p className="muted" style={{marginTop:0}}>{selected.reference} · {selected.fileName}</p>
      <dl style={{display:"grid",gridTemplateColumns:"max-content 1fr",gap:"6px 12px",fontSize:13}}><dt>Stage</dt><dd>{documentStatusLabel(selected)}</dd><dt>Classification</dt><dd>{selected.classification}</dd><dt>Owner</dt><dd>{selected.ownerUid}</dd><dt>SHA-256</dt><dd style={{wordBreak:"break-all"}}>{selected.sha256||"—"}</dd><dt>Uploaded</dt><dd>{fmt(selected.uploadedAt)}</dd></dl>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
       <button type="button" onClick={()=>setReader(true)}>Open Document</button>
       {selected.status==="WORKING"&&<button type="button" onClick={()=>action(()=>transitionLifecycleDocument(selected.documentId,"PENDING_SIGNATURE"),"Document moved to Pending Signature.")}>Send to Signature</button>}
       {selected.status==="PENDING_SIGNATURE"&&<button type="button" onClick={()=>setSigning(true)}>Open Signing Workspace</button>}
       {selected.status==="SIGNED"&&<button type="button" onClick={()=>action(()=>transitionLifecycleDocument(selected.documentId,"POST_SIGNATURE"),"Signed document channel opened for post-signature work.")}>Channel After Signature</button>}
       {selected.status==="POST_SIGNATURE"&&<button type="button" onClick={()=>action(()=>transitionLifecycleDocument(selected.documentId,"FINAL_ARCHIVE",{sourceFileId:selected.signedSourceFileId||selected.signedArchiveFileId||selected.fileId}),"Document moved to the Final Archive.")}>Final Archive</button>}
       <button type="button" className="secondary-button" onClick={()=>setShareOpen(v=>!v)}>Share</button>
      </div>
      {String(selected.ownerUid||"")===String(currentUid||"")&&<section className="auth-message" style={{marginTop:14}}><div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}><div><strong>Document Translation Request</strong><p style={{margin:"5px 0"}}>As the registered owner, request translation of this document into another language. The request is tracked for fulfilment; the source file is not modified.</p></div><button type="button" className="secondary-button" onClick={()=>setTranslationRequestOpen(v=>!v)}>{translationRequestOpen?"Close Request":"Request Translation"}</button></div>{translationRequestOpen&&<form onSubmit={requestDocumentTranslation} style={{marginTop:12}}><div className="form-grid"><div className="form-field"><label>Source Language</label><select value={translationSource} onChange={e=>setTranslationSource(e.target.value)}><option value="AUTO">Not specified — choose during fulfilment</option><option value="en">English</option><option value="sw">Kiswahili</option><option value="fr">French</option><option value="es">Spanish</option><option value="pt">Portuguese</option><option value="ar">Arabic</option><option value="hi">Hindi</option><option value="zh">Chinese (Simplified)</option><option value="de">German</option><option value="it">Italian</option><option value="ja">Japanese</option><option value="maa">Maa (Maasai)</option><option value="other">Other / mixed — choose during fulfilment</option></select></div><div className="form-field"><label>Translate To</label><select value={translationTarget} onChange={e=>setTranslationTarget(e.target.value)}><option value="sw">Kiswahili</option><option value="en">English</option><option value="maa">Maa (dictionary-assisted; human review)</option><option value="fr">French</option><option value="es">Spanish</option><option value="pt">Portuguese</option><option value="ar">Arabic</option><option value="hi">Hindi</option><option value="zh">Chinese (Simplified)</option><option value="de">German</option><option value="it">Italian</option><option value="ja">Japanese</option></select></div><div className="form-field form-field-wide"><label>Instructions for the translator (optional)</label><textarea value={translationNotes} onChange={e=>setTranslationNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Specify dialect, audience, formatting, or terms that must be retained."/></div></div>{translationTarget==="maa"&&<p className="muted">Maa support uses a provisional glossary and requires review by a competent Maa speaker, preferably a local Kisonko/Ilkisonko speaker. It is not yet a complete grammar-aware Maa translation model.</p>}<p className="muted">Submitting this request records document metadata and instructions only. It does not automatically transmit confidential document content to the AI interpreter.</p><button type="submit" disabled={busy}>{busy?"Submitting…":"Submit Translation Request"}</button></form>}{translationRequests.length>0&&<div style={{marginTop:12}}><strong>Requests for this document</strong><div className="table-wrapper"><table><thead><tr><th>Requested</th><th>Language</th><th>Status</th><th>Notes</th></tr></thead><tbody>{translationRequests.map(r=><tr key={r.id}><td>{fmt(r.createdAt?.toDate?.()||r.createdAt)}</td><td>{r.targetLanguageLabel||r.targetLanguage}</td><td>{badge(r.status)}</td><td>{r.requestNotes||"—"}</td></tr>)}</tbody></table></div></div>}</section>}
      {shareOpen&&<div className="auth-message" style={{marginTop:12}}><label>Authorized user UID</label><input value={shareUid} onChange={e=>setShareUid(e.target.value)} placeholder="Firebase UID"/><button type="button" disabled={!shareUid} onClick={()=>action(()=>shareLifecycleDocument(selected.documentId,shareUid),"Document access granted to the selected user.")}>Grant Access</button></div>}
      {selected.status==="PENDING_SIGNATURE"&&selected.signatureEnvelopeId&&<div className="auth-message" style={{marginTop:12}}><strong>Signature envelope registered.</strong><button type="button" onClick={()=>action(()=>completeLifecycleSignature(selected.documentId,selected.signatureEnvelopeId),"Completed signature verified and document marked Signed.")}>Verify Completed Signature</button></div>}
     </div>}
    </div>
   </div>
  </div>
  <DocumentTranslationWorkspace profile={profile} employee={employee} admin={admin} currentUid={currentUid} documents={documents}/>
  {reader&&selected&&<DocumentReader document={{...selected,id:selected.documentId,documentId:selected.documentId}} lifecycleDocument onClose={()=>setReader(false)}/>}
  {signing&&selected&&<div className="panel" style={{marginTop:14}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><div><span className="eyebrow">SIGNATURE WORKSPACE</span><h3 style={{margin:"5px 0"}}>{selected.title}</h3></div><button type="button" className="secondary-button" onClick={()=>setSigning(false)}>Close Signing Workspace</button></div><SignaturePlatform initialDocument={{...selected,id:selected.documentId}}/></div>}
 </section>;
}
