import React,{useCallback,useEffect,useState} from "react";
import {getIdToken} from "firebase/auth";
import {auth} from "../../firebase/config";
import {getAccessAuthoritySession} from "../../firebase/data";
import {getGoogleDriveGatewayUrl} from "../../firebase/gatewayUrl";
import ElectronicStampWorkspace from "./ElectronicStampWorkspace.jsx";

const clean=value=>String(value??"").trim();
const formatDate=value=>{
  const date=new Date(value||"");
  return Number.isNaN(date.getTime())?"Date not recorded":new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Dar_es_Salaam",dateStyle:"medium",timeStyle:"short"}).format(date)+" EAT";
};

export default function CompletedDocumentStampingPanel({stampEnabled=false,activeAuthority="",stampImageUrl=""}){
  const [documents,setDocuments]=useState([]);
  const [selectedId,setSelectedId]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [loaded,setLoaded]=useState(false);
  const [offset,setOffset]=useState(0);
  const [total,setTotal]=useState(0);
  const limit=50;
  const selected=documents.find(item=>item.envelopeId===selectedId)||null;

  const load=useCallback(async(nextOffset=0)=>{
    setBusy(true);setError("");setMessage("");
    try{
      if(String(activeAuthority||"").trim()!=="Executive Director")throw new Error("Select Executive Director access authority before opening completed documents.");
      if(!auth.currentUser)throw new Error("Sign in again before accessing completed signed documents.");
      const session=await getAccessAuthoritySession();
      if(session?.authorityRole!=="Executive Director")throw new Error("The active access-authority session is not Executive Director.");
      const accessSession=clean(window.sessionStorage.getItem("irpaAccessAuthoritySessionId"));
      if(!accessSession)throw new Error("The Executive Director access-authority session is missing. Re-select Executive Director authority.");
      const token=await getIdToken(auth.currentUser);
      const gateway=clean(getGoogleDriveGatewayUrl()).replace(/\/$/,"");
      if(!gateway)throw new Error("The document Gateway is not configured.");
      const response=await fetch(gateway+"/api/electronic-stamp/completed?limit="+limit+"&offset="+nextOffset,{
        method:"GET",
        headers:{Authorization:"Bearer "+token,"x-irpa-access-session":accessSession,Accept:"application/json"},
        cache:"no-store"
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result?.ok!==true||!Array.isArray(result.documents))throw new Error(result?.error||("Completed-document list failed (HTTP "+response.status+")."));
      setDocuments(result.documents);
      setOffset(Number(result.offset||0));
      setTotal(Number(result.total||0));
      setSelectedId(current=>result.documents.some(item=>item.envelopeId===current)?current:"");
      setLoaded(true);
      setMessage(result.documents.length?"Completed signed documents loaded. Opening one verifies its canonical signing seal and original PDF hash before stamp placement.":"No eligible completed signed documents were returned for stamping.");
    }catch(failure){
      setError(failure?.message||"Unable to load completed signed documents.");
      setLoaded(false);
    }finally{setBusy(false);}
  },[activeAuthority]);

  useEffect(()=>{
    if(activeAuthority==="Executive Director")void load(0);
    else{setDocuments([]);setSelectedId("");setLoaded(false);setError("");setMessage("");}
  },[activeAuthority,load]);

  return <section className="panel" aria-labelledby="completed-document-stamping-heading" style={{marginTop:14}}>
    <div className="panel-header">
      <div>
        <h2 id="completed-document-stamping-heading">Completed Documents · Stamp Placement</h2>
        <span>Open an institutionally completed signed PDF and place the Executive Director's saved stamp without modifying the signed original.</span>
      </div>
      <button type="button" className="secondary-button" onClick={()=>load(0)} disabled={busy}>{busy?"Loading…":"Refresh completed documents"}</button>
    </div>
    <p className="muted">The Gateway only lists ACTUAL completed envelopes with all required signers recorded as signed and completion references present. Opening a document re-verifies its signature chain and canonical PDF SHA-256.</p>
    {!stampEnabled&&<div className="auth-message" role="note">The stamp image is not currently enabled. Upload or enable the saved stamp above before applying a stamp. You may still review the completed-document list.</div>}
    {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
    {message&&<p className="muted" role="status">{message}</p>}
    {loaded&&documents.length>0&&<>
      <div className="form-grid" style={{marginTop:12}}>
        <div className="form-field">
          <label htmlFor="completed-stamp-document">Select completed signed document</label>
          <select id="completed-stamp-document" value={selectedId} onChange={event=>setSelectedId(event.target.value)}>
            <option value="">Choose a completed document…</option>
            {documents.map(item=><option key={item.envelopeId} value={item.envelopeId}>{item.reference||item.documentId||item.envelopeId} · {item.title||item.fileName||"Completed document"} · {formatDate(item.completedAt)}</option>)}
          </select>
        </div>
        <div className="form-field">
          <label>Completed records</label>
          <strong>{total} eligible · showing {Math.min(limit,Math.max(0,total-offset))} on this page</strong>
        </div>
      </div>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginTop:10}}>
        <button type="button" className="secondary-button" disabled={busy||offset===0} onClick={()=>load(Math.max(0,offset-limit))}>Previous 50</button>
        <span className="muted">Page {Math.floor(offset/limit)+1} of {Math.max(1,Math.ceil(total/limit))}</span>
        <button type="button" className="secondary-button" disabled={busy||offset+limit>=total} onClick={()=>load(offset+limit)}>Next 50</button>
      </div>
      {selected&&<div className="auth-message" style={{marginTop:12}}>
        <strong>{selected.title||selected.fileName||"Completed signed document"}</strong>
        <span style={{display:"block"}}>{selected.reference||selected.documentId||selected.envelopeId} · Completed {formatDate(selected.completedAt)}</span>
        <span style={{display:"block"}}>The stamp will be stored as a separate immutable version in the document owner's My Documents. The original signing record, signature values, audit chain and original PDF remain unchanged.</span>
      </div>}
      {selected&&<ElectronicStampWorkspace key={selected.envelopeId} envelopeId={selected.envelopeId} title={selected.title||selected.fileName||"Completed signed document"} stampImageUrl={stampImageUrl}/>}
    </>}
    {loaded&&documents.length===0&&<p className="muted">No completed documents are currently eligible for stamp placement.</p>}
  </section>;
}
