import React,{useState} from "react";
import { uploadSharedDocument } from "../firebase/sharedDocumentPathway";

const TYPES=["Governance","Finance","Procurement","Administrative","HR","Research","Research Archive","Policy and Strategic Plan","Project","Other"];
const CATEGORIES=["Finance Documents","Procurement Documents","Governance Documents","Administrative Documents","Administrator Documents","Research Documents","Policies and Strategic Plans"];
const CLASSIFICATIONS=["Public","Internal","Confidential","Restricted"];

export default function SharedDocumentUpload({onUploaded}) {
  const [file,setFile]=useState(null),[title,setTitle]=useState(""),[documentType,setDocumentType]=useState("Administrative"),[archiveCategory,setArchiveCategory]=useState("Administrative Documents"),[classification,setClassification]=useState("Internal"),[busy,setBusy]=useState(false),[result,setResult]=useState(null),[error,setError]=useState("");
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try {
      const response=await uploadSharedDocument({file,title,documentType,archiveCategory,classification});
      setResult(response); onUploaded?.(response);
    } catch (failure) { setError((failure.message||"Upload failed.")+(failure.code?" ["+failure.code+"]":"")+(failure.requestId?" · Request "+failure.requestId:"")); }
    finally { setBusy(false); }
  }
  return <form className="panel" onSubmit={submit} style={{marginBottom:14}}>
    <div className="form-grid">
      <div className="form-field"><label>Document Title</label><input value={title} onChange={e=>setTitle(e.target.value)} required /></div>
      <div className="form-field"><label>Document Type</label><select value={documentType} onChange={e=>setDocumentType(e.target.value)}>{TYPES.map(x=><option key={x}>{x}</option>)}</select></div>
      <div className="form-field"><label>Archive Category</label><select value={archiveCategory} onChange={e=>setArchiveCategory(e.target.value)}>{CATEGORIES.map(x=><option key={x}>{x}</option>)}</select></div>
      <div className="form-field"><label>Classification</label><select value={classification} onChange={e=>setClassification(e.target.value)}>{CLASSIFICATIONS.map(x=><option key={x}>{x}</option>)}</select></div>
      <div className="form-field"><label>PDF file (maximum 10 MB)</label><input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)} required /></div>
    </div>
    <div className="form-actions"><button type="submit" disabled={busy||!file}>{busy?"Uploading…":"Upload with shared pathway"}</button></div>
    {result&&<div className="success-message action-feedback" role="status">Stored successfully · {result.documentId} · SHA-256 {result.sha256}{result.duplicateHashWarning?" · Duplicate hash warning":""}</div>}
    {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  </form>;
}
