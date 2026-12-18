import React,{useEffect,useState}from"react";
import{getRecords,COLLECTIONS}from"../firebase/data";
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
export default function ExecutiveDirectorSupervisionLink(){
 const[open,setOpen]=useState(false),[director,setDirector]=useState(null),[state,setState]=useState("loading");
 useEffect(()=>{let live=true;getRecords(COLLECTIONS.employees).then(rows=>{if(!live)return;const matches=(rows||[]).filter(row=>activeEmployee(row)&&norm(currentAppointment(row).title)==="executivedirector"&&currentAppointment(row).current);if(matches.length===1){setDirector(matches[0]);setState("available")}else setState(matches.length>1?"ambiguous":"unavailable")}).catch(()=>{if(live)setState("unavailable")});return()=>{live=false}},[]);
 return <section aria-label="Executive Director supervisory profile" style={{margin:"12px 0",padding:14,border:"1px solid var(--border-color,#cbd5e1)",borderRadius:10,background:"var(--surface,#fff)",color:"var(--text-primary,#172033)"}}>
  <strong>Supervisory oversight</strong>
  <div style={{marginTop:6}}><strong>Supervised by:</strong> <button type="button" onClick={()=>setOpen(value=>!value)} aria-expanded={open} style={{border:0,padding:0,background:"transparent",color:"var(--link-color,#2563eb)",textDecoration:"underline",cursor:"pointer",font:"inherit"}}>Executive Director</button></div>
  {open&&<div role="region" aria-label="Current Executive Director Employee Register profile" style={{marginTop:10}}>
   <strong>Executive Director — Employee Register profile</strong>
   {state==="loading"&&<p role="status">Resolving the current Executive Director appointment…</p>}
   {state==="ambiguous"&&<p role="alert">More than one active current Executive Director appointment was returned. No arbitrary record has been selected.</p>}
   {state==="unavailable"&&<p>Current Executive Director profile details are unavailable under the current Employee Register read access.</p>}
   {director&&<dl style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:8}}>{[["Name",director.name||director.fullName],["Employee Number",director.employeeNumber],["Position",currentAppointment(director).title],["Department",director.department],["Unit",director.unit],["Official Email",director.email],["Employment Status",director.status||director.employmentStatus]].map(([label,value])=><div key={label}><dt>{label}</dt><dd style={{margin:0,fontWeight:600}}>{clean(value)||"—"}</dd></div>)}</dl>}
  </div>}
 </section>;
}
