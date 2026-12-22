import React,{useCallback,useEffect,useMemo,useRef,useState} from "react";
import {ensureMyProfileArchiveFolder,PROFILE_ARCHIVE_V2_UI_ENABLED,searchMyProfileArchive} from "../firebase/profileArchiveApi";
import "../styles/ProfileDocumentSearch.css";

const EMPTY={title:"",referenceNumber:"",documentType:"",fromDate:"",toDate:"",status:"",office:"",environment:""};
export default function ProfileDocumentSearch({enabled=PROFILE_ARCHIVE_V2_UI_ENABLED}){
 const [filters,setFilters]=useState(EMPTY),[results,setResults]=useState([]),[cursor,setCursor]=useState(null);\n const folderReadyRef=useRef(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[readMetrics,setReadMetrics]=useState(null);
 const effectiveFilters=useMemo(()=>({...filters}),[filters]);
 const load=useCallback(async(nextCursor="",append=false)=>{
  setBusy(true);setError("");
  try{
   if(!folderReadyRef.current){await ensureMyProfileArchiveFolder();folderReadyRef.current=true;}
   const page=await searchMyProfileArchive(effectiveFilters,nextCursor);
   setResults(old=>append?[...old,...page.results]:page.results);
   setCursor(page.nextCursor);setReadMetrics(page.readMetrics);
  }catch(e){setError(e?.message||"Profile document search is unavailable.");if(!append)setResults([]);setCursor(null);}
  finally{setBusy(false);}
 },[effectiveFilters]);
 useEffect(()=>{
  if(!enabled){setResults([]);setCursor(null);setError("");return;}
  const handle=window.setTimeout(()=>{void load("",false);},300);
  return()=>window.clearTimeout(handle);
 },[enabled,effectiveFilters,load]);
 const change=(field,value)=>setFilters(old=>({...old,[field]:value}));
 if(!enabled)return null;
 return <section className="irpa-profile-document-search" aria-labelledby="irpa-profile-document-search-title">
  <header className="irpa-profile-document-search__header">
   <h2 id="irpa-profile-document-search-title">My Profile Documents</h2>
   <p>Search documents filed in this profile. Results are restricted to documents your active access profile may read.</p>
  </header>
  <form className="irpa-profile-document-search__filters" onSubmit={event=>{event.preventDefault();void load("",false);}}>
   <label>Title<input value={filters.title} onChange={event=>change("title",event.target.value)} type="search" autoComplete="off"/></label>
   <label>Reference number<input value={filters.referenceNumber} onChange={event=>change("referenceNumber",event.target.value)} type="search" autoComplete="off"/></label>
   <label>Document type<input value={filters.documentType} onChange={event=>change("documentType",event.target.value)} list="irpa-profile-document-types"/></label>
   <datalist id="irpa-profile-document-types"><option value="INVOICE"/><option value="CASH_RECEIPT"/><option value="FUNDS_AVAILABILITY_CONFIRMATION"/><option value="EMERGENCY_LOAN_REQUEST"/></datalist>
   <label>From date<input value={filters.fromDate} onChange={event=>change("fromDate",event.target.value)} type="date"/></label>
   <label>To date<input value={filters.toDate} onChange={event=>change("toDate",event.target.value)} type="date"/></label>
   <label>Status<select value={filters.status} onChange={event=>change("status",event.target.value)}><option value="">Any visible status</option><option value="draft">Draft</option><option value="authorised">Authorised</option><option value="signed">Signed</option><option value="completed">Completed</option></select></label>
   <label>Office involved<input value={filters.office} onChange={event=>change("office",event.target.value)} type="search"/></label>
   <label>Environment<select value={filters.environment} onChange={event=>change("environment",event.target.value)}><option value="">TRIAL and ACTUAL</option><option value="TRIAL">TRIAL</option><option value="ACTUAL">ACTUAL</option></select></label>
   <div className="irpa-profile-document-search__actions"><button type="submit" disabled={busy}>{busy?"Searching…":"Search documents"}</button><button type="button" className="irpa-profile-document-search__secondary" onClick={()=>setFilters(EMPTY)} disabled={busy}>Clear filters</button></div>
  </form>
  {error&&<p className="irpa-profile-document-search__error" role="alert">{error}</p>}
  <div className="irpa-profile-document-search__results" aria-live="polite" aria-busy={busy}>
   <div className="irpa-profile-document-search__results-heading"><h3>Results</h3><span>{results.length} visible on loaded pages</span></div>
   {results.length===0&&!busy&&!error&&<p>No visible documents match these filters.</p>}
   {results.map(item=><article className="irpa-profile-document-search__item" key={item.id}>
    <h4>{item.title}</h4>
    <p>{item.referenceNumber} · {item.documentType} · {item.status}</p>
    <p>{item.date} · {item.office} · {item.environment}</p>
    <a href={item.recordLink} aria-label={"Open "+item.title}>Open document record</a>
   </article>)}
   {busy&&<p role="status">Loading profile document metadata…</p>}
   {cursor&&<button type="button" disabled={busy} onClick={()=>void load(cursor,true)}>Load next 20</button>}
  </div>
  {readMetrics&&<p className="irpa-profile-document-search__metrics">Firestore reads for last page: {readMetrics.totalReads}</p>}
 </section>;
}
