import React,{useEffect,useMemo,useState} from "react";
import {addDoc,collection,getDocs,limit,orderBy,query,serverTimestamp} from "firebase/firestore";
import {auth,db} from "../firebase/config";
import GISPlotExtractor from "./GISPlotExtractor";
import IrpaFormOutputActions from "../documents/IrpaFormOutputActions.jsx";

const ROLES=["Administrator","GIS Officer","GIS Specialist","GIS Technician","Director Research","Research Manager","Research Officer","Director Environment","Environment Officer","Rangeland Officer","Director Field Operations","Field Assistant","Monitoring & Evaluation Officer","Project Officer","Executive Director"];
const clean=value=>String(value??"").trim();
const roleValues=value=>Array.isArray(value)?value.flatMap(roleValues):String(value||"").split(",").map(x=>x.trim()).filter(Boolean);
const localDateTime=value=>{const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)};
function isTrialDataMode(){try{const storage=window.sessionStorage;const environment=String(storage.getItem("irpaDataEnvironment")||"").toUpperCase();const target=storage.getItem("irpaDataEnvironmentTarget");const records=JSON.parse(storage.getItem("irpaPortalDataEntryVerifications")||"{}");const verification=records&&records["GIS Mapping"];const portalVerified=Boolean(verification&&verification.portal==="GIS Mapping"&&verification.environment===environment&&target==="GIS Mapping");const actualAccessVerified=storage.getItem("irpaActualDataAccessVerified")==="true";return !(portalVerified&&environment==="ACTUAL"&&actualAccessVerified)}catch{return true}}
export const GIS_COORDINATE_REFERENCE_SYSTEM=Object.freeze({name:"WGS 84",authority:"EPSG",code:4326,axisOrder:"latitude,longitude",coordinateFormat:"decimal degrees"});
export function validateWgs84Coordinates(latitude,longitude){if(!Number.isFinite(latitude)||latitude< -90||latitude>90)throw new Error("WGS 84 latitude must be between -90 and 90 degrees.");if(!Number.isFinite(longitude)||longitude< -180||longitude>180)throw new Error("WGS 84 longitude must be between -180 and 180 degrees.");return true;}
export function partitionGisMapEntries(entries=[]){
 const eligible=[],notPlotted=[];
 for(const entry of Array.isArray(entries)?entries:[]){
  const label=[entry.project,entry.locationName].filter(Boolean).join(" · ")||"Unnamed GIS record";
  const origin=String(entry.recordOrigin||"").trim().toUpperCase();
  if(origin!=="PRODUCTION"||entry.trialData===true||entry.isTrial===true){
   notPlotted.push({label,recordedAt:entry.recordedAt||"",reason:"Production provenance is not verified; trial or unclassified records are excluded."});
   continue;
  }
  if(entry.latitude===null||entry.latitude===undefined||entry.latitude===""||entry.longitude===null||entry.longitude===undefined||entry.longitude===""){
   notPlotted.push({label,recordedAt:entry.recordedAt||"",reason:"Missing latitude or longitude."});
   continue;
  }
  const latitude=Number(entry.latitude),longitude=Number(entry.longitude);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)){
   notPlotted.push({label,recordedAt:entry.recordedAt||"",reason:"Latitude or longitude is not numeric."});
   continue;
  }
  if(latitude< -90||latitude>90||longitude< -180||longitude>180){
   notPlotted.push({label,recordedAt:entry.recordedAt||"",reason:"Coordinates fall outside WGS 84 EPSG:4326 bounds."});
   continue;
  }
  eligible.push({recordOrigin:"PRODUCTION",trialData:false,isTrial:false,project:String(entry.project||""),activity:String(entry.activity||""),locationName:String(entry.locationName||""),recordedAt:String(entry.recordedAt||""),latitude,longitude});
 }
 return {eligible,notPlotted};
}
const styles={panel:{background:"var(--surface,#fff)",border:"1px solid var(--border-color,#d6dee8)",borderRadius:14,padding:16,minWidth:0},input:{width:"100%",boxSizing:"border-box",padding:"10px 12px",borderRadius:9,border:"1px solid var(--border-color,#cbd5e1)",background:"var(--input-bg,#fff)",color:"var(--text-primary,#172033)",font:"inherit"},label:{display:"grid",gap:6,fontSize:13,fontWeight:650},button:{padding:"10px 13px",borderRadius:9,border:"1px solid var(--border-color,#cbd5e1)",background:"var(--surface-elevated,#f8fafc)",color:"var(--text-primary,#172033)",font:"inherit",fontWeight:650,cursor:"pointer"}};
function Field({label,children}){return <label style={styles.label}><span>{label}</span>{children}</label>}
function googleMapUrl(entry){return "https://www.google.com/maps?q="+encodeURIComponent(entry.latitude+","+entry.longitude)+"&z=15&output=embed"}
function googleDirectionsUrl(entries){
 const ordered=[...entries].filter(x=>String(x.recordOrigin||"").toUpperCase()==="PRODUCTION"&&x.trialData!==true&&x.isTrial!==true&&Number.isFinite(Number(x.latitude))&&Number.isFinite(Number(x.longitude))&&Number(x.latitude)>=-90&&Number(x.latitude)<=90&&Number(x.longitude)>=-180&&Number(x.longitude)<=180).sort((a,b)=>String(a.recordedAt||"").localeCompare(String(b.recordedAt||"")));
 if(ordered.length<2)return "";
 const origin=ordered[0].latitude+","+ordered[0].longitude,destination=ordered.at(-1).latitude+","+ordered.at(-1).longitude;
 const waypoints=ordered.slice(1,-1).slice(0,9).map(x=>x.latitude+","+x.longitude).join("|");
 return "https://www.google.com/maps/dir/?api=1&origin="+encodeURIComponent(origin)+"&destination="+encodeURIComponent(destination)+(waypoints?"&waypoints="+encodeURIComponent(waypoints):"")+"&travelmode=driving";
}
export default function GISMappingPortal({profile,employee,admin=false,selectedAuthority=""}){
 const user=auth.currentUser;
 const [entries,setEntries]=useState([]),[selected,setSelected]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[submittedOutput,setSubmittedOutput]=useState(null);
 const [form,setForm]=useState({project:"",activity:"",locationName:"",latitude:"",longitude:"",accuracy:"",recordedAt:localDateTime(Date.now()),fieldTeam:"",notes:""});
 const actorRole=clean(selectedAuthority||profile?.role||employee?.role);
 const assignedUnit=clean(profile?.unit||employee?.unit);
 const canRecord=admin||ROLES.includes(actorRole)||["GIS & Remote Sensing Unit","GPS Field Data Unit","Spatial Data Management Unit"].includes(assignedUnit)||[...roleValues(profile?.roles),...roleValues(employee?.roles)].some(r=>ROLES.includes(r));
 async function load(){
  setLoading(true);setError("");
  try{
   const snap=await getDocs(query(collection(db,"gisFieldEntries"),orderBy("createdAt","desc"),limit(200)));
   const rows=snap.docs.map(d=>({id:d.id,...d.data()}));
   setEntries(rows);setSelected(current=>rows.find(x=>x.id===current?.id)||rows[0]||null);
  }catch(e){setError(e?.message||"Unable to load GIS field entries.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load()},[]);
 function change(e){const {name,value}=e.target;setForm(old=>({...old,[name]:value}));}
 function captureGPS(){
  setError("");setNotice("");
  if(!navigator.geolocation){setError("This device or browser does not provide GPS location access.");return;}
  setBusy(true);
  navigator.geolocation.getCurrentPosition(position=>{
   setForm(old=>({...old,latitude:String(position.coords.latitude),longitude:String(position.coords.longitude),accuracy:String(Math.round(position.coords.accuracy)),recordedAt:localDateTime(position.timestamp)}));
   setNotice("GPS coordinates captured from this device. Check the accuracy reading before saving.");
   setBusy(false);
  },e=>{setError(e.code===1?"Location permission was denied. Enable location permission or enter coordinates manually.":e.code===2?"The device could not determine its location. Move to an open area or enter coordinates manually.":"GPS request timed out. Try again or enter coordinates manually.");setBusy(false);},{enableHighAccuracy:true,timeout:20000,maximumAge:0});
 }
 async function save(e){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   if(!user?.uid)throw new Error("Sign in before recording field coordinates.");
   const latitude=Number(form.latitude),longitude=Number(form.longitude),accuracy=form.accuracy===""?null:Number(form.accuracy);
   validateWgs84Coordinates(latitude,longitude);
   if(accuracy!==null&&(!Number.isFinite(accuracy)||accuracy<0))throw new Error("GPS accuracy must be a non-negative number of metres.");
   if(!clean(form.project)||!clean(form.activity)||!clean(form.locationName))throw new Error("Project, field activity and location name are required.");
   const trial=isTrialDataMode();
   const payload={project:clean(form.project),activity:clean(form.activity),locationName:clean(form.locationName),latitude,longitude,accuracyMeters:accuracy,recordedAt:new Date(form.recordedAt||Date.now()).toISOString(),fieldTeam:clean(form.fieldTeam),notes:clean(form.notes),createdByUid:user.uid,createdByEmail:user.email||"",createdByName:clean(profile?.name||employee?.name||user.displayName||user.email),createdByRole:actorRole,recordOrigin:trial?"TRIAL":"PRODUCTION",trialData:trial,isTrial:trial,status:"RECORDED",createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
   const ref=await addDoc(collection(db,"gisFieldEntries"),payload);
    setSubmittedOutput({title:"IRPA Field GPS Entry",fields:[{label:"Project / Programme",value:payload.project},{label:"Field Activity",value:payload.activity},{label:"Location / Site Name",value:payload.locationName},{label:"Latitude (WGS 84)",value:payload.latitude},{label:"Longitude (WGS 84)",value:payload.longitude},{label:"GPS Accuracy (metres)",value:payload.accuracyMeters??"Not recorded"},{label:"Recorded At",value:payload.recordedAt},{label:"Field Team / Recorder",value:payload.fieldTeam},{label:"Observations / Notes",value:payload.notes},{label:"Data Origin",value:payload.recordOrigin},{label:"Record UID",value:ref.id},{label:"Status",value:payload.status}],reference:ref.id,qrValue:"IRPA-GIS-ENTRY-"+ref.id,issuedAt:new Date().toISOString(),status:payload.status});
   setNotice("GPS field entry saved. It is now available in the GIS map and field register.");
   setForm({project:"",activity:"",locationName:"",latitude:"",longitude:"",accuracy:"",recordedAt:localDateTime(Date.now()),fieldTeam:"",notes:""});
   await load();setSelected({id:ref.id,...payload});
  }catch(e){setError(e?.message||"Unable to save the GPS field entry.");}
  finally{setBusy(false);}
 }
 const selectedIsVisible=Boolean(selected&&visibleEntries.some(entry=>entry.id===selected.id));
 const selectedIsEligible=selectedIsVisible&&partitionGisMapEntries([selected]).eligible.length===1;
 const selectedMap=selectedIsEligible?googleMapUrl(selected):"";
 const projects=useMemo(()=>[...new Set(entries.map(x=>clean(x.project)).filter(Boolean))].sort(),[entries]);
 const [projectFilter,setProjectFilter]=useState("All"),[dateFrom,setDateFrom]=useState(""),[dateTo,setDateTo]=useState("");
 const projectEntries=useMemo(()=>entries.filter(x=>projectFilter==="All"||x.project===projectFilter),[entries,projectFilter]);
 const visibleEntries=useMemo(()=>projectEntries.filter(x=>{const recorded=String(x.recordedAt||"").slice(0,10);return(!dateFrom&&!dateTo)||Boolean(recorded)&&(!dateFrom||recorded>=dateFrom)&&(!dateTo||recorded<=dateTo)}),[projectEntries,dateFrom,dateTo]);
 const mapReadiness=useMemo(()=>{const readiness=partitionGisMapEntries(visibleEntries);const missingDates=(dateFrom||dateTo)?projectEntries.filter(x=>!String(x.recordedAt||"").trim()).map(x=>({label:[x.project,x.locationName].filter(Boolean).join(" · ")||"Unnamed GIS record",recordedAt:"",reason:"Missing recorded date; cannot evaluate the selected date filter."})):[];return {...readiness,notPlotted:[...readiness.notPlotted,...missingDates]};},[visibleEntries,projectEntries,dateFrom,dateTo]);
 const routeForVisible=useMemo(()=>googleDirectionsUrl(mapReadiness.eligible),[mapReadiness.eligible]);
 return <div className="page gis-mapping-page">
  <div className="page-header"><div><div className="brand-kicker">IRPA · GEOSPATIAL INFORMATION SYSTEMS</div><h1>GIS Mapping Portal</h1><p>Field GPS register, geospatial observations and Google Maps visualisation for IRPA projects.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" className="secondary-button" onClick={()=>void load()} disabled={loading||busy}>Refresh field entries</button>{routeForVisible&&<a className="secondary-button" href={routeForVisible} target="_blank" rel="noreferrer">Open field route in Google Maps</a>}</div></div>
  <div className="detail-grid" style={{marginBottom:16}}><div className="panel"><span>GPS entries loaded</span><strong>{entries.length}</strong></div><div className="panel"><span>Projects represented</span><strong>{projects.length}</strong></div><div className="panel"><span>Current data environment</span><strong>{isTrialDataMode()?"TRIAL":"ACTUAL"}</strong></div></div>
  {notice&&<div className="success-message action-feedback" role="status">{notice}</div>}{error&&<div className="error-message action-feedback" role="alert">{error}</div>}{submittedOutput&&<section className="panel" aria-label="Field GPS document copies"><h2>Saved field GPS record copies</h2><p className="panel-description">The output preserves the submitted coordinate reference system and TRIAL / PRODUCTION provenance; map eligibility remains governed by the GIS register.</p><IrpaFormOutputActions {...submittedOutput}/></section>}
  {canRecord&&<section className="panel"><div className="panel-header"><div><h2>Record Field GPS Entry</h2><span>Capture GPS from a mobile device or enter coordinates manually.</span></div><button type="button" className="secondary-button" onClick={captureGPS} disabled={busy}>Capture device GPS</button></div>
   <form onSubmit={save}><div className="form-grid">
    <Field label="Project / Programme"><input style={styles.input} name="project" value={form.project} onChange={change} required maxLength={160}/></Field>
    <Field label="Field activity"><input style={styles.input} name="activity" value={form.activity} onChange={change} required maxLength={160}/></Field>
    <Field label="Location / Site name"><input style={styles.input} name="locationName" value={form.locationName} onChange={change} required maxLength={160}/></Field>
    <Field label="Field team / recorder"><input style={styles.input} name="fieldTeam" value={form.fieldTeam} onChange={change} maxLength={160}/></Field>
    <Field label="Latitude (decimal degrees)"><input style={styles.input} name="latitude" type="number" step="any" min="-90" max="90" value={form.latitude} onChange={change} required/></Field>
    <Field label="Longitude (decimal degrees)"><input style={styles.input} name="longitude" type="number" step="any" min="-180" max="180" value={form.longitude} onChange={change} required/></Field>
    <Field label="GPS accuracy (metres)"><input style={styles.input} name="accuracy" type="number" min="0" step="any" value={form.accuracy} onChange={change}/></Field>
    <Field label="Date and time recorded"><input style={styles.input} name="recordedAt" type="datetime-local" value={form.recordedAt} onChange={change} required/></Field>
    <Field label="Observations / notes"><textarea style={{...styles.input,minHeight:84}} name="notes" value={form.notes} onChange={change} maxLength={2000}/></Field>
   </div><div className="form-actions"><button type="submit" disabled={busy}>{busy?"Saving GPS entry…":"Save GPS field entry"}</button></div></form>
  </section>}
  <GISPlotExtractor/>
  <section className="panel"><div className="panel-header"><div><h2>Field Locations Map</h2><span>Google Maps uses the saved GPS coordinates; select a field entry to centre the map.</span></div><div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><label style={{display:"flex",gap:6,alignItems:"center"}}>Project <select value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}><option>All</option>{projects.map(p=><option key={p}>{p}</option>)}</select></label><label style={{display:"flex",gap:6,alignItems:"center"}}>From <input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label><label style={{display:"flex",gap:6,alignItems:"center"}}>To <input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label></div></div>
   {selected&&<div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:12}}><strong>{selected.locationName}</strong><span>{selected.latitude}, {selected.longitude}</span><a href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(selected.latitude+","+selected.longitude)} target="_blank" rel="noreferrer">Open location in Google Maps</a></div>}
   {selectedMap?<iframe title="Google Map of selected IRPA field location" src={selectedMap} width="100%" height="420" style={{border:0,borderRadius:12}} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen/>:<p>Select a visible production entry with verified WGS 84 coordinates. Trial and unclassified records are excluded from mapping and routes.</p>}
   <div className="map-data-quality" aria-live="polite" style={{marginTop:12}}><strong>Multi-marker source readiness:</strong> {mapReadiness.eligible.length} production records have valid WGS 84 coordinates; {mapReadiness.notPlotted.length} are excluded from marker plotting.</div>{mapReadiness.notPlotted.length>0&&<details style={{marginTop:8}}><summary>Not plotted ({mapReadiness.notPlotted.length})</summary><ul>{mapReadiness.notPlotted.map((item,index)=><li key={index}><strong>{item.label}</strong>{item.recordedAt&&" · "+item.recordedAt} — {item.reason}</li>)}</ul></details>}
   {routeForVisible&&<p style={{marginTop:12}}>A route can be generated from {visibleEntries.length} saved GPS entries. <a href={routeForVisible} target="_blank" rel="noreferrer">Generate route in Google Maps</a>. Google Maps route links include the first and last chronological points and up to nine intermediate waypoints.</p>}
  </section>
  <section className="panel"><div className="panel-header"><div><h2>GPS Field Register</h2><span>{visibleEntries.length} of {entries.length} entries</span></div></div>
   {loading?<p>Loading GPS field entries…</p>:visibleEntries.length===0?<p>No GPS field entries match this project filter.</p>:<div className="table-wrapper"><table><thead><tr><th>Recorded</th><th>Project / Activity</th><th>Location</th><th>Latitude</th><th>Longitude</th><th>Accuracy</th><th>Data origin</th><th>Recorded by</th><th>Map</th></tr></thead><tbody>{visibleEntries.map(entry=><tr key={entry.id}><td>{entry.recordedAt?new Date(entry.recordedAt).toLocaleString():"—"}</td><td><strong>{entry.project}</strong><br/>{entry.activity}</td><td>{entry.locationName}</td><td>{entry.latitude}</td><td>{entry.longitude}</td><td>{entry.accuracyMeters==null?"—":entry.accuracyMeters+" m"}</td><td>{String(entry.recordOrigin||"UNCLASSIFIED").toUpperCase()}</td><td>{entry.createdByName||entry.createdByEmail||"—"}</td><td><button type="button" className="secondary-button" onClick={()=>setSelected(entry)}>View on map</button></td></tr>)}</tbody></table></div>}
  </section>
 </div>;
}
