import React,{useEffect,useState} from "react";
import { downloadSharedDocument,listSharedDocuments,openSharedDocument,sendSharedDocumentToSignature,uploadSharedDocument } from "../firebase/sharedDocumentPathway";

const TYPES=["Governance","Finance","Procurement","Administrative","HR","Research","Research Archive","Policy and Strategic Plan","Project","Other"];
const CATEGORIES=["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"];
const CLASSIFICATIONS=["Public","Internal","Confidential","Restricted"];

function openPdf(result) {
  const binary=atob(result.base64||"");
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  window.open(url,"_blank","noopener,noreferrer");
  window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function savePdf(result) {
  const binary=atob(result.base64||"");
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  const anchor=document.createElement("a");anchor.href=url;anchor.download=result.fileName||"document.pdf";anchor.click();
  URL.revokeObjectURL(url);
}

export default function SharedDocumentUpload({onUploaded}) {
  const [file,setFile]=useState(null),[title,setTitle]=useState(""),[documentType,setDocumentType]=useState("Administrative"),[archiveCategory,setArchiveCategory]=useState("Administrative Documents"),[classification,setClassification]=useState("Internal"),[busy,setBusy]=useState(false),[result,setResult]=useState(null),[error,setError]=useState(""),[documents,setDocuments]=useState([]),[notice,setNotice]=useState("");
  async function refresh(){try{const data=await listSharedDocuments();setDocuments(data.documents||[]);}catch(failure){setError((failure.message||"Unable to list documents.")+(failure.code?" ["+failure.code+"]":""));}}
  useEffect(()=>{refresh();},[]);
  async function submit(event) {
    event.preventDefault();setBusy(true);setError("");setResult(null);setNotice("");
    try {
      const response=await uploadSharedDocument({file,title,documentType,archiveCategory,classification});
      setResult(response);setFile(null);setTitle("");await refresh();onUploaded?.(response);
    } catch (failure) { setError((failure.message||"Upload failed.")+(failure.code?" ["+failure.code+"]":"")+(failure.requestId?" · Request "+failure.requestId:"")); }
    finally { setBusy(false); }
  }
  async function act(operation,documentId) {
    setBusy(true);setError("");setNotice("");
    try {
      const response=await operation(documentId);
      if(response.base64){if(response.mode==="inline")openPdf(response);else savePdf(response);}
      else setNotice("Signature hand-off prepared for "+response.documentId+". Open the Signature Portal to continue.");
    } catch(failure){setError((failure.message||"Document action failed.")+(failure.code?" ["+failure.code+"]":"")+(failure.requestId?" · Request "+failure.requestId:""));}
    finally{setBusy(false);}
  }
  return <div className="shared-document-pathway">
    <form className="panel" onSubmit={submit} style={{marginBottom:14}}>
      <div className="panel-header"><div><strong>Shared document upload</strong><small style={{display:"block",marginTop:4}}>PDF · maximum 10 MB · SHA-256 verified</small></div></div>
      <div className="form-grid">
        <div className="form-field"><label>Document Title</label><input value={title} onChange={e=>setTitle(e.target.value)} required /></div>
        <div className="form-field"><label>Document Type</label><select value={documentType} onChange={e=>setDocumentType(e.target.value)}>{TYPES.map(x=><option key={x}>{x}</option>)}</select></div>
        <div className="form-field"><label>Archive Category</label><select value={archiveCategory} onChange={e=>setArchiveCategory(e.target.value)}>{CATEGORIES.map(x=><option key={x}>{x}</option>)}</select></div>
        <div className="form-field"><label>Classification</label><select value={classification} onChange={e=>setClassification(e.target.value)}>{CLASSIFICATIONS.map(x=><option key={x}>{x}</option>)}</select></div>
        <div className="form-field"><label>PDF file (maximum 10 MB)</label><input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)} required /></div>
      </div>
      <div className="form-actions"><button type="submit" disabled={busy||!file}>{busy?"Uploading…":"Upload with shared pathway"}</button><button type="button" className="secondary-button" onClick={refresh} disabled={busy}>Refresh list</button></div>
      {result&&<div className="success-message action-feedback" role="status" aria-live="polite">{result.fallback?"Saved using the existing upload route (automatic fallback).":"Stored successfully"} · {result.documentId||result.id||"Document registered"}{result.sha256?" · SHA-256 "+result.sha256:""}{result.duplicateHashWarning?" · Duplicate hash warning":""}{result.requestId?" · Request "+result.requestId:""}</div>}
    </form>
    {notice&&<div className="success-message action-feedback" role="status">{notice}</div>}
    {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
    <div className="panel">
      <div className="panel-header"><div><strong>{documents.length} shared-pathway documents</strong><small style={{display:"block",marginTop:4}}>Only records visible under the signed-in identity's access policy are listed.</small></div></div>
      <div style={{display:"grid",gap:8}}>
        {documents.map(doc=><div key={doc.documentId||doc.id} style={{padding:12,border:"1px solid rgba(148,163,184,.25)",borderRadius:10}}>
          <strong>{doc.title||doc.fileName}</strong>
          <small style={{display:"block",marginTop:4}}>{doc.documentId||doc.id} · {doc.status} · {doc.classification||"Internal"}</small>
          <div className="form-actions">
            <button type="button" className="secondary-button" disabled={busy||doc.status!=="stored"} onClick={()=>act(openSharedDocument,doc.documentId||doc.id)}>Open</button>
            <button type="button" className="secondary-button" disabled={busy||doc.status!=="stored"} onClick={()=>act(downloadSharedDocument,doc.documentId||doc.id)}>Download</button>
            <button type="button" className="secondary-button" disabled={busy||doc.status!=="stored"} onClick={()=>act(sendSharedDocumentToSignature,doc.documentId||doc.id)}>Send to signature</button>
          </div>
        </div>)}
        {!documents.length&&<div className="auth-message">No shared-pathway documents are visible yet.</div>}
      </div>
    </div>
  </div>;
}
