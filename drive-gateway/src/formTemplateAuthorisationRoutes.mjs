import {
  buildExecutableFormCatalog,
  formTemplateDocumentId,
  formTemplateFingerprintPayload,
  FORM_TEMPLATE_APPROVAL_SCOPE
} from "../../src/authorization/formExecutionRegistry.mjs";

const clean=value=>String(value??"").trim();
const norm=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const authorityKey=value=>norm(value).replace(/and/g,"").replace(/of/g,"");
const date=value=>{const parsed=new Date(value);return Number.isNaN(parsed.getTime())?null:parsed;};
const endDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(clean(value))?new Date(clean(value)+"T23:59:59.999Z"):date(value);
const active=row=>{
 const statuses=[row?.status,row?.employmentStatus,row?.registrationStatus].filter(value=>value!==null&&value!==undefined&&clean(value)!=="").map(value=>norm(value));
 return statuses.some(value=>["active","activated","registered"].includes(value))&&!statuses.some(value=>["inactive","suspended","former","terminated","archived"].includes(value));
};
const appointment=row=>row?.currentAppointment&&typeof row.currentAppointment==="object"?row.currentAppointment:(Array.isArray(row?.appointments)?row.appointments.find(item=>item?.current!==false)||row:row||{});
const title=row=>clean(appointment(row).title||appointment(row).position||appointment(row).designation||row?.institutionalDesignation||row?.role||row?.position);
const isCurrent=row=>{
 const app=appointment(row),from=date(app.effectiveFrom||app.startDate||row?.appointmentStartDate||row?.startDate),to=endDate(app.effectiveTo||app.endDate||row?.appointmentEndDate||row?.endDate);
 return !!from&&from<=new Date()&&(!to||to>=new Date())&&app.current!==false&&row?.appointmentCurrent!==false;
};
const isEd=row=>active(row)&&isCurrent(row)&&norm(title(row))==="executivedirector";
const fs=value=>value===null||value===undefined?{nullValue:null}:value instanceof Date?{timestampValue:value.toISOString()}:typeof value==="boolean"?{booleanValue:value}:typeof value==="number"?{integerValue:String(value)}:Array.isArray(value)?{arrayValue:{values:value.map(fs)}}:typeof value==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,fs(item)]))}}:{stringValue:String(value)};
const safeFields=record=>Object.fromEntries(Object.entries(record||{}).filter(([key])=>!["id","name"].includes(key)));
const digest=async value=>{
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
 return [...new Uint8Array(bytes)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
};

export function createFormTemplateAuthorisationRouter(deps){
 const {authenticateFirebaseRequest,readAccessAuthoritySession,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,json,corsHeaders,fetchFn=fetch}=deps;

 async function queryRows(env,token,collection,field,value){
  const docs=await getFirestoreDocumentsByField(env,collection,field,value,token,1000);
  return docs.map(raw=>({...firestoreDocumentToPlain(raw),id:String(raw?.name||"").split("/").pop()||firestoreDocumentToPlain(raw)?.id||""}));
 }
 async function employees(env,token){
  const groups=await Promise.all([
   getFirestoreDocumentsByField(env,"employees","status","Active",token,1000),
   getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,1000),
   getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,1000)
  ]);
  return [...new Map(groups.flat().map(firestoreDocumentToPlain).filter(row=>row?.uid).map(row=>[String(row.uid),row])).values()];
 }
 async function write(env,token,collection,id,record,createOnly=false){
  const url="https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/"+collection+(createOnly?"?documentId="+encodeURIComponent(id):"/"+encodeURIComponent(id));
  const response=await fetchFn(url,{method:createOnly?"POST":"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(safeFields(record)).map(([key,value])=>[key,fs(value)]))})});
  if(!response.ok)throw Object.assign(new Error("Unable to persist the form-template authorisation record."),{status:503,code:"FORM_TEMPLATE_WRITE_FAILED"});
 }
 async function audit(env,token,record){
  const id=crypto.randomUUID();
  await write(env,token,"formTemplateAuthorisationAudit",id,{id,...record,createdAt:new Date().toISOString()},true);
 }
 async function authority(request,env,uid,token){
  const sessionId=clean(request.headers.get("x-irpa-access-session"));
  const session=await readAccessAuthoritySession(env,uid,sessionId);
  const selected=authorityKey(session?.authorityRole);
  if(!selected||selected==="boardsecretary")return null;
  const staff=await employees(env,token),actor=staff.find(row=>String(row.uid)===uid);
  if(!actor||!active(actor)||!isCurrent(actor)||authorityKey(title(actor))!==selected)return null;
  const currentEd=staff.filter(isEd);
  if(currentEd.length!==1)return null;
  const ed=currentEd[0];
  if(selected==="executivedirector"&&String(ed.uid)===uid)return {uid,authorityRole:title(actor),edUid:uid,delegated:false};
  const grants=await queryRows(env,token,"approverDelegations","status","ACTIVE");
  const now=new Date();
  const grant=grants.find(row=>{
   const types=Array.isArray(row.docTypes)?row.docTypes.map(String):[];
   const portal=norm(row.portal);
   return String(row.employeeUid||"")===uid&&String(row.edUid||"")===String(ed.uid)&&norm(row.grantType||"APPROVER")==="approver"&&row.revoked!==true&&!row.revokedAt&&!row.endedAt&&
    (portal==="documents"||portal==="documentsportal"||portal==="both")&&(types.includes("*")||types.includes(FORM_TEMPLATE_APPROVAL_SCOPE))&&
    date(row.effectiveFrom)&&date(row.effectiveFrom)<=now&&(!row.effectiveTo||endDate(row.effectiveTo)>=now);
  });
  return grant?{uid,authorityRole:title(actor),edUid:String(ed.uid),delegated:true,delegationId:grant.id,ruleVersion:grant.ruleVersion||null}:null;
 }
 async function catalogue(env,token){
  const base=String(env.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app").replace(/\/$/,"");
  const [activeRows,redundantRows,supersededRows]=await Promise.all([
   queryRows(env,token,"formTemplateAuthorisations","status","ACTIVE"),
   queryRows(env,token,"formTemplateAuthorisations","status","REDUNDANT"),
   queryRows(env,token,"formTemplateAuthorisations","status","SUPERSEDED")
  ]);
  const records=[...activeRows,...redundantRows,...supersededRows];
  const forms=await Promise.all(buildExecutableFormCatalog().map(async form=>{
   const templateFingerprint=await digest(formTemplateFingerprintPayload(form));
   const workflowUrl=new URL(form.workflowPath,base).toString();
   const versions=records.filter(row=>String(row.formId||"")===form.id).sort((a,b)=>Number(b.version||0)-Number(a.version||0));
   const currentRecord=versions.find(row=>row.templateFingerprint===templateFingerprint)||null;
   const record=currentRecord||versions[0]||null;
   let status="UNAUTHORISED";
   if(currentRecord?.status==="REDUNDANT")status="REDUNDANT";
   else if(currentRecord?.status==="SUPERSEDED")status="SUPERSEDED";
   else if(currentRecord?.status==="ACTIVE")status="AUTHORISED";
   else if(record)status="REVIEW_REQUIRED";
   return {...form,templateFingerprint,workflowUrl,status,authorisation:record?{
    status:record.status,version:record.version,authorizationLabel:record.authorizationLabel||"",
    authorizedAt:record.authorizedAt||"",authorizedByAuthority:record.authorizedByAuthority||"",
    authorisedWorkflowUrl:record.workflowUrl||workflowUrl
   }:null};
  }));
  return forms;
 }

 return async function route(request,env,pathname){
  if(pathname!=="/api/admin-profile/form-template-authorisations")return null;
  const headers=corsHeaders(request);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(!["GET","POST"].includes(request.method))return json({ok:false,error:"Method not allowed."},405,headers);
  let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{return json({ok:false,error:"Authentication is required."},401,headers);}
  const uid=clean(claims?.user_id||claims?.uid);
  if(!uid)return json({ok:false,error:"Authentication is required."},401,headers);
  const token=await getFirestoreAdminAccessToken(env);
  const authoriser=await authority(request,env,uid,token);
  if(!authoriser)return json({ok:false,error:"The current Executive Director authority or a current ED-delegated Form Template Authorisation scope is required. Board Secretary authority does not qualify.",code:"FORM_TEMPLATE_AUTHORITY_REQUIRED"},403,headers);

  if(request.method==="GET"){
   const forms=await catalogue(env,token);
   return json({ok:true,forms,authoriser:{authorityRole:authoriser.authorityRole,delegated:authoriser.delegated,ruleVersion:authoriser.ruleVersion||null}},200,headers);
  }

  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"AUTHORISE").toUpperCase();
  const forms=await catalogue(env,token);
  const form=forms.find(item=>item.id===clean(body.formId));
  if(!form)return json({ok:false,error:"The selected form is not in the current executable-form registry.",code:"FORM_NOT_REGISTERED"},404,headers);
  const [activeRows,redundantRows,supersededRows]=await Promise.all([
   queryRows(env,token,"formTemplateAuthorisations","status","ACTIVE"),
   queryRows(env,token,"formTemplateAuthorisations","status","REDUNDANT"),
   queryRows(env,token,"formTemplateAuthorisations","status","SUPERSEDED")
  ]);
  // Superseded versions remain permanently consumed: reverting to an old fingerprint must never reactivate it.
  const versions=[...activeRows,...redundantRows,...supersededRows].filter(row=>String(row.formId||"")===form.id).sort((a,b)=>Number(b.version||0)-Number(a.version||0));
  const previous=versions[0]||null;
  const currentVersion=versions.find(row=>row.templateFingerprint===form.templateFingerprint)||null;
  const recordId=formTemplateDocumentId(form.id,form.templateFingerprint);
  const now=new Date().toISOString();

  if(action==="REDUNDANT"){
   if(!currentVersion||currentVersion.status!=="ACTIVE")return json({ok:false,error:"Only the currently authorised form version can be marked redundant.",code:"FORM_VERSION_NOT_ACTIVE"},409,headers);
   const retired={...currentVersion,status:"REDUNDANT",redundantAt:now,redundantByUid:uid,updatedAt:now};
   await write(env,token,"formTemplateAuthorisations",recordId,retired,false);
   await audit(env,token,{formId:form.id,formKey:form.formKey,action:"MARK_REDUNDANT",authorizationLabel:previous.authorizationLabel,templateFingerprint:previous.templateFingerprint,actorUid:uid,actorAuthority:authoriser.authorityRole,edUid:authoriser.edUid,delegationId:authoriser.delegationId||null});
   return json({ok:true,record:retired},200,headers);
  }

  if(action!=="AUTHORISE")return json({ok:false,error:"Unsupported form-template action.",code:"INVALID_FORM_TEMPLATE_ACTION"},400,headers);
  if(body.reviewConfirmed!==true||clean(body.templateFingerprint)!==form.templateFingerprint)return json({ok:false,error:"Review the current blank form and confirm its current template version before authorisation.",code:"FORM_REVIEW_CONFIRMATION_REQUIRED"},409,headers);
  if(currentVersion)return json({ok:false,error:currentVersion.status==="REDUNDANT"?"This form version was already authorised and later marked redundant. A different template version is required.":currentVersion.status==="SUPERSEDED"?"This exact form version was previously authorised and superseded. A new template version is required.":"This exact form-template version has already passed authorisation.",code:"FORM_VERSION_ALREADY_PROCESSED"},409,headers);

  const authorizationLabel="IRPA-AF-"+crypto.randomUUID().replace(/-/g,"").slice(0,20).toUpperCase();
  const record={
   id:recordId,formId:form.id,formKey:form.formKey,label:form.label,group:form.group,
   sourcePortal:form.sourcePortal,workflowType:form.workflowType,workflowPath:form.workflowPath,
   workflowUrl:form.workflowUrl,templateFingerprint:form.templateFingerprint,
   authorizationLabel,status:"ACTIVE",version:Number(previous?.version||0)+1,
   authorizedByUid:uid,authorizedByAuthority:authoriser.authorityRole,edUid:authoriser.edUid,
   delegated:authoriser.delegated,delegationId:authoriser.delegationId||null,
   ruleVersion:"IRPA-FORM-TEMPLATE-AUTH-V1",authorizedAt:now,createdAt:previous?.createdAt||now,updatedAt:now,
   previousAuthorizationLabel:previous?.authorizationLabel||null,
   previousTemplateFingerprint:previous?.templateFingerprint||null
  };
  await write(env,token,"formTemplateAuthorisations",recordId,record,true);
  await audit(env,token,{formId:form.id,formKey:form.formKey,action:previous?"REAUTHORISE_UPDATED_TEMPLATE":"AUTHORISE",authorizationLabel,previousAuthorizationLabel:previous?.authorizationLabel||null,templateFingerprint:form.templateFingerprint,previousTemplateFingerprint:previous?.templateFingerprint||null,actorUid:uid,actorAuthority:authoriser.authorityRole,edUid:authoriser.edUid,delegated:authoriser.delegated,delegationId:authoriser.delegationId||null,workflowUrl:form.workflowUrl});
  if(previous?.status==="ACTIVE")await write(env,token,"formTemplateAuthorisations",previous.id,{...previous,status:"SUPERSEDED",supersededAt:now,supersededByLabel:authorizationLabel,updatedAt:now},false);
  return json({ok:true,record},201,headers);
 };
}
