// @role-capability governance-archive-read
// @role-capability finance-archive-read
// @role-capability procurement-archive-read
import React,{useEffect,useMemo,useState}from"react";
import{addDoc,collection,doc,getDoc,getDocs,query,serverTimestamp,setDoc,where}from"firebase/firestore";
import{auth,db,firebaseConfig}from"../firebase/config";
import{getIdToken}from"firebase/auth";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import{getAccessAuthoritySession}from"../firebase/data";
import FormTemplateAuthorisationPanel from "../authorization/FormTemplateAuthorisationPanel.jsx";
import IrpaFormOutputActions from "../documents/IrpaFormOutputActions.jsx";
import{requestAuthorityChainInquiry,getAdministrativeAppointments,createAdministrativeAppointment,revokeAdministrativeAppointment}from"../firebase/authorityChainGatewayApi";
import{uploadBytes,ref,storage}from"../firebase/signatureStorage";
import StaffFormWorkflowSettings from "./StaffFormWorkflowSettings";
import PcuExecutiveAuthorizationExtension from "./PcuExecutiveAuthorizationExtension";
import BankOperationsAdminPanel from "./BankOperationsAdminPanel.jsx";
import BankOperationsOperatorAccess from "./BankOperationsOperatorAccess.jsx";
import{provisionAdministrativePersonnelArchive,downloadAdministrativePersonnelDocument}from"../firebase/personnelArchiveStorage";
import{runPersonnelArchiveStage}from"./personnelArchiveTimeout.mjs";
import{DEFAULT_STAMP_INK,recolorStampPixels}from"../../shared/stampInk.mjs";

const EMPLOYEE_DOCS=["Application","Curriculum Vitae","Academic / Professional Qualifications","Shortlisting Assessment","Interview Results","Selection Justification","Appointment Approval","Appointment Letter","Signed Employment Contract","Performance Appraisal","Leave Record","Disciplinary Record","Official Correspondence","Training / Professional Development","Resignation / Termination","Handover / Clearance","Other Employment Record"];
const BOARD_DOCS=["Nomination / Appointment","Acceptance of Appointment","Professional Profile / CV","Qualifications","Board Tenure / Renewal","Conflict-of-Interest Declaration","Confidentiality Undertaking","Board Induction / Orientation","Attendance / Participation","Resignation / Replacement","Other Board Record"];
const EMPLOYEE_REQUIRED=["Application","Curriculum Vitae","Academic / Professional Qualifications","Shortlisting Assessment","Interview Results","Selection Justification","Appointment Letter","Signed Employment Contract"];
const BOARD_REQUIRED=["Nomination / Appointment","Acceptance of Appointment","Qualifications","Conflict-of-Interest Declaration","Confidentiality Undertaking"];
const blank={particulars:"",physicalAddress:"",postalAddress:"",emailAddress:"",phone:"",registrationNumber:"",titleOccupation:"",institutionalDesignation:"",department:"",unit:"",appointmentDate:"",tenureStart:"",tenureEnd:"",status:"Active",nationality:"",notes:"",seniorityRank:"",documentApprovalAvailable:true};
const clean=v=>String(v??"").trim();
const safeId=v=>clean(v).replace(/[^A-Za-z0-9_-]/g,"-").slice(0,100);
function roleValues(...values){return values.flatMap(v=>Array.isArray(v)?v:clean(v).split(",")).map(clean).filter(Boolean);}
function activeRecord(r){return ["Active","Activated","Registered"].includes(clean(r?.status))||["Active","Activated","Registered"].includes(clean(r?.employmentStatus))||clean(r?.registrationStatus)==="Activated";}
function firestoreRestValue(value){
 if(value===null)return{nullValue:null};
 if(typeof value==="boolean")return{booleanValue:value};
 if(typeof value==="number")return Number.isInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return{arrayValue:{values:value.map(firestoreRestValue)}};
 if(value&&typeof value==="object")return{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,firestoreRestValue(item)]))}};
 return{stringValue:String(value)};
}
async function createAdministrativeProfileIfMissing(refDoc,profile){
 if(!auth.currentUser)throw new Error("Authentication is required to create the administrative profile before its first read.");
 const token=await getIdToken(auth.currentUser);
 const projectId=String(firebaseConfig.projectId||"").trim();
 if(!projectId||!token)throw new Error("The authenticated Firebase project or ID token is unavailable.");
 const now=new Date().toISOString();
 const payload={...profile,createdAt:now,updatedAt:now};
 const fields=Object.fromEntries(Object.entries(payload).map(([key,value])=>[
  key,(key==="createdAt"||key==="updatedAt")?{timestampValue:value}:firestoreRestValue(value)
 ]));
 const name="projects/"+projectId+"/databases/(default)/documents/administrativeProfiles/"+refDoc.id;
 const response=await fetch("https://firestore.googleapis.com/v1/projects/"+projectId+"/databases/(default)/documents:commit",{
  method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify({writes:[{update:{name,fields},currentDocument:{exists:false}}]})
 });
 if(response.ok)return true;
 let error={};try{error=await response.json();}catch{}
 const status=String(error?.error?.status||"");
 const code=Number(error?.error?.code||response.status);
 if(response.status===409||status==="FAILED_PRECONDITION"||status==="ALREADY_EXISTS"||code===9)return false;
 throw new Error("Administrative Profile create-before-read failed (HTTP "+response.status+"): "+String(error?.error?.message||status||"Firestore denied the create-only write")+". No Firestore rules were changed.");
}
function PortalCoreLinks(){
 const targets=["Finance Portfolio","Procurement","Members & Personnel"];
 const labels={"Finance Portfolio":"Finance Portal","Procurement":"Procurement Portal","Members & Personnel":"Members & Employees Portal","Administrative Profiles & Archives":"Administrative Profiles & Archives Portal"};
 return <section className="panel" aria-label="Connected institutional portals"><div className="panel-header"><div><h2>Connected institutional portals</h2><p className="panel-description">Opening a destination is subject to the current authenticated module registry and the destination portal's own access controls.</p></div></div><div className="form-actions">{targets.map(target=><button key={target} type="button" className="secondary-button" onClick={()=>window.dispatchEvent(new CustomEvent("irpa:navigate",{detail:{module:target}}))}>{labels[target]||target}</button>)}</div></section>;
}

export default function AdministrativeProfiles({profile,employee,admin=false,selectedAuthority="",user}){
 const[employees,setEmployees]=useState([]),[members,setMembers]=useState([]),[selectedType,setSelectedType]=useState("EMPLOYEE"),[selectedRecord,setSelectedRecord]=useState(""),[selectedProfile,setSelectedProfile]=useState(null),[form,setForm]=useState(blank),[documents,setDocuments]=useState([]),[docType,setDocType]=useState(""),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[search,setSearch]=useState(""),[stampFile,setStampFile]=useState(null),[stampPreview,setStampPreview]=useState(""),[stampEnabled,setStampEnabled]=useState(false),[stampExists,setStampExists]=useState(false),[stampBusy,setStampBusy]=useState(false),[stampError,setStampError]=useState(""),[stampMessage,setStampMessage]=useState(""),[stampDiagnostics,setStampDiagnostics]=useState([]),[stampTroubleshooting,setStampTroubleshooting]=useState(false),[stampOriginalBlob,setStampOriginalBlob]=useState(null),[stampInkMode,setStampInkMode]=useState("light-blue"),[stampInkColor,setStampInkColor]=useState(DEFAULT_STAMP_INK),[stampInkDirty,setStampInkDirty]=useState(false),[stampSessionVerified,setStampSessionVerified]=useState(false);const[directoryPage,setDirectoryPage]=useState(1),[archivePage,setArchivePage]=useState(1),[archiveCategoryFilter,setArchiveCategoryFilter]=useState("ALL"),[archiveSearch,setArchiveSearch]=useState("");const[profileChecklistView,setProfileChecklistView]=useState("OUTSTANDING");const[archiveDiagnostics,setArchiveDiagnostics]=useState([]),[archiveUncertain,setArchiveUncertain]=useState(false);const runArchiveStage=(stage,operation)=>runPersonnelArchiveStage(stage,operation,{onStage:item=>{setArchiveDiagnostics(old=>[...old,item].slice(-20));if(item.status==="TIMED_OUT")setArchiveUncertain(true);}});
 const [approverEmployees,setApproverEmployees]=useState([]),[paymentSheetEmployees,setPaymentSheetEmployees]=useState([]),[initiatorEmployees,setInitiatorEmployees]=useState([]),[approverDocumentTypes,setApproverDocumentTypes]=useState([]),[approverDelegations,setApproverDelegations]=useState([]),[approverHistory,setApproverHistory]=useState([]),[approverForm,setApproverForm]=useState({employeeUid:"",grantType:"APPROVER",portal:"BOTH",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""}),[approverEditId,setApproverEditId]=useState(""),[approverBusy,setApproverBusy]=useState(false),[approverError,setApproverError]=useState(""),[approverMessage,setApproverMessage]=useState(""),[approverAuthorisationVerified,setApproverAuthorisationVerified]=useState(false);
 const [pcuAuthorityContext,setPcuAuthorityContext]=useState(null),[pcuContextLoading,setPcuContextLoading]=useState(false),[pcuContextError,setPcuContextError]=useState("");
  const [profileOutput,setProfileOutput]=useState(null),[appointmentOutput,setAppointmentOutput]=useState(null),[approverOutput,setApproverOutput]=useState(null);
 const [appointmentRows,setAppointmentRows]=useState([]),[appointmentLoading,setAppointmentLoading]=useState(false),[appointmentBusy,setAppointmentBusy]=useState(false),[appointmentError,setAppointmentError]=useState(""),[appointmentMessage,setAppointmentMessage]=useState("");
 const [appointmentForm,setAppointmentForm]=useState({positionUid:"",effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:"",scopeText:"",limits:"",appointmentLetterDocumentUid:""});
 const uid=auth.currentUser?.uid||user?.uid||"";
 useEffect(()=>{
  let active=true;
  const verifySession=async()=>{
   if(String(selectedAuthority||"").trim()!=="Executive Director"){if(active)setStampSessionVerified(false);return;}
   try{const session=await getAccessAuthoritySession();if(active)setStampSessionVerified(session?.authorityRole==="Executive Director");}
   catch{if(active)setStampSessionVerified(false);}
  };
  verifySession();
  window.addEventListener("focus",verifySession);
  return()=>{active=false;window.removeEventListener("focus",verifySession)};
 },[selectedAuthority,uid]);
 const roles=roleValues(selectedAuthority,profile?.role,profile?.roles,profile?.assignedRoles,employee?.role,employee?.roles,employee?.assignedRoles);
 const isExecutive=String(selectedAuthority||"").trim()==="Executive Director"&&roles.includes("Executive Director");
 const canEmployee=admin||isExecutive||roles.some(r=>["Director Human Resources","HR Manager","HR Officer"].includes(r));
 const canBoard=admin||isExecutive||roles.some(r=>["Board Secretary","Secretary to the Board"].includes(r));
 const permitted=canEmployee||canBoard;
 useEffect(()=>{let active=true;setAppointmentRows([]);setAppointmentError("");setAppointmentMessage("");if(selectedProfile?.subjectUid&&canEmployee){setAppointmentLoading(true);getAdministrativeAppointments(selectedProfile.subjectUid).then(result=>{if(active)setAppointmentRows(Array.isArray(result.appointments)?result.appointments:[]);}).catch(error=>{if(active)setAppointmentError((error.code?error.code+": ":"")+(error.message||"Unable to load appointment register."));}).finally(()=>{if(active)setAppointmentLoading(false);});}return()=>{active=false;};},[selectedProfile?.subjectUid,canEmployee]);
 const stampApi=async(action,{method="POST",body=null,contentType="application/octet-stream"}={})=>{
   const started=performance.now();
   const url=getGoogleDriveGatewayUrl()+"/api/admin-profile/"+action;
   const requestId=Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);
   const base={id:requestId,timestamp:new Date().toISOString(),method,endpoint:"/api/admin-profile/"+action,status:"pending",elapsedMs:0,outcome:"Request started"};
   setStampDiagnostics(items=>[...items,base].slice(-20));
   const updateDiagnostic=patch=>setStampDiagnostics(items=>items.map(item=>item.id===requestId?{...item,...patch}:item));
   const pendingTimer=window.setTimeout(()=>updateDiagnostic({status:"pending >15s",elapsedMs:Math.round(performance.now()-started),outcome:"Request is taking longer than expected"}),15000);
   try{
     if(!auth.currentUser)throw new Error("Authentication is missing. Sign in again before managing the Executive Director stamp.");
     let token;
     try{token=await getIdToken(auth.currentUser);}catch{throw new Error("Your authentication token could not be refreshed. Sign in again and retry.");}
     if(!token)throw new Error("Your authentication token is missing. Sign in again and retry.");
     let accessSession="";try{accessSession=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
     const response=await fetch(url,{method,headers:{Authorization:"Bearer "+token,...(accessSession?{"x-irpa-access-session":accessSession}:{}),...(body?{"Content-Type":contentType}:{}),...(action==="set-stamp-ink"?{"x-irpa-stamp-ink-mode":stampInkMode,"x-irpa-stamp-ink-color":stampInkColor}:{})},body});
     window.clearTimeout(pendingTimer);
     updateDiagnostic({status:response.status,elapsedMs:Math.round(performance.now()-started),outcome:response.ok?"Request completed successfully":"Request was refused by the server"});
     if(!response.ok){
       const error=new Error("Stamp image request failed (HTTP "+response.status+").");
       error.status=response.status;throw error;
     }
     return response;
   }catch(error){
     window.clearTimeout(pendingTimer);
     updateDiagnostic({status:error?.status??"error",elapsedMs:Math.round(performance.now()-started),outcome:error?.status?"Request failed with HTTP "+error.status:"Request failed before a response was received"});
     throw error;
   }
 };
 async function approverApi(method="GET",payload=null){
  if(!auth.currentUser)throw new Error("Sign in again before managing approver authorisations.");
  const token=await getIdToken(auth.currentUser);
  let sessionId="";try{sessionId=String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")||"").trim()}catch{}
  const response=await fetch(getGoogleDriveGatewayUrl()+"/api/admin-profile/approver-authorisations",{method,headers:{Authorization:"Bearer "+token,...(sessionId?{"x-irpa-access-session":sessionId}:{}),...(payload?{"Content-Type":"application/json"}:{})},body:payload?JSON.stringify(payload):undefined});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||"Approver authorisation request failed.");
  return result;
 }
 async function loadApproverAuthorisations(){
  try{const result=await approverApi("GET");setApproverEmployees(result.employees||[]);setPaymentSheetEmployees(result.paymentSheetEmployees||[]);setInitiatorEmployees(result.initiatorEmployees||[]);setApproverDocumentTypes(result.documentTypes||[]);setApproverDelegations(result.delegations||[]);setApproverHistory(result.history||[]);setApproverAuthorisationVerified(true);setApproverError("");}
  catch(error){setApproverAuthorisationVerified(false);setApproverError(error?.message||"Unable to load approver authorisations.");}
 }
 useEffect(()=>{if(isExecutive&&stampSessionVerified)loadApproverAuthorisations();else{setApproverAuthorisationVerified(false);setApproverEmployees([]);setPaymentSheetEmployees([]);setInitiatorEmployees([]);setApproverDocumentTypes([]);setApproverDelegations([]);setApproverHistory([]);}},[isExecutive,stampSessionVerified,uid]);
 async function saveApproverAuthorisation(e){
  e.preventDefault();setApproverBusy(true);setApproverError("");setApproverMessage("");
  try{const result=await approverApi("POST",{action:approverEditId?"edit":"grant",recordId:approverEditId||undefined,...approverForm});const savedDelegation=result.delegation||result.record||result;setApproverOutput({title:"IRPA Approver Delegation Record",fields:[{label:"Delegation UID",value:savedDelegation.id||savedDelegation.recordId||approverEditId||"Recorded"},{label:"Officer UID",value:approverForm.employeeUid},{label:"Grant Type",value:approverForm.grantType},{label:"Portal Scope",value:approverForm.portal},{label:"Document Types",value:(approverForm.docTypes||[]).join(", ")},{label:"Effective From",value:approverForm.effectiveFrom},{label:"Effective To",value:approverForm.effectiveTo},{label:"Gateway Record",value:"Authoritative delegation record — verify current status through Gateway"}],reference:savedDelegation.id||savedDelegation.recordId||approverForm.employeeUid,qrValue:"IRPA-APPROVER-DELEGATION-"+(savedDelegation.id||savedDelegation.recordId||approverForm.employeeUid),issuedAt:new Date().toISOString(),status:"DELEGATION RECORD SAVED — GATEWAY REMAINS AUTHORITATIVE"});setApproverMessage(approverEditId?"Delegation updated.":"Delegation granted.");setApproverEditId("");setApproverForm(old=>({...old,employeeUid:""}));await loadApproverAuthorisations();}
  catch(error){setApproverError(error?.message||"Unable to save delegation.");}
  finally{setApproverBusy(false);}
 }
 async function changeApproverDelegation(recordId,action){
  setApproverBusy(true);setApproverError("");setApproverMessage("");
  try{await approverApi("POST",{action,recordId});setApproverMessage(action==="revoke"?"Delegation revoked immediately.":"Delegation ended immediately.");await loadApproverAuthorisations();}
  catch(error){setApproverError(error?.message||"Unable to update delegation.");}
  finally{setApproverBusy(false);}
 }
 async function renderStampPreview(blob,mode=stampInkMode,color=stampInkColor){
   const bitmap=await createImageBitmap(blob);
   const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
   const context=canvas.getContext("2d",{willReadFrequently:true});context.drawImage(bitmap,0,0);bitmap.close();
   if(mode!=="original"){
     const pixels=context.getImageData(0,0,canvas.width,canvas.height);
     pixels.data.set(recolorStampPixels(pixels,color,mode));context.putImageData(pixels,0,0);
   }
   return new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Unable to render the stamp ink preview.")),"image/png"));
 }
 async function loadStampImage(){
   setStampError("");
   try{const response=await stampApi("stamp-image",{method:"GET"});const blob=await response.blob();setStampOriginalBlob(blob);const mode=response.headers.get("x-irpa-stamp-ink-mode")||"light-blue",color=response.headers.get("x-irpa-stamp-ink-color")||DEFAULT_STAMP_INK;setStampInkMode(mode);setStampInkColor(color);const preview=await renderStampPreview(blob,mode,color),url=URL.createObjectURL(preview);setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return url;});setStampInkDirty(false);setStampEnabled(response.headers.get("x-irpa-stamp-enabled")==="true");setStampExists(true);if(response.headers.get("x-irpa-stamp-ink-saved")!=="true"){try{await stampApi("set-stamp-ink",{body:preview,contentType:"image/png"});setStampMessage("Default light-blue stamp ink saved. Original uploaded image remains unchanged.");}catch(error){setStampInkDirty(true);setStampError("Default light-blue ink preview is ready, but its derived image could not be saved: "+(error?.message||"Gateway error"));}}return true;}
   catch(error){setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return "";});setStampExists(false);setStampEnabled(false);if(error?.status!==404)setStampError(error?.message||"Unable to retrieve the stored stamp image.");return false;}
 }
 async function saveStampInk(sourceBlob=stampOriginalBlob){
   if(!sourceBlob)return;
   setStampBusy(true);setStampError("");setStampMessage("Applying stamp ink preview and saving settings…");
   try{
     const rendered=await renderStampPreview(sourceBlob,stampInkMode,stampInkColor);
     const response=await stampApi("set-stamp-ink",{body:rendered,contentType:"image/png"});
     const result=await response.json().catch(()=>({}));
     if(result.ok!==true)throw new Error(result.error||"The Gateway did not confirm the stamp ink setting.");
     const url=URL.createObjectURL(rendered);setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return url;});
     setStampInkDirty(false);setStampMessage("Stamp ink setting saved. Original uploaded image remains unchanged.");
   }catch(error){setStampError(error?.message||"Unable to save the stamp ink setting.");setStampMessage("");}
   finally{setStampBusy(false);}
 }
 async function previewStampInk(mode,color){
   setStampInkMode(mode);setStampInkColor(color);setStampInkDirty(true);
   if(!stampOriginalBlob)return;
   try{const rendered=await renderStampPreview(stampOriginalBlob,mode,color);const url=URL.createObjectURL(rendered);setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return url;});}
   catch(error){setStampError(error?.message||"Unable to render the stamp ink preview.");}
 }
 async function manageStamp(action){
   setStampBusy(true);setStampError("");setStampMessage(action==="upload"?"Uploading stamp image…":"");
   try{
     if(action==="upload"){
       if(!stampFile)throw new Error("Choose a PNG or JPEG image first.");
       setStampMessage("Uploading stamp image…");
       const stampContentType=stampFile.type||(/\.png$/i.test(stampFile.name)?"image/png":"image/jpeg");
       const response=await stampApi("upload-stamp-image",{body:stampFile,contentType:stampContentType});
       const result=await response.json().catch(()=>({}));
       if(result.ok!==true||result.enabled!==true)throw new Error(result.error||"The Gateway did not confirm that the stamp image was stored and enabled.");
       setStampFile(null);
       const refreshed=await loadStampImage();
       if(!refreshed)throw new Error("Upload succeeded, but the stored stamp preview could not be refreshed. Use View stored image and check the displayed error.");
       setStampExists(true);
       setStampEnabled(true);
       setStampMessage("Stamp image uploaded, stored and enabled. Preview refreshed.");
     }else{
       const response=await stampApi(action+"-stamp-image");
       const result=await response.json().catch(()=>({}));
       if(result.ok!==true)throw new Error(result.error||"The Gateway did not confirm the stamp image change.");
       if(action==="remove"){setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return "";});setStampExists(false);setStampEnabled(false);setStampMessage("Executive Director stamp image removed.");}
       if(action==="disable"){setStampEnabled(false);await loadStampImage();setStampMessage("Executive Director stamp image disabled.");}
     }
   }catch(error){setStampError(error?.message||"The stamp image operation was refused.");setStampMessage("");}
   finally{setStampBusy(false);}
 }
 useEffect(()=>{if(isExecutive)loadStampImage();else{setStampPreview(old=>{if(old)URL.revokeObjectURL(old);return "";});setStampExists(false);setStampEnabled(false);}},[isExecutive]);
 const sourceRecords=selectedType==="EMPLOYEE"?employees:members;
 const availableRecords=useMemo(()=>sourceRecords.filter(r=>{
   const isBoard=r.boardMember===true||r.role==="Board Member"||Boolean(r.boardPosition);
   if(selectedType==="BOARD_MEMBER"&&!isBoard)return false;
   if(selectedType==="EMPLOYEE"&&isBoard)return false;
   const subjectUid=clean(r.uid);
   const subjectEmail=clean(r.email).toLowerCase();
   return subjectUid!==uid&&subjectEmail!==clean(auth.currentUser?.email).toLowerCase()&&(!search||[r.name,r.email,r.employeeNumber,r.memberNumber,r.role,r.boardPosition].join(" ").toLowerCase().includes(search.toLowerCase()));
 }).sort((a,b)=>clean(a.name).localeCompare(clean(b.name))),[sourceRecords,selectedType,uid,search]);
 const directoryPageSize=10,directoryPageCount=Math.max(1,Math.ceil(availableRecords.length/directoryPageSize));
 const visibleDirectoryRecords=availableRecords.slice((directoryPage-1)*directoryPageSize,directoryPage*directoryPageSize);
 useEffect(()=>setDirectoryPage(1),[selectedType,search]);
 const visibleArchiveDocuments=useMemo(()=>{const q=archiveSearch.trim().toLowerCase();return documents.filter(item=>(archiveCategoryFilter==="ALL"||item.documentCategory===archiveCategoryFilter)&&(!q||[item.title,item.fileName,item.documentCategory].some(value=>String(value||"").toLowerCase().includes(q)))).sort((a,b)=>clean(b.uploadedAt).localeCompare(clean(a.uploadedAt)));},[documents,archiveCategoryFilter,archiveSearch]);
 const archivePageSize=10,archivePageCount=Math.max(1,Math.ceil(visibleArchiveDocuments.length/archivePageSize));
 const profileRequiredCategories=selectedProfile?(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_REQUIRED:BOARD_REQUIRED):[];
 const uploadedRequiredCategories=profileRequiredCategories.filter(category=>documents.some(d=>d.documentCategory===category));
 const outstandingRequiredCategories=profileRequiredCategories.filter(category=>!uploadedRequiredCategories.includes(category));
 const visibleChecklistCategories=profileChecklistView==="OUTSTANDING"?outstandingRequiredCategories:uploadedRequiredCategories;
 useEffect(()=>setProfileChecklistView("OUTSTANDING"),[selectedProfile?.id]);
 const pagedArchiveDocuments=visibleArchiveDocuments.slice((archivePage-1)*archivePageSize,archivePage*archivePageSize);
 useEffect(()=>setArchivePage(1),[archiveCategoryFilter,archiveSearch,selectedProfile?.id]);

 async function load(){
   setError("");
   if(!permitted){setError("This administrative records workspace is restricted to Director of Finance and Administration (interim HR custodian), designated HR records custodians, the Board Secretary, Executive Director and system administrators.");return}
   try{
     const [e,m]=await Promise.all([canEmployee?getDocs(collection(db,"employees")):Promise.resolve({docs:[]}),canBoard?getDocs(collection(db,"members")):Promise.resolve({docs:[]})]);
     setEmployees(e.docs.map(d=>({id:d.id,...d.data()})));
     setMembers(m.docs.map(d=>({id:d.id,...d.data()})));
     // Do not list administrativeProfiles: the read rule also requires subjectEmail to differ from the caller,
     // which cannot be combined with the subjectUid inequality in a Firestore list query.
     // chooseRecord() reads the deterministic profile document directly so rules evaluate its full record.
   }catch(e){setError(e?.message||"Unable to load administrative personnel registers.");}
 }
 useEffect(()=>{if(canBoard&&!canEmployee)setSelectedType("BOARD_MEMBER");else if(canEmployee&&!canBoard)setSelectedType("EMPLOYEE");},[canEmployee,canBoard]);
 useEffect(()=>{load();},[uid,permitted,canEmployee,canBoard]);
 async function chooseRecord(record){
   if(archiveUncertain){setError("A personnel archive stage timed out. Refresh this page and verify the profile/archive before retrying; the remote operation may still complete.");return}
   setError("");setMessage("");setBusy(true);
   try{
     const type=selectedType;
     const id=type+"-"+safeId(record.id);
     const subjectUid=clean(record.uid);
     if(!subjectUid)throw new Error("This register entry has no verified Firebase Authentication UID. Complete UID reconciliation before creating its administrative profile or archive.");
     if(subjectUid===uid||clean(record.email).toLowerCase()===clean(auth.currentUser?.email).toLowerCase())throw new Error("Profile owners cannot access their own administrative profile or archive.");
     const refDoc=doc(db,"administrativeProfiles",id);
     const base={
       recordType:type,subjectRecordId:record.id,subjectUid,uid:subjectUid,subjectEmail:clean(record.email).toLowerCase(),
       particulars:clean(record.name),physicalAddress:clean(record.address||record.physicalAddress),
       postalAddress:clean(record.postalAddress),emailAddress:clean(record.email).toLowerCase(),phone:clean(record.phone),
       registrationNumber:clean(type==="EMPLOYEE"?record.employeeNumber:record.memberNumber),
       titleOccupation:clean(record.occupation||record.profession||record.title),
       institutionalDesignation:clean(type==="EMPLOYEE"?record.role:(record.boardPosition||record.role)),
       department:clean(record.department),unit:clean(record.unit),appointmentDate:clean(record.appointmentDate||record.startDate),
       tenureStart:clean(record.termStart||record.startDate),tenureEnd:clean(record.termEnd),
       status:clean(record.status||record.employmentStatus||"Active"),nationality:clean(record.nationality),
       custodian:type==="BOARD_MEMBER"?"Board Secretary":"Director of Finance and Administration (interim HR custodian)",
       sourceRegister:type==="BOARD_MEMBER"?"members":"employees",updatedAt:new Date().toISOString(),
       seniorityRank:"",documentApprovalAvailable:true
     };
     await runArchiveStage("PROFILE_CREATE_IF_MISSING",()=>createAdministrativeProfileIfMissing(refDoc,{...base,createdByUid:uid,archiveStatus:"NOT_PROVISIONED"}));
     const snap=await runArchiveStage("PROFILE_READ_AFTER_CREATE",()=>getDoc(refDoc));
     if(!snap.exists())throw new Error("The administrative profile was not readable after the create-only write. Check the existing Firestore read rule; no rules were changed.");
     const storedUid=clean(snap.data()?.subjectUid);
     if(storedUid&&storedUid!==subjectUid&&storedUid!==clean(record.id))throw new Error("This administrative profile is linked to a different registered UID. Automatic correction is blocked pending identity-conflict review.");
     if(storedUid!==subjectUid)await runArchiveStage("REGISTERED_UID_RECONCILIATION",()=>setDoc(refDoc,{subjectUid,uid:subjectUid,uidReconciledAt:serverTimestamp(),uidReconciliationSource:type==="BOARD_MEMBER"?"members":"employees"},{merge:true}));
     const latest=await runArchiveStage("PROFILE_READ_AFTER_RECONCILIATION",()=>getDoc(refDoc));
     const value={id,...latest.data()};
     setSelectedProfile(value);
     setForm({...blank,...Object.fromEntries(Object.keys(blank).map(k=>[k,value[k]??base[k]??blank[k]]))});
     const ds=await runArchiveStage("ARCHIVE_INBOX_READ",()=>getDocs(query(collection(db,"administrativeProfileDocuments"),where("profileId","==",id))));
     setDocuments(ds.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>clean(b.uploadedAt).localeCompare(clean(a.uploadedAt))));
     setPcuAuthorityContext(null);setPcuContextError("");setPcuContextLoading(true);
     try{
       const context=await requestAuthorityChainInquiry({
         requesterPortal:"ADMINISTRATIVE_PROFILES",sourcePortal:"PCU",tenantId:"irpa",
         subjectUid, purpose:"Distribute PCU position, mandate, reporting and duty context to the selected Administrative Profile",
         requestedFields:["authorityContext","subjectIdentityLinks","appointmentIdentityLinks","officerProfileDistribution"]
       });
       setPcuAuthorityContext(context?.data||null);
     }catch(contextError){setPcuContextError(contextError?.code?contextError.code+": "+(contextError.message||"Gateway inquiry failed"):contextError?.message||"PCU context is unavailable.");}
     finally{setPcuContextLoading(false);}

 
   }catch(e){setError(e?.message||"Unable to open the administrative profile.");}
   finally{setBusy(false);}
 }
 async function saveProfile(e){
   e.preventDefault();if(!selectedProfile)return;
   if(clean(selectedProfile.subjectUid)===uid||clean(selectedProfile.subjectRecordId)===uid){setError("Profile owners cannot administer their own profile.");return}
   if(!clean(form.particulars)||!clean(form.physicalAddress)||!clean(form.emailAddress)||!clean(form.registrationNumber)||!clean(form.titleOccupation)||!clean(form.institutionalDesignation)){setError("Complete particulars, physical address, email address, employment/registration number, title/occupation and institutional designation.");return}
   if(selectedProfile.recordType==="EMPLOYEE"&&/director/i.test(clean(form.institutionalDesignation))&&clean(form.seniorityRank)&&(!Number.isSafeInteger(Number(form.seniorityRank))||Number(form.seniorityRank)<1)){setError("Director seniority rank must be a positive whole number. Rank 1 is the most senior.");return}
   setBusy(true);setError("");setMessage("");
   try{
     const payload={...form,updatedAt:serverTimestamp(),updatedByUid:uid};
     await setDoc(doc(db,"administrativeProfiles",selectedProfile.id),payload,{merge:true});
     await addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,recordType:selectedProfile.recordType,subjectRecordId:selectedProfile.subjectRecordId,action:"ADMINISTRATIVE_PROFILE_UPDATED",actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()});
     setProfileOutput({title:"IRPA Administrative Profile — "+String(selectedProfile.name||selectedProfile.particulars||selectedProfile.subjectRecordId||"Officer"),fields:[{label:"Record Type",value:selectedProfile.recordType},{label:"Registered Person",value:selectedProfile.name||selectedProfile.particulars},{label:"Person UID",value:selectedProfile.subjectUid||"Not verified"},{label:"Source Register UID",value:selectedProfile.subjectRecordId||""},...Object.entries(form).map(([key,value])=>({label:key.replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase()),value}))],reference:selectedProfile.subjectRecordId||selectedProfile.id,qrValue:"IRPA-ADMIN-PROFILE-"+selectedProfile.id,issuedAt:new Date().toISOString(),status:"ADMINISTRATIVE PROFILE UPDATED — NOT AN AUTHORITY GRANT"});
     setSelectedProfile(old=>({...old,...form}));setMessage("Administrative profile saved. Existing individual workspace profile was not modified.");await load();
   }catch(e){setError(e?.message||"Unable to save administrative profile.");}finally{setBusy(false);}
 }
 async function submitAppointment(e){
   e.preventDefault();if(!selectedProfile?.subjectUid)return;
   const scope=appointmentForm.scopeText.split(",").map(value=>value.trim()).filter(Boolean);
   if(!appointmentForm.positionUid||!appointmentForm.effectiveFrom||!scope.length||!appointmentForm.appointmentLetterDocumentUid.trim()){setAppointmentError("Enter the exact Position UID, effective-from date, one or more exact action scopes, and the stamped Appointment Letter Document UID.");return;}
   setAppointmentBusy(true);setAppointmentError("");setAppointmentMessage("");
   try{
     const result=await createAdministrativeAppointment({
       personUid:selectedProfile.subjectUid,positionUid:appointmentForm.positionUid,
       effectiveFrom:appointmentForm.effectiveFrom,effectiveTo:appointmentForm.effectiveTo||null,
       scope,limits:appointmentForm.limits.trim(),
       appointmentLetterDocumentUid:appointmentForm.appointmentLetterDocumentUid.trim()
     });
     setAppointmentRows(old=>[{...result.appointment},...old]);
     setAppointmentOutput({title:"IRPA Administrative Appointment Record",fields:[{label:"Appointment UID",value:result.appointment.appointmentUid},{label:"Person UID",value:selectedProfile.subjectUid},{label:"Position UID",value:result.appointment.positionUid},{label:"Effective From",value:result.appointment.effectiveFrom},{label:"Effective To",value:result.appointment.effectiveTo||"Open"},{label:"Action Scope",value:(result.appointment.scope||scope).join(", ")},{label:"Appointment Limits",value:result.appointment.limits||appointmentForm.limits||"None recorded"},{label:"Appointment Letter Document UID",value:result.appointment.appointmentLetterDocumentUid},{label:"Status",value:result.appointment.status||"REGISTERED"}],reference:result.appointment.appointmentUid,qrValue:"IRPA-APPOINTMENT-"+result.appointment.appointmentUid,issuedAt:new Date().toISOString(),status:result.appointment.status||"REGISTERED"});
     setAppointmentForm(current=>({...current,effectiveTo:"",scopeText:"",limits:"",appointmentLetterDocumentUid:""}));
     setAppointmentMessage("Appointment registered through Gateway. System-generated Appointment UID: "+result.appointment.appointmentUid);
   }catch(error){setAppointmentError((error.code?error.code+": ":"")+(error.message||"Unable to register appointment."));}
   finally{setAppointmentBusy(false);}
 }
 async function revokeAppointment(item){
   if(!selectedProfile?.subjectUid||!item?.appointmentUid)return;
   setAppointmentBusy(true);setAppointmentError("");setAppointmentMessage("");
   try{
     const result=await revokeAdministrativeAppointment(selectedProfile.subjectUid,item.appointmentUid);
     setAppointmentRows(old=>old.map(row=>row.appointmentUid===item.appointmentUid?result.appointment:row));
     setAppointmentMessage("Appointment "+item.appointmentUid+" was revoked through Gateway.");
   }catch(error){setAppointmentError((error.code?error.code+": ":"")+(error.message||"Unable to revoke appointment."));}
   finally{setAppointmentBusy(false);}
 }
 async function downloadDocument(item){
   if(archiveUncertain){setError("A personnel archive stage timed out. Refresh this page and verify the archive before retrying.");return}
   if(!selectedProfile)return;
   setBusy(true);setError("");setMessage("");
   try{
     const result=await runArchiveStage("DRIVE_DOCUMENT_DOWNLOAD",()=>downloadAdministrativePersonnelDocument({profileId:selectedProfile.id,documentId:item.id,fileId:item.fileId}));
     const binary=atob(result.base64),bytes=new Uint8Array(binary.length);
     for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
     const blob=new Blob([bytes],{type:result.contentType||item.contentType||"application/octet-stream"});
     const url=URL.createObjectURL(blob),anchor=document.createElement("a");
     anchor.href=url;anchor.download=result.fileName||item.fileName||"IRPA-personnel-record";
     document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
     await runArchiveStage("DOWNLOAD_AUDIT_WRITE",()=>addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,documentId:item.id,recordType:selectedProfile.recordType,action:"ADMINISTRATIVE_DOCUMENT_DOWNLOADED",actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()}));
     setMessage("Document retrieved through the authenticated Gateway and download access recorded.");
   }catch(e){setError(e?.message||"Unable to retrieve this restricted personnel record.");}finally{setBusy(false);}
 }
 async function uploadDocument(e){
   e.preventDefault();if(archiveUncertain){setError("A personnel archive stage timed out. Refresh this page and verify the archive before retrying.");return}if(!selectedProfile||!file||!docType)return;
   if(clean(selectedProfile.subjectUid)===uid||clean(selectedProfile.subjectRecordId)===uid){setError("Profile owners cannot administer their own archive.");return}
   if(file.size<1||file.size>10*1024*1024){setError("Each file must be between 1 byte and 10 MB.");return}
   setBusy(true);setError("");setMessage("");
   try{
     let archive=selectedProfile.archiveFolderId?{folderId:selectedProfile.archiveFolderId}:null;
     if(!archive){
       archive=await runArchiveStage("DRIVE_ARCHIVE_FOLDER_PROVISION",()=>provisionAdministrativePersonnelArchive({recordType:selectedProfile.recordType,recordId:selectedProfile.subjectRecordId,subjectUid:selectedProfile.subjectUid,subjectEmail:selectedProfile.subjectEmail,displayName:selectedProfile.particulars,registrationNumber:selectedProfile.registrationNumber}));
       await runArchiveStage("ARCHIVE_FOLDER_PROFILE_UPDATE",()=>setDoc(doc(db,"administrativeProfiles",selectedProfile.id),{archiveFolderId:archive.folderId,archiveFolderName:archive.folderName,archivePath:archive.archivePath,archiveStatus:"PROVISIONED",archiveProvisionedAt:serverTimestamp(),archiveProvisionedByUid:uid},{merge:true}));
     }
     const target=ref(storage,"administrative-personnel/"+selectedProfile.recordType.toLowerCase()+"/"+safeId(selectedProfile.id)+"/"+Date.now()+"_"+safeId(file.name));
     const uploaded=await runArchiveStage("DRIVE_FILE_UPLOAD",()=>uploadBytes(target,file,{contentType:file.type||"application/octet-stream",purpose:"IRPA Personnel Archive",folderId:archive.folderId,ownerUid:selectedProfile.subjectUid,documentId:selectedProfile.id}));
     const meta=uploaded.metadata||{};
     const row={profileId:selectedProfile.id,recordType:selectedProfile.recordType,subjectRecordId:selectedProfile.subjectRecordId,subjectUid:selectedProfile.subjectUid,documentCategory:docType,title:clean(file.name),fileName:clean(file.name),contentType:clean(file.type||"application/octet-stream"),fileSize:file.size,fileId:meta.fileId||target.fileId||"",webViewLink:meta.webViewLink||"",storageProvider:"Google Drive",classification:selectedProfile.recordType==="BOARD_MEMBER"?"CONFIDENTIAL":"RESTRICTED",uploadedByUid:uid,uploadedByEmail:auth.currentUser?.email||"",uploadedAt:new Date().toISOString(),createdAt:serverTimestamp()};
     const created=await runArchiveStage("DOCUMENT_REGISTER_WRITE",()=>addDoc(collection(db,"administrativeProfileDocuments"),row));
     await runArchiveStage("UPLOAD_AUDIT_WRITE",()=>addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,documentId:created.id,recordType:selectedProfile.recordType,action:"ADMINISTRATIVE_DOCUMENT_UPLOADED",documentCategory:docType,actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()}));
     setDocuments(old=>[{id:created.id,...row},...old]);setFile(null);setDocType("");e.target.reset();setMessage("Document uploaded to the restricted Google Drive personnel archive and registered in the administrative profile.");
   }catch(e){setError(e?.message||"Unable to upload the personnel record.");}finally{setBusy(false);}
 }
 if(!permitted)return <div className="page">
  <FormTemplateAuthorisationPanel/>
  <div className="panel"><h1>Administrative Profiles &amp; Archives</h1><p>This workspace is restricted to designated HR records custodians, the Board Secretary, Executive Director and system administrators. The separate form-template approval control above is shown only when the Gateway verifies the current ED or a valid ED delegate with the dedicated form-template scope.</p></div>
 </div>;
 return <div className="page members-personnel-page">
  <div className="page-header"><div><span className="eyebrow">RESTRICTED INSTITUTIONAL RECORDS</span><h1>Administrative Profiles &amp; Archives</h1><p>Separate administrative records. Existing member and employee workspaces are not modified by this module.</p></div></div>
  <section className="panel" aria-label="Connected institutional workflows"><div className="panel-header"><div><h2>Connected institutional workflows</h2><p className="panel-description">PCU remains authoritative for positions, reporting relationships, mandates and duty assignments. Administrative Profiles records verified personnel and appointments. Authorization &amp; Approvals remains authoritative for action-specific decisions.</p></div></div><div className="form-actions"><button type="button" className="secondary-button" onClick={()=>window.dispatchEvent(new CustomEvent("irpa:navigate",{detail:{module:"Authorization & Approvals"}}))}>Open Authorization &amp; Approvals</button></div></section><PortalCoreLinks/>
  <FormTemplateAuthorisationPanel/>
  {isExecutive&&stampSessionVerified&&<div className="panel"><div className="panel-header"><div><h2>Executive Director electronic stamp</h2><span>Manage the institutional stamp image used by document stamping.</span></div></div>
   <div className="form-grid"><div className="form-field"><label>Upload / replace stamp image (PNG or JPEG)</label><input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" data-irpa-no-gate onChange={e=>{setStampFile(e.target.files?.[0]||null);setStampError("");setStampMessage(e.target.files?.[0]?"Ready to upload: "+e.target.files[0].name:"");}}/><small>Image type is verified by the Gateway from its file signature. The original upload is retained unchanged.</small></div><div className="form-field"><label>Stored stamp status</label><strong>{stampExists?(stampEnabled?"Enabled":"Disabled"):"No stored image"}</strong></div><div className="form-field"><label>Ink colour</label><select value={stampInkMode} onChange={e=>previewStampInk(e.target.value,stampInkColor)}><option value="light-blue">Light blue (default)</option><option value="original">Original colours</option><option value="custom">Custom</option></select></div>{stampInkMode==="custom"&&<div className="form-field"><label>Custom ink colour</label><input type="color" value={stampInkColor} onChange={e=>previewStampInk("custom",e.target.value)}/></div>}</div>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}><button type="button" onClick={()=>manageStamp("upload")} disabled={stampBusy||!stampFile}>{stampBusy?(stampFile?"Uploading…":"Processing…"):"Upload / Replace"}</button><button type="button" className="secondary-button" onClick={loadStampImage} disabled={stampBusy}>View stored image</button><button type="button" className="secondary-button" onClick={saveStampInk} disabled={stampBusy||!stampOriginalBlob||!stampInkDirty}>Save ink setting</button><button type="button" className="secondary-button" onClick={()=>manageStamp("disable")} disabled={stampBusy||!stampExists||!stampEnabled}>Disable stamp</button><button type="button" className="secondary-button" onClick={()=>manageStamp("remove")} disabled={stampBusy||!stampExists}>Remove stamp</button></div>
   {stampError&&<details className="stamp-technical-details" style={{marginTop:10}}>
    <summary>Show technical details</summary>
    <p>Last stamp request: {stampDiagnostics.at(-1)?.status||"unavailable"}; {stampDiagnostics.at(-1)?.elapsedMs??0} ms. No credentials or authorization values are retained.</p>
   </details>}
   {stampError&&<div style={{marginTop:8}}>
    <button type="button" className="secondary-button" onClick={()=>setStampTroubleshooting(value=>!value)} aria-expanded={stampTroubleshooting}>Troubleshooting</button>
    {stampTroubleshooting&&<section className="panel" style={{marginTop:8}}>
     <strong>Sanitised request history</strong>
     {stampDiagnostics.length?<ul aria-live="polite">{stampDiagnostics.map(item=><li key={item.id}>{item.timestamp} · {item.method} {item.endpoint} · {String(item.status)} · {item.elapsedMs} ms · {item.outcome}</li>)}</ul>:<p>No stamp requests recorded.</p>}
    </section>}
   </div>}
   {stampPreview&&<div style={{marginTop:14}}><img src={stampPreview} alt="Stored Executive Director stamp" style={{display:"block",maxWidth:260,maxHeight:160,objectFit:"contain",border:"1px solid var(--border-color, #ccc)",padding:8,borderRadius:8}}/></div>}
   {stampError&&<div className="error-message action-feedback" role="alert">{stampError}</div>}{stampMessage&&<div className="success-message action-feedback" role="status">{stampMessage}</div>}
  </div>}
  {isExecutive&&approverAuthorisationVerified&&<StaffFormWorkflowSettings/>}
  {isExecutive&&stampSessionVerified&&<PcuExecutiveAuthorizationExtension user={user||auth.currentUser} isExecutive={isExecutive} verified={stampSessionVerified}/>}
  {isExecutive&&stampSessionVerified&&<BankOperationsAdminPanel/>}
  <BankOperationsOperatorAccess/>
  {isExecutive&&stampSessionVerified&&approverAuthorisationVerified&&<section className="panel" aria-labelledby="approver-authorisation-heading" style={{minWidth:0,overflowWrap:"anywhere"}}>
   <div className="panel-header"><div><h2 id="approver-authorisation-heading">Approver Authorisation</h2><span>Executive Director-controlled delegations sourced from the Employee Register. Eligibility is rechecked by the Gateway on every request.</span></div></div>
   <h3>Delegation powers catalogue</h3>
   <p>Catalogue entries below are derived from the Worker-provided document types and the existing APPROVER / INITIATOR delegation model. Creating, editing, ending and revoking remains restricted to the active Executive Director authority. Confidential Payment Sheet authority is APPROVER-only: the Worker offers current Employee Register appointments for an explicit Payment Sheet-only ED delegation, without a separate post-title list; Board Secretary-only appointments remain excluded.</p>
   <div className="table-responsive"><table><thead><tr><th>Power</th><th>Portal</th><th>Scope</th><th>Delegation</th></tr></thead><tbody>
    {approverDocumentTypes.filter(item=>["PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","PAYMENT_VOUCHER","DONOR_INVOICE_FUND_REQUEST","DONOR_INVOICE","INVOICE","EXPENSE_CLAIM_TRAVEL_AUTHORISATION","PETTY_CASH_IMPREST_VOUCHER","PETTY_CASH_VOUCHER","DONOR_FINANCIAL_REPORT","PAYMENT_SHEET"].includes(item.value)).map(item=><React.Fragment key={item.value}>
     {item.value!=="INVOICE"&&<tr><td>{item.portal==="DOCUMENTS"?"Document issuance approval":item.portal==="FINANCE"?"Finance approval / payment":item.portal==="PROCUREMENT"?"Procurement review / PO approval":"Management approval"} — {item.label}</td><td>{item.portal}</td><td>{item.value}</td><td>APPROVER — enabled</td></tr>}
     {(item.portal==="FINANCE"||item.value==="DONOR_INVOICE"||item.value==="INVOICE")&&<tr><td>Initiate financial issuance — {item.label}</td><td>{item.portal}</td><td>{item.value}</td><td>INITIATOR — enabled</td></tr>}
    </React.Fragment>)}
    
    <tr><td>General governance workflow approval</td><td>Authorisation</td><td>Per-item reviewer / approver assignment</td><td>Per-item assignment (existing) — ED assigns the reviewer / approver in each workflow</td></tr>
    <tr><td>Operational Signature authorisation</td><td>Signature</td><td colSpan="2">Not in the delegation catalogue — signing authority is set per document (protected signing code).</td></tr>\n    <tr><td>Executive Director accounting-officer status</td><td>All portals</td><td>Accounting-officer office</td><td>LOCKED — non-delegable statutory / institutional office</td></tr>
    <tr><td>Board-level acts</td><td>Board</td><td>Resolutions, minutes, policies and strategic plans</td><td>LOCKED — Board authority remains separate</td></tr>
    <tr><td>Sub-delegation</td><td>All portals</td><td>Delegated powers</td><td>LOCKED — no sub-delegation</td></tr>
    <tr><td>Board Secretary operational approval</td><td>All operational portals</td><td>Operational approvals</td><td>LOCKED — Board Secretary has no operational approval</td></tr>
   </tbody></table></div>
   <form onSubmit={saveApproverAuthorisation} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,220px),1fr))",gap:12,minWidth:0}}>
    <div className="form-field"><label htmlFor="approver-grant-type">Grant type</label><select id="approver-grant-type" value={approverForm.grantType||"APPROVER"} onChange={e=>setApproverForm(old=>({...old,grantType:e.target.value,employeeUid:"",docTypes:e.target.value==="INITIATOR"?(old.docTypes||[]).filter(value=>value!=="PAYMENT_SHEET"):old.docTypes}))}><option value="APPROVER">Approver</option><option value="INITIATOR">Initiator</option></select></div>
    <div className="form-field"><label htmlFor="approver-employee">Eligible employee</label><select id="approver-employee" required value={approverForm.employeeUid} onChange={e=>setApproverForm(old=>({...old,employeeUid:e.target.value}))}><option value="">Select from Employee Register</option>{(approverForm.grantType==="INITIATOR"?initiatorEmployees:(approverForm.docTypes||[]).length===1&&approverForm.docTypes[0]==="PAYMENT_SHEET"&&["FINANCE","BOTH"].includes(approverForm.portal)?paymentSheetEmployees:approverEmployees).map(person=><option key={person.uid} value={person.uid}>{person.name} · {person.position}</option>)}</select></div>
    <div className="form-field"><label htmlFor="approver-scope">Portal scope</label><select id="approver-scope" value={approverForm.portal} onChange={e=>setApproverForm(old=>({...old,portal:e.target.value}))}><option value="DOCUMENTS">Documents</option><option value="FINANCE">Finance</option><option value="PROCUREMENT">Procurement</option><option value="BOTH">All portals</option></select></div>
    <div className="form-field"><label htmlFor="approver-doctype">Document types</label><select id="approver-doctype" multiple size={Math.min(6,Math.max(3,approverDocumentTypes.length))} value={approverForm.docTypes||[]} onChange={e=>setApproverForm(old=>{const selected=Array.from(e.target.selectedOptions).map(option=>option.value);return {...old,employeeUid:"",docTypes:selected.includes("*")?["*"]:selected.filter(value=>value!=="*")}})} aria-describedby="approver-doctype-help">{approverDocumentTypes.filter(item=>!(approverForm.grantType==="INITIATOR"&&item.value==="PAYMENT_SHEET")&&(item.value==="*"||approverForm.portal==="BOTH"||item.portal===approverForm.portal)).map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select><small id="approver-doctype-help">Select one or more types supplied by the Worker.</small></div>
    <div className="form-field"><label htmlFor="approver-start">Start date</label><input id="approver-start" type="date" required value={approverForm.effectiveFrom} onChange={e=>setApproverForm(old=>({...old,effectiveFrom:e.target.value}))}/></div>
    <div className="form-field"><label htmlFor="approver-end">End date</label><input id="approver-end" type="date" required value={approverForm.effectiveTo} onChange={e=>setApproverForm(old=>({...old,effectiveTo:e.target.value}))}/></div>
    <div className="form-field" style={{display:"flex",alignItems:"end",gap:8,flexWrap:"wrap"}}><button type="submit" disabled={approverBusy||!approverForm.employeeUid||!approverForm.effectiveTo||!approverForm.docTypes.length}>{approverBusy?"Saving…":approverEditId?"Save changes":"Grant authorisation"}</button>{approverEditId&&<button type="button" className="secondary-button" onClick={()=>{setApproverEditId("");setApproverForm({employeeUid:"",grantType:"APPROVER",portal:"BOTH",docTypes:["PAYMENT_VOUCHER"],effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:""});}}>Cancel edit</button>}</div>
   </form>
   {approverError&&<div className="error-message action-feedback" role="alert">{approverError}</div>}{approverMessage&&<div className="success-message action-feedback" role="status">{approverMessage}</div>}{approverOutput&&<section className="panel" aria-label="Approver delegation document copies"><h3>Delegation record copies</h3><p className="panel-description">The Gateway remains authoritative for effective delegation scope, status and revocation.</p><IrpaFormOutputActions {...approverOutput}/></section>}
   <h3>Current delegations</h3>
   {approverDelegations.length===0?<p>No active delegation records.</p>:<div style={{display:"grid",gap:10,minWidth:0}}>{approverDelegations.map(item=><article key={item.id} style={{border:"1px solid var(--border-color, #cbd5e1)",borderRadius:10,padding:12,minWidth:0,overflowWrap:"anywhere"}}><strong>{item.employeeName||item.employeeUid}</strong><div>{item.grantType||"Approver"} · {item.portal} · {(item.docTypes||[]).includes("*")?"All Documents":(item.docTypes||[]).map(type=>type==="*"?"All Documents":type).join(", ")}</div><div>{String(item.effectiveFrom||"").slice(0,10)} to {String(item.effectiveTo||"").slice(0,10)}</div>{!item.eligible&&<p role="alert" style={{color:"var(--danger, #b91c1c)"}}>Employee is no longer eligible. Reassign this delegation.</p>}<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}><button type="button" className="secondary-button" disabled={approverBusy} onClick={()=>{setApproverEditId(item.id);setApproverForm({employeeUid:item.eligible?item.employeeUid:"",grantType:item.grantType||"APPROVER",portal:item.portal,docTypes:item.docTypes||[],effectiveFrom:String(item.effectiveFrom).slice(0,10),effectiveTo:String(item.effectiveTo).slice(0,10)});}}>Edit / Reassign</button><button type="button" className="secondary-button" disabled={approverBusy} onClick={()=>changeApproverDelegation(item.id,"end")}>End early</button><button type="button" className="secondary-button" disabled={approverBusy} onClick={()=>changeApproverDelegation(item.id,"revoke")}>Revoke</button></div></article>)}</div>}
   <h3>Authorisation history</h3>{approverHistory.length===0?<p>No authorisation changes recorded.</p>:<ul style={{paddingInlineStart:20,overflowWrap:"anywhere"}}>{approverHistory.map((item,i)=><li key={item.id||i}>{item.action} · approver {item.approverUid} · {item.portal} · {(item.docTypes||[]).join(", ")} · {String(item.createdAt||"")}</li>)}</ul>}
  </section>}
  <div className="panel"><div className="panel-header"><div><h2>Administrative record directory</h2><span>Profile owners are excluded from their own administrative records and archives.</span></div></div>
   <div className="form-grid"><div className="form-field"><label>Record category</label><select value={selectedType} onChange={e=>{setSelectedType(e.target.value);setSelectedRecord("");setSelectedProfile(null);setDocuments([])}}><option value="EMPLOYEE" disabled={!canEmployee}>Employee HR records</option><option value="BOARD_MEMBER" disabled={!canBoard}>Board Member records</option></select></div><div className="form-field"><label>Search register</label><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, number, designation or email"/></div></div>
   <div className="panel" style={{marginTop:12}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"center"}}><div><h3 style={{margin:"0 0 4px"}}>{selectedType==="EMPLOYEE"?"Employee HR profile inbox":"Board-member profile inbox"}</h3><small>{availableRecords.length} matching registered profiles · displaying {visibleDirectoryRecords.length} per page</small></div><span className="eyebrow">REGISTERED PROFILES</span></div>
    {visibleDirectoryRecords.length?<div style={{display:"grid",gap:8,marginTop:10}}>{visibleDirectoryRecords.map(r=><article key={r.id} className="panel" style={{margin:0,display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
     <div><strong>{clean(r.name)||"Unnamed profile"}</strong><div>{clean(selectedType==="EMPLOYEE"?r.employeeNumber:r.memberNumber)||"Registration number unavailable"} · {clean(r.role||r.boardPosition)||"Designation not recorded"}</div><small>Status: {clean(r.status||r.employmentStatus)||"Not recorded"} · {clean(r.email)||"No email recorded"}</small></div>
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setSelectedRecord(r.id);chooseRecord(r)}}>{selectedProfile?.subjectRecordId===r.id?"Profile open":"Open profile"}</button>
    </article>)}</div>:<p className="muted">No registered profiles match this search.</p>}
    <div className="form-actions" style={{justifyContent:"space-between",marginTop:10}}><button type="button" className="secondary-button" disabled={directoryPage<=1} onClick={()=>setDirectoryPage(p=>Math.max(1,p-1))}>Previous</button><span>Page {directoryPage} / {directoryPageCount}</span><button type="button" className="secondary-button" disabled={directoryPage>=directoryPageCount} onClick={()=>setDirectoryPage(p=>Math.min(directoryPageCount,p+1))}>Next</button></div>
   </div>
   {selectedProfile&&<div className="auth-message" style={{marginTop:12}}><strong>{selectedProfile.recordType==="BOARD_MEMBER"?"BOARD MEMBER ARCHIVE":"EMPLOYEE HR ARCHIVE"}</strong><span style={{display:"block"}}>Registered Firebase UID: <strong>{selectedProfile.subjectUid||"UID NOT VERIFIED"}</strong></span><span style={{display:"block"}}>Records custodian: {selectedProfile.custodian}. Archive status: {selectedProfile.archiveStatus||"Not yet provisioned"}.</span></div>}
  </div>
  {selectedProfile&&canEmployee&&<section className="panel" aria-labelledby="appointment-register-heading">
   <div className="panel-header"><div><span className="eyebrow">ADMINISTRATIVE PROFILES · APPOINTMENT REGISTER</span><h2 id="appointment-register-heading">Appointments</h2><p className="panel-description">Enter only an appointment supported by an existing PCU Position UID and a registered, system-UID-stamped Appointment Letter. The Gateway generates the Appointment UID. No appointment is inferred from a title, profile or duty assignment.</p></div></div>
   {appointmentError&&<p className="error-message" role="alert">{appointmentError}</p>}{appointmentMessage&&<p className="success-message" role="status">{appointmentMessage}</p>}{appointmentOutput&&<section className="panel" aria-label="Administrative appointment document copies"><h3>Appointment record copies</h3><p className="panel-description">This copy records the Gateway-created Appointment UID and supporting letter UID. It does not itself activate authority.</p><IrpaFormOutputActions {...appointmentOutput}/></section>}
   <form onSubmit={submitAppointment}>
    <div className="form-grid">
     <div className="form-field"><label>Person UID</label><input value={selectedProfile.subjectUid||""} readOnly aria-readonly="true"/></div>
     <div className="form-field"><label>Exact PCU Position UID</label><select value={appointmentForm.positionUid} onChange={e=>setAppointmentForm(old=>({...old,positionUid:e.target.value}))} required><option value="">Select an existing active PCU position</option>{(pcuAuthorityContext?.authorityContext?.positions||[]).filter(item=>item.positionUid&&item.status==="ACTIVE").map(item=><option key={item.positionUid} value={item.positionUid}>{item.title||item.positionUid} · {item.positionUid}</option>)}</select></div>
     <div className="form-field"><label>Effective from</label><input type="date" value={appointmentForm.effectiveFrom} onChange={e=>setAppointmentForm(old=>({...old,effectiveFrom:e.target.value}))} required/></div>
     <div className="form-field"><label>Effective to (optional)</label><input type="date" value={appointmentForm.effectiveTo} onChange={e=>setAppointmentForm(old=>({...old,effectiveTo:e.target.value}))}/></div>
     <div className="form-field"><label>Exact action scopes (comma-separated)</label><input value={appointmentForm.scopeText} onChange={e=>setAppointmentForm(old=>({...old,scopeText:e.target.value}))} placeholder="e.g. AUTHORIZATION_APPROVALS:APPROVE" required/><small>Enter only scopes explicitly supported by IRPA's approved authority record.</small></div>
     <div className="form-field"><label>Appointment limits (optional)</label><input value={appointmentForm.limits} onChange={e=>setAppointmentForm(old=>({...old,limits:e.target.value}))}/><small>Any recorded limits not machine-evaluable cause the Gateway to refuse or mark the action indeterminate.</small></div>
     <div className="form-field"><label>System UID of registered Appointment Letter</label><input value={appointmentForm.appointmentLetterDocumentUid} onChange={e=>setAppointmentForm(old=>({...old,appointmentLetterDocumentUid:e.target.value}))} placeholder="Enter the stamped Document UID" required/><small>The Gateway verifies this UID against the registered Appointment Letter. It does not create or replace the letter stamp.</small></div>
    </div>
    <button type="submit" disabled={appointmentBusy||appointmentLoading||!(pcuAuthorityContext?.authorityContext?.positions||[]).some(item=>item.positionUid===appointmentForm.positionUid&&item.status==="ACTIVE")}>{appointmentBusy?"Saving…":"Register appointment"}</button>
   </form>
   <h3>Recorded appointments</h3>
   {appointmentLoading?<p role="status">Loading appointment register through Gateway…</p>:<div className="table-wrapper"><table><thead><tr><th>Appointment UID</th><th>Position UID</th><th>Effective dates</th><th>Status</th><th>Action scope</th><th>Appointment Letter UID</th><th>Control</th></tr></thead><tbody>{appointmentRows.length?appointmentRows.map(item=><tr key={item.appointmentUid}><td>{item.appointmentUid}</td><td>{item.positionUid}</td><td>{item.effectiveFrom||"—"} – {item.effectiveTo||"Open"}</td><td>{item.status||"Unrecorded"}</td><td>{(item.scope||[]).join(", ")||"Not recorded"}</td><td>{item.appointmentLetterDocumentUid||"Not linked"}</td><td>{item.status!=="REVOKED"&&<button type="button" className="secondary-button" disabled={appointmentBusy} onClick={()=>revokeAppointment(item)}>Revoke</button>}</td></tr>):<tr><td colSpan="7">No appointments have been entered for this profile.</td></tr>}</tbody></table></div>}
  </section>}
  {selectedProfile&&<div className="panel"><h2>PCU position and duty context</h2><p className="panel-description">Read-only context returned through the authenticated Gateway. PCU remains authoritative for positions, reporting, mandates and duties. This information does not activate permissions or approval authority.</p>{pcuContextLoading?<p role="status">Retrieving PCU context through Gateway…</p>:pcuContextError?<p role="alert">{pcuContextError}</p>:pcuAuthorityContext?<><p>{pcuAuthorityContext.authorityContext?.positions?.length||0} PCU positions · {pcuAuthorityContext.authorityContext?.hierarchy?.length||0} organisational nodes · {pcuAuthorityContext.authorityContext?.dutyContext?.length||0} duties</p><ul>{(pcuAuthorityContext.authorityContext?.positions||[]).filter(item=>item.positionUid).map(item=><li key={item.positionUid}><strong>{item.title||item.positionUid}</strong> · Position UID: {item.positionUid} · Status: {item.status||"Not recorded"}<p>{item.jobDescription?.purpose||"No position purpose recorded."}</p><p><strong>Key duties:</strong> {(item.jobDescription?.keyDuties||[]).join(" · ")||"Not recorded"}</p></li>)}</ul><h3>Appointment identity links</h3>{(pcuAuthorityContext.appointmentIdentityLinks||[]).length?<ul>{pcuAuthorityContext.appointmentIdentityLinks.map(item=><li key={item.appointmentUid}>{item.appointmentUid} · Position UID {item.positionUid} · {item.resolved?"UID binding validated":"Unresolved: "+item.reason}</li>)}</ul>:<p>No structured appointment UID records were returned. Existing free-text appointment fields and archived letters are not treated as verified appointment bindings.</p>}{pcuAuthorityContext.officerProfileDistribution&&<><h3>Officer duty assignments</h3><ul>{(pcuAuthorityContext.officerProfileDistribution.dutyAssignments||[]).map(item=><li key={item.assignmentSourceRef}>{item.dutyTitle} · {item.assignmentStatus} · {item.cadence||"Cadence not recorded"}</li>)}</ul><h3>Appointment-linked job descriptions</h3><ul>{(pcuAuthorityContext.officerProfileDistribution.jobDescriptions||[]).map(item=><li key={item.positionUid}><strong>{item.title}</strong> · Position UID {item.positionUid}<p>{item.purpose||"No purpose recorded."}</p></li>)}</ul></>}</>:<p>PCU context has not been retrieved.</p>}</div>}
  {selectedProfile&&<><div className="panel"><h2>Administrative particulars</h2><p className="panel-description">These fields belong to the administrative record layer only.</p>
   <form onSubmit={saveProfile}><div className="form-grid">
    {[[ "particulars","Particulars / Full legal name"],["physicalAddress","Physical address"],["postalAddress","Postal address"],["emailAddress","Contact email address"],["phone","Telephone / mobile"],["registrationNumber",selectedProfile.recordType==="EMPLOYEE"?"Employment number":"Board registration number"],["titleOccupation","Title / occupation"],["institutionalDesignation","Institutional designation / Board position"],["department","Department"],["unit","Unit"],["appointmentDate","Appointment date"],["tenureStart","Employment / tenure start"],["tenureEnd","Employment / tenure end"],["nationality","Nationality"]].map(([key,label])=><div className="form-field" key={key}><label>{label}</label><input value={form[key]||""} onChange={e=>setForm(old=>({...old,[key]:e.target.value}))}/></div>)}
    <div className="form-field"><label>Status</label><select value={form.status} onChange={e=>setForm(old=>({...old,status:e.target.value}))}><option>Active</option><option>Suspended</option><option>Former</option><option>Archived</option></select></div>
    {selectedProfile.recordType==="EMPLOYEE"&&/director/i.test(clean(form.institutionalDesignation))&&<><div className="form-field"><label>Director seniority rank (1 = most senior)</label><input type="number" min="1" step="1" value={form.seniorityRank||""} onChange={e=>setForm(old=>({...old,seniorityRank:e.target.value}))} placeholder="Enter a positive rank"/></div><div className="form-field"><label>Document approval availability</label><label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={form.documentApprovalAvailable!==false} onChange={e=>setForm(old=>({...old,documentApprovalAvailable:e.target.checked}))}/>Available for document request approval</label><small>Unavailable directors are excluded from automatic routing. An unranked available director remains eligible at the lowest priority.</small></div></>}
    <div className="form-field"><label>Other relevant administrative requirements</label><textarea rows={3} value={form.notes} onChange={e=>setForm(old=>({...old,notes:e.target.value}))}/></div>
   </div><button type="submit" disabled={busy}>Save administrative particulars</button></form>{profileOutput&&<div className="panel" aria-label="Administrative profile document copies"><h3>Administrative profile copies</h3><p className="panel-description">This is an administrative profile record copy. It does not modify the officer’s source personnel profile or independently grant approval authority.</p><IrpaFormOutputActions {...profileOutput}/></div>}
  </div>
  <div className="panel"><h2>{selectedProfile.recordType==="BOARD_MEMBER"?"Board Member archive":"Employee HR archive"}</h2><p className="panel-description">Files are stored in the restricted IRPA Google Drive Archive. They are not shared with profile owners.</p>
   <form onSubmit={uploadDocument}><div className="form-grid"><div className="form-field"><label>Document category</label><select value={docType} onChange={e=>setDocType(e.target.value)} required><option value="">Select document type</option>{(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_DOCS:BOARD_DOCS).map(x=><option key={x}>{x}</option>)}</select></div><div className="form-field"><label>Document file (maximum 10 MB)</label><input type="file" onChange={e=>setFile(e.target.files?.[0]||null)} required/></div></div><button type="submit" disabled={busy||!file||!docType}>{busy?"Processing…":"Upload to Google Drive Archive"}</button></form>
   {archiveDiagnostics.length>0&&<div className="auth-message" style={{marginTop:12}} aria-label="Personnel archive stage evidence"><strong>PERSONNEL ARCHIVE STAGE EVIDENCE</strong><p>Each archive operation records its stage, result and elapsed time. A timed-out remote operation is not assumed to have been cancelled.</p><ul>{archiveDiagnostics.slice(-8).map((item,index)=><li key={item.stage+item.startedAt+item.status+index}><strong>{item.stage}</strong> · {item.status} · {item.elapsedMs} ms{item.errorCode?" · "+item.errorCode:""} · {item.outcome}</li>)}</ul>{archiveUncertain&&<p role="alert"><strong>RETRY BLOCKED:</strong> Refresh this page and verify the profile/archive before retrying. This prevents duplicate folder or file creation when a remote operation may still complete.</p>}</div>}
   <div className="panel" style={{marginTop:14}}><h3>Profile archive inbox</h3><p>{uploadedRequiredCategories.length} of {profileRequiredCategories.length} required records are uploaded; {outstandingRequiredCategories.length} remain outstanding.</p>
    {outstandingRequiredCategories.length>0&&<div className="error-message action-feedback" role="alert" aria-live="polite"><strong>Pending task alert:</strong> {outstandingRequiredCategories.length} required profile records remain outstanding: {outstandingRequiredCategories.join(", ")}. The responsible records custodian must obtain and upload these records.</div>}
    <div className="form-actions" role="tablist" aria-label="Profile archive status"><button type="button" role="tab" aria-selected={profileChecklistView==="OUTSTANDING"} className={profileChecklistView==="OUTSTANDING"?"":"secondary-button"} onClick={()=>setProfileChecklistView("OUTSTANDING")}>Pending records ({outstandingRequiredCategories.length})</button><button type="button" role="tab" aria-selected={profileChecklistView==="UPLOADED"} className={profileChecklistView==="UPLOADED"?"":"secondary-button"} onClick={()=>setProfileChecklistView("UPLOADED")}>Uploaded records ({uploadedRequiredCategories.length})</button></div>
    <div className="form-grid">{visibleChecklistCategories.map(category=><div key={category}><strong>{profileChecklistView==="UPLOADED"?"✓ ":"○ "}{category}</strong><small style={{display:"block"}}>{profileChecklistView==="UPLOADED"?"Record uploaded":"Record outstanding"}</small></div>)}</div>
    {!visibleChecklistCategories.length&&<p className="muted">{profileChecklistView==="OUTSTANDING"?"All required profile records have been uploaded.":"No required records have been uploaded yet."}</p>}
   </div>
   {documents.length>0?<><div className="form-grid" style={{marginTop:12}}><div className="form-field"><label>Filter archive category</label><select value={archiveCategoryFilter} onChange={e=>setArchiveCategoryFilter(e.target.value)}><option value="ALL">All categories</option>{Array.from(new Set(documents.map(d=>d.documentCategory).filter(Boolean))).sort().map(category=><option key={category} value={category}>{category}</option>)}</select></div><div className="form-field"><label>Search this profile archive</label><input type="search" value={archiveSearch} onChange={e=>setArchiveSearch(e.target.value)} placeholder="Document title or category"/></div></div>
   <p role="status">Showing {pagedArchiveDocuments.length} of {visibleArchiveDocuments.length} archive documents · page {archivePage} of {archivePageCount}.</p>
   <div style={{display:"grid",gap:8}}>{pagedArchiveDocuments.map(d=><article key={d.id} className="panel" style={{margin:0,display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><strong>{d.title||d.fileName}</strong><div>{d.documentCategory} · {Math.ceil(Number(d.fileSize||0)/1024)} KB</div><small>Uploaded: {d.uploadedAt?new Date(d.uploadedAt).toLocaleString():"Date unavailable"}</small></div><button type="button" className="secondary-button" onClick={()=>downloadDocument(d)} disabled={busy}>Open / retrieve securely</button></article>)}</div>
   <div className="form-actions" style={{justifyContent:"space-between"}}><button type="button" className="secondary-button" disabled={archivePage<=1} onClick={()=>setArchivePage(p=>Math.max(1,p-1))}>Previous</button><span>Page {archivePage} / {archivePageCount}</span><button type="button" className="secondary-button" disabled={archivePage>=archivePageCount} onClick={()=>setArchivePage(p=>Math.min(archivePageCount,p+1))}>Next</button></div></>:<p>No documents have been registered in this administrative archive yet.</p>}
  </div></>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
 </div>;
}
