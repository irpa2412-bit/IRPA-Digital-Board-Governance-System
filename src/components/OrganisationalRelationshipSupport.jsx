import React,{useEffect,useState}from"react";
import{getRecords,COLLECTIONS}from"../firebase/data";
import OrganisationalWorkingRelationships from "../pages/OrganisationalWorkingRelationships";

const clean=value=>String(value??"").trim();
const norm=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
function activeEmployee(row){
 const states=[row?.status,row?.employmentStatus,row?.registrationStatus].map(norm).filter(Boolean);
 return states.some(value=>["active","activated","registered"].includes(value))&&!states.some(value=>["inactive","suspended","former","terminated","archived"].includes(value));
}
function currentAppointment(row){
 const appointment=row?.currentAppointment&&typeof row.currentAppointment==="object"?row.currentAppointment:row;
 const title=appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||row?.role||row?.position||"";
 const start=appointment.effectiveFrom||appointment.startDate||row?.appointmentStartDate||row?.startDate;
 const end=appointment.effectiveTo||appointment.endDate||row?.appointmentEndDate||row?.endDate;
 const now=Date.now(),from=start?new Date(start).getTime():null,to=end?new Date(end).getTime():null;
 return {title,current:appointment.current!==false&&row?.appointmentCurrent!==false&&(!from||Number.isFinite(from)&&from<=now)&&(!to||Number.isFinite(to)&&to>=now)};
}
export default function OrganisationalRelationshipSupport({user,isAdmin=false,activePortal="",onNavigate}){
 const[open,setOpen]=useState(false),[executiveDirector,setExecutiveDirector]=useState(null),[profileState,setProfileState]=useState("loading");
 useEffect(()=>{
  let live=true;
  getRecords(COLLECTIONS.employees).then(rows=>{
   if(!live)return;
   const matches=(rows||[]).filter(row=>activeEmployee(row)&&norm(currentAppointment(row).title)==="executivedirector"&&currentAppointment(row).current);
   if(matches.length===1){setExecutiveDirector(matches[0]);setProfileState("available");}
   else if(matches.length>1){setExecutiveDirector(null);setProfileState("ambiguous");}
   else{setExecutiveDirector(null);setProfileState("unavailable");}
  }).catch(()=>{if(live){setExecutiveDirector(null);setProfileState("unavailable")}});
  return()=>{live=false};
 },[]);
 const openExecutiveDirectorProfile=()=>setOpen(true);
 return <section className="organisational-relationship-support" aria-label="Organisational working relationship support" style={{margin:"12px 0 16px",border:"1px solid var(--border-color,#cbd5e1)",borderRadius:12,background:"var(--surface,#fff)",color:"var(--text-primary,#172033)",overflow:"hidden"}}>
  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 14px",flexWrap:"wrap"}}>
   <div><strong>Organisational Working Relationships</strong><div style={{fontSize:12,marginTop:3,opacity:.85}}>Authenticated supervisory context · responsibilities · progress reporting · {activePortal||"IRPA portal"}</div><div style={{fontSize:13,marginTop:7}}><strong>Supervised by:</strong> <a href="#executive-director-profile" onClick={openExecutiveDirectorProfile} aria-controls="executive-director-profile">Executive Director</a></div></div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={()=>onNavigate?.("Authorization & Approvals")} style={{padding:"8px 12px",borderRadius:8,border:"1px solid var(--border-color,#94a3b8)",background:"var(--surface-elevated,#f8fafc)",color:"inherit",font:"inherit",fontWeight:650}}>Open Authorisation & Approval</button><button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} style={{padding:"8px 12px",borderRadius:8,border:"1px solid var(--border-color,#94a3b8)",background:"var(--surface-elevated,#f8fafc)",color:"inherit",font:"inherit",fontWeight:650}}>{open?"Close relationship support":"Open relationship support"}</button></div>
  </div>
  {open&&<div style={{borderTop:"1px solid var(--border-color,#cbd5e1)",padding:"8px 12px 12px"}}>
   <section id="executive-director-profile" className="auth-message" aria-label="Current Executive Director Employee Register profile" style={{marginBottom:12}}>
    <strong>Executive Director — Employee Register profile</strong>
    {profileState==="loading"&&<p role="status">Resolving the current Executive Director appointment…</p>}
    {profileState==="ambiguous"&&<p role="alert">More than one active current Executive Director appointment was returned. The profile link is not resolved to an arbitrary employee record.</p>}
    {profileState==="unavailable"&&<p>Current Executive Director profile details are unavailable under the current Employee Register read access.</p>}
    {executiveDirector&&<div className="detail-grid" style={{marginTop:8}}>{[["Name",executiveDirector.name||executiveDirector.fullName],["Employee Number",executiveDirector.employeeNumber],["Position",currentAppointment(executiveDirector).title],["Department",executiveDirector.department],["Unit",executiveDirector.unit],["Official Email",executiveDirector.email],["Employment Status",executiveDirector.status||executiveDirector.employmentStatus]].map(([label,value])=><div key={label}><span>{label}</span><strong>{clean(value)||"—"}</strong></div>)}</div>}
   </section>
   <OrganisationalWorkingRelationships user={user} isAdmin={isAdmin}/>
  </div>}
 </section>;
}
