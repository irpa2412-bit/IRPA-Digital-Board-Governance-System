// @role-capability governance-archive-read
// @role-capability finance-archive-read
// @role-capability procurement-archive-read
import React,{useEffect,useMemo,useState}from"react";
import{addDoc,collection,doc,getDoc,getDocs,query,serverTimestamp,setDoc,where}from"firebase/firestore";
import{auth,db,firebaseConfig}from"../firebase/config";
import{getIdToken}from"firebase/auth";
import{getGoogleDriveGatewayUrl}from"../firebase/gatewayUrl";
import{getAccessAuthoritySession}from"../firebase/data";
import{uploadBytes,ref,storage}from"../firebase/signatureStorage";
import{provisionAdministrativePersonnelArchive,downloadAdministrativePersonnelDocument}from"../firebase/personnelArchiveStorage";
import{DEFAULT_STAMP_INK,recolorStampPixels}from"../../shared/stampInk.mjs";

const EMPLOYEE_DOCS=["Application","Curriculum Vitae","Academic / Professional Qualifications","Shortlisting Assessment","Interview Results","Selection Justification","Appointment Approval","Appointment Letter","Signed Employment Contract","Performance Appraisal","Leave Record","Disciplinary Record","Official Correspondence","Training / Professional Development","Resignation / Termination","Handover / Clearance","Other Employment Record"];
const BOARD_DOCS=["Nomination / Appointment","Acceptance of Appointment","Professional Profile / CV","Qualifications","Board Tenure / Renewal","Conflict-of-Interest Declaration","Confidentiality Undertaking","Board Induction / Orientation","Attendance / Participation","Resignation / Replacement","Other Board Record"];
const EMPLOYEE_REQUIRED=["Application","Curriculum Vitae","Academic / Professional Qualifications","Shortlisting Assessment","Interview Results","Selection Justification","Appointment Letter","Signed Employment Contract"];
const BOARD_REQUIRED=["Nomination / Appointment","Acceptance of Appointment","Qualifications","Conflict-of-Interest Declaration","Confidentiality Undertaking"];
const blank={particulars:"",physicalAddress:"",postalAddress:"",emailAddress:"",phone:"",registrationNumber:"",titleOccupation:"",institutionalDesignation:"",department:"",unit:"",appointmentDate:"",tenureStart:"",tenureEnd:"",status:"Active",nationality:"",notes:"",seniorityRank:"",documentApprovalAvailable:true};
const clean=v=>String(v??"").trim();
const safeId=v=>clean(v).replace(/[^A-Za-z0-9_-]/g,"-").slice(0,100);
function roleValues(...values){return values.flatMap(v=>Array.isArray(v)?v:clean(v).split(",")).map(clean).filter(Boolean);}
function firestoreOperationError(operation,error){
 const code=String(error?.code||"unknown");
 console.error("[IRPA_FIRESTORE_OPERATION_FAILED]",{operation,code});
 return new Error("Firestore request failed: "+operation+". Firebase code: "+code+". "+String(error?.message||"No further detail was returned."));
}
function firestoreValue(value){
 if(value===null)return{nullValue:null};
 if(typeof value==="string")return{stringValue:value};
 if(typeof value==="boolean")return{booleanValue:value};
 if(typeof value==="number")return Number.isInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return{arrayValue:{values:value.map(firestoreValue)}};
 if(value&&typeof value==="object")return{mapValue:{fields:Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([key,item])=>[key,firestoreValue(item)]))}};
 throw new Error("Unsupported administrative profile bootstrap value.");
}
async function createAdministrativeProfileIfMissing(profileId,data){
 const current=auth.currentUser;
 if(!current)throw new Error("Authentication is required to create an administrative profile.");
 const token=await getIdToken(current);
 const projectId=String(firebaseConfig.projectId||"").trim();
 if(!projectId||projectId==="demo-irpa-dgbs")throw new Error("The Firebase project identity is unavailable for create-only profile bootstrap.");
 const name="projects/"+projectId+"/databases/(default)/documents/administrativeProfiles/"+profileId;
 const fields=Object.fromEntries(Object.entries(data).filter(([,value])=>value!==undefined).map(([key,value])=>[key,firestoreValue(value)]));
 const response=await fetch("https://firestore.googleapis.com/v1/projects/"+encodeURIComponent(projectId)+"/databases/(default)/documents:commit",{
  method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify({writes:[{update:{name,fields},currentDocument:{exists:false}}]})
 });
 if(response.ok)return true;
 const result=await response.json().catch(()=>({}));
 const status=String(result?.error?.status||"");
 const message=String(result?.error?.message||"");
 if(status==="FAILED_PRECONDITION"||status==="ALREADY_EXISTS"||/already exists|document exists/i.test(message))return false;
 throw new Error("Create-only administrative profile bootstrap failed (HTTP "+response.status+"): "+(message||"Firestore returned no detail."));
}
function activeRecord(r){return ["Active","Activated","Registered"].includes(clean(r?.status))||["Active","Activated","Registered"].includes(clean(r?.employmentStatus))||clean(r?.registrationStatus)==="Activated";}
export default function AdministrativeProfiles({profile,employee,admin=false,selectedAuthority="",user}){
 const[employees,setEmployees]=useState([]),[members,setMembers]=useState([]),[selectedType,setSelectedType]=useState("EMPLOYEE"),[selectedRecord,setSelectedRecord]=useState(""),[selectedProfile,setSelectedProfile]=useState(null),[form,setForm]=useState(blank),[documents,setDocuments]=useState([]),[docType,setDocType]=useState(""),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState(""),[search,setSearch]=useState(""),[stampFile,setStampFile]=useState(null),[stampPreview,setStampPreview]=useState(""),[stampEnabled,setStampEnabled]=useState(false),[stampExists,setStampExists]=useState(false),[stampBusy,setStampBusy]=useState(false),[stampError,setStampError]=useState(""),[stampMessage,setStampMessage]=useState(""),[stampDiagnostics,setStampDiagnostics]=useState([]),[stampTroubleshooting,setStampTroubleshooting]=useState(false),[stampOriginalBlob,setStampOriginalBlob]=useState(null),[stampInkMode,setStampInkMode]=useState("light-blue"),[stampInkColor,setStampInkColor]=useState(DEFAULT_STAMP_INK),[stampInkDirty,setStampInkDirty]=useState(false),[stampSessionVerified,setStampSessionVerified]=useState(false);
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
 const canEmployee=admin||isExecutive||roles.some(r=>["Director Finance and Administration","Director of Finance and Administration","DFA","Director Human Resources","HR Manager","HR Officer"].includes(r));
 const canBoard=admin||isExecutive||roles.some(r=>["Board Secretary","Secretary to the Board"].includes(r));
 const permitted=canEmployee||canBoard;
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
 async function load(){
   setError("");
   if(!permitted){setError("This administrative records workspace is restricted to Director of Finance and Administration (interim HR custodian), designated HR records custodians, the Board Secretary, Executive Director and system administrators.");return}
   try{
     let e={docs:[]},m={docs:[]};
     if(canEmployee){
       try{e=await getDocs(collection(db,"employees"));}
       catch(error){throw firestoreOperationError('getDocs(collection(db,"employees"))',error);}
     }
     if(canBoard){
       try{m=await getDocs(collection(db,"members"));}
       catch(error){throw firestoreOperationError('getDocs(collection(db,"members"))',error);}
     }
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
       sourceRegister:type==="BOARD_MEMBER"?"members":"employees",seniorityRank:"",documentApprovalAvailable:true,updatedAt:new Date().toISOString()
     };
     try{await createAdministrativeProfileIfMissing(id,{...base,createdAt:new Date().toISOString(),createdByUid:uid,archiveStatus:"NOT_PROVISIONED"});}
     catch(error){throw firestoreOperationError("create-only administrativeProfiles/"+id,error);}
     let latest;try{latest=await getDoc(refDoc);}catch(error){throw firestoreOperationError("getDoc(administrativeProfiles/"+id+") after create-only bootstrap",error);}
     const storedUid=clean(latest.data()?.subjectUid);
     if(storedUid&&storedUid!==subjectUid&&storedUid!==clean(record.id))throw new Error("This administrative profile is linked to a different registered UID. Automatic correction is blocked pending identity-conflict review.");
     if(storedUid!==subjectUid)throw new Error("This administrative profile has no verified subject UID. Identity reconciliation requires a separately authorised correction.");

     const value={id,...latest.data()};
     setSelectedProfile(value);
     setForm({...blank,...Object.fromEntries(Object.keys(blank).map(k=>[k,value[k]??base[k]??blank[k]]))});
     let ds;try{ds=await getDocs(query(collection(db,"administrativeProfileDocuments"),where("profileId","==",id)));}catch(error){throw firestoreOperationError("getDocs(administrativeProfileDocuments where profileId == "+id+")",error);}
     setDocuments(ds.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>clean(b.uploadedAt).localeCompare(clean(a.uploadedAt))));
 
   }catch(e){setError(e?.message||"Unable to open the administrative profile.");}
   finally{setBusy(false);}
 }
 async function saveProfile(e){
   e.preventDefault();if(!selectedProfile)return;
   if(clean(selectedProfile.subjectUid)===uid||clean(selectedProfile.subjectRecordId)===uid){setError("Profile owners cannot administer their own profile.");return}
   if(!clean(form.particulars)||!clean(form.physicalAddress)||!clean(form.emailAddress)||!clean(form.registrationNumber)||!clean(form.titleOccupation)||!clean(form.institutionalDesignation)){setError("Complete particulars, physical address, email address, employment/registration number, title/occupation and institutional designation.");return}
   setBusy(true);setError("");setMessage("");
   try{
     const isDirector=/director/i.test(clean(form.institutionalDesignation));
     const rank=Number(form.seniorityRank);
     if(isDirector&&(!Number.isSafeInteger(rank)||rank<1)){setError("Enter a positive seniority rank for this director (1 is the most senior).");setBusy(false);return;}
     const payload={...form,seniorityRank:isDirector?rank:null,documentApprovalAvailable:isDirector?form.documentApprovalAvailable!==false:false,updatedAt:serverTimestamp(),updatedByUid:uid};
     try{await setDoc(doc(db,"administrativeProfiles",selectedProfile.id),payload,{merge:true});}catch(error){throw firestoreOperationError("setDoc(administrativeProfiles/"+selectedProfile.id+") profile update",error);}
     try{await addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,recordType:selectedProfile.recordType,subjectRecordId:selectedProfile.subjectRecordId,action:"ADMINISTRATIVE_PROFILE_UPDATED",actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()});}catch(error){throw firestoreOperationError("addDoc(administrativeProfileAudit)",error);}
     setSelectedProfile(old=>({...old,...form}));setMessage("Administrative profile saved. Existing individual workspace profile was not modified.");await load();
   }catch(e){setError(e?.message||"Unable to save administrative profile.");}finally{setBusy(false);}
 }
 async function downloadDocument(item){
   if(!selectedProfile)return;
   setBusy(true);setError("");setMessage("");
   try{
     const result=await downloadAdministrativePersonnelDocument({profileId:selectedProfile.id,documentId:item.id,fileId:item.fileId});
     const binary=atob(result.base64),bytes=new Uint8Array(binary.length);
     for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
     const blob=new Blob([bytes],{type:result.contentType||item.contentType||"application/octet-stream"});
     const url=URL.createObjectURL(blob),anchor=document.createElement("a");
     anchor.href=url;anchor.download=result.fileName||item.fileName||"IRPA-personnel-record";
     document.body.appendChild(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
     await addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,documentId:item.id,recordType:selectedProfile.recordType,action:"ADMINISTRATIVE_DOCUMENT_DOWNLOADED",actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()});
     setMessage("Document retrieved through the authenticated Gateway and download access recorded.");
   }catch(e){setError(e?.message||"Unable to retrieve this restricted personnel record.");}finally{setBusy(false);}
 }
 async function uploadDocument(e){
   e.preventDefault();if(!selectedProfile||!file||!docType)return;
   if(clean(selectedProfile.subjectUid)===uid||clean(selectedProfile.subjectRecordId)===uid){setError("Profile owners cannot administer their own archive.");return}
   if(file.size<1||file.size>10*1024*1024){setError("Each file must be between 1 byte and 10 MB.");return}
   setBusy(true);setError("");setMessage("");
   try{
     let archive=selectedProfile.archiveFolderId?{folderId:selectedProfile.archiveFolderId}:null;
     if(!archive){
       archive=await provisionAdministrativePersonnelArchive({recordType:selectedProfile.recordType,recordId:selectedProfile.subjectRecordId,subjectUid:selectedProfile.subjectUid,subjectEmail:selectedProfile.subjectEmail,displayName:selectedProfile.particulars,registrationNumber:selectedProfile.registrationNumber});
       await setDoc(doc(db,"administrativeProfiles",selectedProfile.id),{archiveFolderId:archive.folderId,archiveFolderName:archive.folderName,archivePath:archive.archivePath,archiveStatus:"PROVISIONED",archiveProvisionedAt:serverTimestamp(),archiveProvisionedByUid:uid},{merge:true});
     }
     const target=ref(storage,"administrative-personnel/"+selectedProfile.recordType.toLowerCase()+"/"+safeId(selectedProfile.id)+"/"+Date.now()+"_"+safeId(file.name));
     const uploaded=await uploadBytes(target,file,{contentType:file.type||"application/octet-stream",purpose:"IRPA Personnel Archive",folderId:archive.folderId,ownerUid:selectedProfile.subjectUid,documentId:selectedProfile.id});
     const meta=uploaded.metadata||{};
     const row={profileId:selectedProfile.id,recordType:selectedProfile.recordType,subjectRecordId:selectedProfile.subjectRecordId,subjectUid:selectedProfile.subjectUid,documentCategory:docType,title:clean(file.name),fileName:clean(file.name),contentType:clean(file.type||"application/octet-stream"),fileSize:file.size,fileId:meta.fileId||target.fileId||"",webViewLink:meta.webViewLink||"",storageProvider:"Google Drive",classification:selectedProfile.recordType==="BOARD_MEMBER"?"CONFIDENTIAL":"RESTRICTED",uploadedByUid:uid,uploadedByEmail:auth.currentUser?.email||"",uploadedAt:new Date().toISOString(),createdAt:serverTimestamp()};
     const created=await addDoc(collection(db,"administrativeProfileDocuments"),row);
     await addDoc(collection(db,"administrativeProfileAudit"),{profileId:selectedProfile.id,documentId:created.id,recordType:selectedProfile.recordType,action:"ADMINISTRATIVE_DOCUMENT_UPLOADED",documentCategory:docType,actorUid:uid,actorEmail:auth.currentUser?.email||"",createdAt:serverTimestamp()});
     setDocuments(old=>[{id:created.id,...row},...old]);setFile(null);setDocType("");e.target.reset();setMessage("Document uploaded to the restricted Google Drive personnel archive and registered in the administrative profile.");
   }catch(e){setError(e?.message||"Unable to upload the personnel record.");}finally{setBusy(false);}
 }
 if(!permitted)return <div className="page"><div className="panel"><h1>Administrative Profiles &amp; Archives</h1><p>This workspace is restricted to designated HR records custodians, the Board Secretary, Executive Director and system administrators.</p></div></div>;
 return <div className="page members-personnel-page">
  <div className="page-header"><div><span className="eyebrow">RESTRICTED INSTITUTIONAL RECORDS</span><h1>Administrative Profiles &amp; Archives</h1><p>Separate administrative records. Existing member and employee workspaces are not modified by this module.</p></div></div>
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
  <div className="panel"><div className="panel-header"><div><h2>Administrative record directory</h2><span>Profile owners are excluded from their own administrative records and archives.</span></div></div>
   <div className="form-grid"><div className="form-field"><label>Record category</label><select value={selectedType} onChange={e=>{setSelectedType(e.target.value);setSelectedRecord("");setSelectedProfile(null);setDocuments([])}}><option value="EMPLOYEE" disabled={!canEmployee}>Employee HR records</option><option value="BOARD_MEMBER" disabled={!canBoard}>Board Member records</option></select></div><div className="form-field"><label>Search register</label><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, number, designation or email"/></div><div className="form-field"><label>Individual</label><select value={selectedRecord} onChange={e=>{setSelectedRecord(e.target.value);const r=availableRecords.find(x=>x.id===e.target.value);if(r)chooseRecord(r)}}><option value="">Select a person</option>{availableRecords.map(r=><option key={r.id} value={r.id}>{clean(r.name)||"Unnamed"} · {clean(selectedType==="EMPLOYEE"?r.employeeNumber:r.memberNumber)||r.id} · {clean(r.role||r.boardPosition)}</option>)}</select></div></div>
   {selectedProfile&&<div className="auth-message" style={{marginTop:12}}><strong>{selectedProfile.recordType==="BOARD_MEMBER"?"BOARD MEMBER ARCHIVE":"EMPLOYEE HR ARCHIVE"}</strong><span style={{display:"block"}}>Registered Firebase UID: <strong>{selectedProfile.subjectUid||"UID NOT VERIFIED"}</strong></span><span style={{display:"block"}}>Records custodian: {selectedProfile.custodian}. Archive status: {selectedProfile.archiveStatus||"Not yet provisioned"}.</span></div>}
  </div>
  {selectedProfile&&<><div className="panel"><h2>Administrative particulars</h2><p className="panel-description">These fields belong to the administrative record layer only.</p>
   <form onSubmit={saveProfile}><div className="form-grid">
    {[[ "particulars","Particulars / Full legal name"],["physicalAddress","Physical address"],["postalAddress","Postal address"],["emailAddress","Contact email address"],["phone","Telephone / mobile"],["registrationNumber",selectedProfile.recordType==="EMPLOYEE"?"Employment number":"Board registration number"],["titleOccupation","Title / occupation"],["institutionalDesignation","Institutional designation / Board position"],["department","Department"],["unit","Unit"],["appointmentDate","Appointment date"],["tenureStart","Employment / tenure start"],["tenureEnd","Employment / tenure end"],["nationality","Nationality"]].map(([key,label])=><div className="form-field" key={key}><label>{label}</label><input value={form[key]||""} onChange={e=>setForm(old=>({...old,[key]:e.target.value}))}/></div>)}
    {selectedProfile.recordType==="EMPLOYEE"&&/director/i.test(clean(form.institutionalDesignation))&&<><div className="form-field"><label>Director seniority rank (1 = most senior)</label><input type="number" min="1" step="1" value={form.seniorityRank??""} onChange={e=>setForm(old=>({...old,seniorityRank:e.target.value}))} required/></div><div className="form-field"><label>Available for document approval</label><select value={form.documentApprovalAvailable===false?"false":"true"} onChange={e=>setForm(old=>({...old,documentApprovalAvailable:e.target.value==="true"}))}><option value="true">Available</option><option value="false">Unavailable</option></select></div></>}
    <div className="form-field"><label>Status</label><select value={form.status} onChange={e=>setForm(old=>({...old,status:e.target.value}))}><option>Active</option><option>Suspended</option><option>Former</option><option>Archived</option></select></div><div className="form-field"><label>Other relevant administrative requirements</label><textarea rows={3} value={form.notes} onChange={e=>setForm(old=>({...old,notes:e.target.value}))}/></div>
   </div><button type="submit" disabled={busy}>Save administrative particulars</button></form>
  </div>
  <div className="panel"><h2>{selectedProfile.recordType==="BOARD_MEMBER"?"Board Member archive":"Employee HR archive"}</h2><p className="panel-description">Files are stored in the restricted IRPA Google Drive Archive. They are not shared with profile owners.</p>
   <form onSubmit={uploadDocument}><div className="form-grid"><div className="form-field"><label>Document category</label><select value={docType} onChange={e=>setDocType(e.target.value)} required><option value="">Select document type</option>{(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_DOCS:BOARD_DOCS).map(x=><option key={x}>{x}</option>)}</select></div><div className="form-field"><label>Document file (maximum 10 MB)</label><input type="file" onChange={e=>setFile(e.target.files?.[0]||null)} required/></div></div><button type="submit" disabled={busy||!file||!docType}>{busy?"Processing…":"Upload to Google Drive Archive"}</button></form>
   <div className="panel" style={{marginTop:14}}><h3>Required-record completeness</h3><p>{(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_REQUIRED:BOARD_REQUIRED).filter(category=>documents.some(d=>d.documentCategory===category)).length} of {(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_REQUIRED:BOARD_REQUIRED).length} core records uploaded.</p><div className="form-grid">{(selectedProfile.recordType==="EMPLOYEE"?EMPLOYEE_REQUIRED:BOARD_REQUIRED).map(category=><div key={category}><strong>{documents.some(d=>d.documentCategory===category)?"✓ ":"○ "}{category}</strong><small style={{display:"block"}}>{documents.some(d=>d.documentCategory===category)?"Record uploaded":"Record outstanding"}</small></div>)}</div></div>
   {documents.length>0?<div className="table-wrap"><table><thead><tr><th>Document</th><th>Category</th><th>Size</th><th>Uploaded</th><th>Action</th></tr></thead><tbody>{documents.map(d=><tr key={d.id}><td>{d.title||d.fileName}</td><td>{d.documentCategory}</td><td>{Math.ceil(Number(d.fileSize||0)/1024)} KB</td><td>{d.uploadedAt?new Date(d.uploadedAt).toLocaleString():"—"}</td><td><button type="button" className="secondary-button" onClick={()=>downloadDocument(d)} disabled={busy}>Retrieve securely</button></td></tr>)}</tbody></table></div>:<p>No documents have been registered in this administrative archive yet.</p>}
  </div></>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}{message&&<div className="success-message action-feedback" role="status">{message}</div>}
 </div>;
}
