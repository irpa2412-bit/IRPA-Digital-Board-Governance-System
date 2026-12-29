import { isExternalSignatureDeclaration, validateSignaturePrerequisiteDeclaration } from "../../src/authorization/signaturePrerequisiteDeclaration.mjs";
import { buildExecutableFormCatalog } from "../../src/authorization/formExecutionRegistry.mjs";
import { completeStaffFormAfterVerifiedSignature } from "./staffFormCompletionLifecycle.mjs";
export async function runStaffFormVerifiedCompletion(args){return completeStaffFormAfterVerifiedSignature(args);}
const clean=v=>String(v??"").trim();
const norm=v=>clean(v).toLowerCase().replace(/[^a-z0-9]/g,"");
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const ACTIVE=new Set(["active","activated","registered"]);
const BOARD="boardsecretary";
const FORM_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION","LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST","LEAVE_CANCELLATION_REQUEST","RETURN_FROM_LEAVE_NOTICE"]);
const FINANCIAL_FORM_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"]);
const STAFF_FIELD_CATALOG=new Map(buildExecutableFormCatalog().filter(form=>form.group==="STAFF").map(form=>[form.workflowType,form.fields]));
const fieldsForForm=formType=>STAFF_FIELD_CATALOG.get(formType)||[];
const financeOwnedFields=formType=>fieldsForForm(formType).filter(field=>String(field.fieldOwner||"APPLICANT").toUpperCase()==="FINANCE");
const currentOffice=p=>String(p?.currentAppointment?.office||p?.office||p?.department||currentTitle(p));
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?null:d;};
const endDate=v=>{const raw=clean(v);return /^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+"T23:59:59.999Z"):date(v);};
const nextRequiredStage=(stages,start=0)=>{for(let i=start;i<stages.length;i++)if(stages[i]?.mandatory!==false)return i;return -1;};
const validateFormPayload=(formType,value,{deferredFields=[]}={})=>{
 const payload=value&&typeof value==="object"&&!Array.isArray(value)?value:{};
 const deferred=new Set([...deferredFields,...financeOwnedFields(formType).map(field=>field.name)]);
 const missing=name=>!deferred.has(name)&&!clean(payload[name]);
 const validNumber=name=>deferred.has(name)||(Number.isFinite(Number(payload[name]))&&Number(payload[name])>0);
 const validDate=name=>deferred.has(name)||date(payload[name])!==null;
 const isLeaveForm=formType.startsWith("LEAVE_")||formType==="RETURN_FROM_LEAVE_NOTICE";
 if(missing("justification")||(!isLeaveForm&&(!validNumber("amount")||missing("currency")||(!deferred.has("currency")&&!["TZS","USD"].includes(clean(payload.currency).toUpperCase()))||missing("period"))))
  fail(422,"REQUIRED_FORM_FIELDS","Financial staff forms require a positive amount, supported currency, period and justification.");
 const leavePeriodForm=["LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST"].includes(formType);
 if(leavePeriodForm&&(missing("leaveType")||missing("leaveStartDate")||missing("leaveEndDate")||(!deferred.has("workingDays")&&(!Number.isFinite(Number(payload.workingDays))||Number(payload.workingDays)<1))||missing("handoverOfficer")||!validDate("leaveStartDate")||!validDate("leaveEndDate")||(!deferred.has("leaveStartDate")&&!deferred.has("leaveEndDate")&&date(payload.leaveEndDate)<date(payload.leaveStartDate))))
  fail(422,"LEAVE_FORM_FIELDS_REQUIRED","Leave category, valid leave dates, working days and handover officer are required.");
 if(["LEAVE_CANCELLATION_REQUEST","LEAVE_EXTENSION_REQUEST","RETURN_FROM_LEAVE_NOTICE"].includes(formType)&&missing("leaveReference"))
  fail(422,"LEAVE_REFERENCE_REQUIRED","Original leave approval reference is required for cancellation, extension or return notice.");
 if(formType==="RETURN_FROM_LEAVE_NOTICE"&&(missing("returnDate")||!validDate("returnDate")))
  fail(422,"RETURN_DATE_REQUIRED","A valid actual return-to-duty date is required.");
 for(const field of financeOwnedFields(formType)){const supplied=payload[field.name];if(supplied!==undefined&&supplied!==null&&String(supplied).trim()!=="")fail(422,"FINANCE_FIELDS_APPLICANT_FORBIDDEN","Finance-owned field "+field.name+" must be completed by the Finance stage, not by the applicant.");}
 if(formType==="EMERGENCY_LOAN_REQUEST"){
  const months=Number(payload.recoveryMonths);
  if(missing("urgencyJustification")||!validNumber("recoveryMonths")||!Number.isInteger(months)||months<1||months>60)
   fail(422,"EMERGENCY_LOAN_TERMS_REQUIRED","Emergency Loan requires urgency justification and a whole-number requested repayment period from 1 to 60 months.");
 }
 if(formType==="SPECIAL_LOAN_REQUEST"){
  const scheduleComplete=!deferred.has("amount")&&!deferred.has("recoveryMonths")&&!deferred.has("monthlyRecovery");
  if(missing("urgencyJustification")||!validNumber("recoveryMonths")||!validNumber("monthlyRecovery")||(scheduleComplete&&Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount))||missing("loanPurpose")||missing("loanTerms"))
   fail(422,"EMERGENCY_LOAN_TERMS_REQUIRED","Special Loan requires urgency justification and a valid repayment schedule not exceeding the requested amount.");
 }
 if(formType==="SALARY_ADVANCE_REQUEST"){
  const scheduleComplete=!deferred.has("amount")&&!deferred.has("recoveryMonths")&&!deferred.has("monthlyRecovery");
  if(!validNumber("recoveryMonths")||!validNumber("monthlyRecovery")||(scheduleComplete&&Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount)))
   fail(422,"INVALID_RECOVERY_SCHEDULE","Salary advance requires a valid repayment schedule not exceeding the requested amount.");
 }
 if(formType==="ALLOWANCE_REQUEST"&&(missing("allowanceType")||missing("paymentCategory")))fail(422,"ALLOWANCE_FIELDS_REQUIRED","Allowance category and entitlement basis are required.");
 if(formType==="PER_DIEM_REQUEST"&&(missing("dutyStation")||missing("travelDates")))fail(422,"PER_DIEM_FIELDS_REQUIRED","Duty station and travel dates are required.");
 if(["REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM"].includes(formType)&&(missing("expenseCategory")||missing("expenseDate")||!validDate("expenseDate")||missing("receiptReference")))
  fail(422,"EXPENSE_EVIDENCE_REQUIRED","Expense category, date and receipt/evidence reference are required.");
 if(formType==="FUNDS_AVAILABILITY_CONFIRMATION"&&(missing("programme")||missing("supportingReference")))fail(422,"FUNDS_AVAILABILITY_APPLICANT_FIELDS_REQUIRED","Funds Availability requires the applicant's programme/activity and supporting reference.");
 if(formType==="OTHER_EMPLOYEE_PAYMENT"&&(missing("paymentCategory")||missing("payee")))fail(422,"OTHER_PAYMENT_FIELDS_REQUIRED","Payment category and beneficiary are required.");
 return payload;
};
const isActive=p=>[p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>ACTIVE.has(norm(v)))&&![p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>["inactive","suspended","terminated","former","archived"].includes(norm(v)));
const currentTitle=p=>String(p?.currentAppointment?.title||p?.currentAppointment?.position||p?.institutionalDesignation||p?.position||p?.role||"");
const appointmentCurrent=p=>{const a=p?.currentAppointment||p||{},from=date(a.effectiveFrom||a.startDate||p?.appointmentDate||p?.appointmentStartDate),to=endDate(a.effectiveTo||a.endDate||p?.tenureEnd||p?.appointmentEndDate);return a.current!==false&&p?.appointmentCurrent!==false&&!!from&&from<=new Date()&&(!to||to>=new Date());};
const plain=doc=>doc?({...(doc.data||{}),id:String(doc.name||"").split("/").pop()}):null;
const encode=v=>v===null||v===undefined?{nullValue:null}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?(Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}):Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}}:{stringValue:String(v)};
const decode=doc=>{const value=v=>{if(!v)return undefined;if(Object.prototype.hasOwnProperty.call(v,"nullValue"))return null;if(Object.prototype.hasOwnProperty.call(v,"stringValue"))return v.stringValue;if(Object.prototype.hasOwnProperty.call(v,"booleanValue"))return v.booleanValue;if(Object.prototype.hasOwnProperty.call(v,"integerValue"))return Number(v.integerValue);if(Object.prototype.hasOwnProperty.call(v,"doubleValue"))return v.doubleValue;if(Object.prototype.hasOwnProperty.call(v,"timestampValue"))return v.timestampValue;if(v.arrayValue)return(v.arrayValue.values||[]).map(value);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,value(x)]));return undefined;};return Object.fromEntries(Object.entries(doc?.fields||{}).map(([k,v])=>[k,value(v)]));};

export function createStaffFormWorkflowRouter(deps){
 const {authenticateFirebaseRequest,readAccessAuthoritySession,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,getFirestoreDocumentsByFieldIn,firestoreDocumentToPlain,createStaffFormSignatureEnvelope,json,corsHeaders,fetchFn=fetch}=deps;
 async function actor(request,env){
  const claims=await authenticateFirebaseRequest(request,env),uid=clean(claims?.user_id);
  if(!uid)fail(401,"AUTH_REQUIRED","Authentication required.");
  const sessionId=clean(request.headers.get("x-irpa-access-session"));
  const session=await readAccessAuthoritySession(env,uid,sessionId);
  if(!clean(session?.authorityRole))fail(403,"ACCESS_AUTHORITY_REQUIRED","Select a verified access authority.");
  const token=await getFirestoreAdminAccessToken(env);
  const rows=await getFirestoreDocumentsByField(env,"employees","uid",uid,token,5);
  const profile=rows.map(firestoreDocumentToPlain).find(p=>clean(p?.uid)===uid);
  if(!profile||!isActive(profile)||!appointmentCurrent(profile))fail(403,"ACTIVE_EMPLOYEE_PROFILE_REQUIRED","A current active Employee Register profile is required.");
  const title=currentTitle(profile);
  if(norm(session.authorityRole)!==norm(title)&&!(Array.isArray(profile.roles)&&profile.roles.some(r=>norm(r)===norm(session.authorityRole))))fail(403,"SELECTED_AUTHORITY_MISMATCH","The selected access authority does not match the current Employee Register appointment.");
  return {uid,claims,session,profile,token};
 }
 async function get(env,token,collection,id){
  const url="https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/"+collection+"/"+encodeURIComponent(id);
  const response=await fetchFn(url,{headers:{Authorization:"Bearer "+token}});
  if(response.status===404)return null;
  if(!response.ok)fail(503,"WORKFLOW_STORE_UNAVAILABLE","Unable to read the staff-form workflow record.");
  const document=await response.json();return {...decode(document),_updateTime:document.updateTime||null};
 }
 async function list(env,token,collection){
  const rows=await getFirestoreDocumentsByField(env,collection,"status","ACTIVE",token,1000).catch(()=>[]);
  return rows.map(firestoreDocumentToPlain).filter(Boolean);
 }
 async function put(env,token,collection,id,data,createOnly=false){
  const base="https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/"+collection;
  const url=new URL(base+(createOnly?"?documentId="+encodeURIComponent(id):"/"+encodeURIComponent(id)));if(!createOnly&&data?._updateTime)url.searchParams.set("currentDocument.updateTime",data._updateTime);
  const response=await fetchFn(url,{method:createOnly?"POST":"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(data).filter(([k])=>k!=="_updateTime").map(([k,v])=>[k,encode(v)]))})});
  if(!response.ok)fail(response.status===409?409:503,"WORKFLOW_STORE_WRITE_FAILED","Unable to persist the staff-form workflow transition.");
 }
 async function auditEvent(env,token,requestId,event){const id=crypto.randomUUID();await put(env,token,"staffFormWorkflowAudit",id,{id,requestId,...event},true);}
 async function startFinalSignature(env,token,record,actorUid,actorProfile={}){
  if(isExternalSignatureDeclaration(record.signatureDeclaration?.type))return record;
  if(record.signatureEnvelopeId)return record;
  if(typeof createStaffFormSignatureEnvelope!=="function")fail(503,"STAFF_SIGNATURE_ENVELOPE_ADAPTER_UNAVAILABLE","The internal Signature Gateway envelope adapter is unavailable.");
  const created=await createStaffFormSignatureEnvelope({env,request:{...record,actorEmail:String(actorProfile.email||actorProfile.emailAddress||""),actorName:String(actorProfile.fullName||actorProfile.name||""),actorProfile},actorUid});
  if(!created?.envelopeId||!created?.externalReference)fail(503,"STAFF_SIGNATURE_ENVELOPE_CREATION_UNVERIFIED","The Signature Gateway did not confirm the staff-form envelope and durable request link.");
  const now=new Date().toISOString(),event={event:"STAFF_SIGNATURE_ENVELOPE_CREATED",actorUid,envelopeId:created.envelopeId,externalReference:created.externalReference,at:now};
  const next={...record,status:"SIGNATURE_PENDING",applicationStatus:"APPROVED",signatureEnvelopeId:created.envelopeId,signatureEnvelopeReference:created.externalReference,signatureStatus:"PENDING",signatureDispatchedAt:now,updatedAt:now,audit:[...(record.audit||[]),event]};
  await put(env,token,"staffFormWorkflowRequests",record.id,next);
  await auditEvent(env,token,record.id,event);
  return next;
 }
 async function staff(env,token){
  const groups=await Promise.all(["status","employmentStatus","registrationStatus"].map((field,i)=>getFirestoreDocumentsByField(env,"employees",field,i===2?"Activated":"Active",token,1000)));
  return [...new Map(groups.flat().map(firestoreDocumentToPlain).filter(p=>p?.uid&&isActive(p)&&appointmentCurrent(p)&&norm(currentTitle(p))!==BOARD).map(p=>[String(p.uid),p])).values()];
 }
 async function mostSeniorDirector(env,token,requesterUid){
  const candidates=(await staff(env,token)).filter(p=>String(p.uid)!==String(requesterUid)&&/director/i.test(currentTitle(p))&&norm(currentTitle(p))!=="executivedirector"&&p.documentApprovalAvailable!==false&&p.approvalEligible!==false);
  const ranked=await Promise.all(candidates.map(async p=>{const rows=await getFirestoreDocumentsByField(env,"administrativeProfiles","subjectUid",String(p.uid),token,5).catch(()=>[]);const admin=rows.map(firestoreDocumentToPlain).find(x=>String(x?.subjectUid)===String(p.uid))||{};const rank=Number(admin.seniorityRank??admin.directorSeniorityRank??admin.hierarchyRank??p.seniorityRank??p.directorSeniorityRank??p.hierarchyRank??p.rank);return {...p,seniorityRank:Number.isSafeInteger(rank)&&rank>0?rank:null,documentApprovalAvailable:admin.documentApprovalAvailable??p.documentApprovalAvailable,approvalEligible:admin.approvalEligible??p.approvalEligible};}));
  return ranked.filter(p=>p.seniorityRank!==null&&p.documentApprovalAvailable!==false&&p.approvalEligible!==false).sort((a,b)=>a.seniorityRank-b.seniorityRank||String(a.fullName||a.name||a.uid).localeCompare(String(b.fullName||b.name||b.uid)))[0]||null;
 }
 const route=async(request,env,pathname=new URL(request.url).pathname)=>{
  if(!pathname.startsWith("/api/staff-form-workflow"))return null;
  const headers=corsHeaders(request);
  try{
   if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
   const who=await actor(request,env),url=new URL(request.url),body=request.method==="GET"?{}:await request.json().catch(()=>({}));
   const admin=norm(who.session.authorityRole)==="executivedirector"&&norm(currentTitle(who.profile))==="executivedirector";
   if(pathname==="/api/staff-form-workflow/archives"&&request.method==="GET"){
    const rows=typeof getFirestoreDocumentsByFieldIn==="function"?await getFirestoreDocumentsByFieldIn(env,"departmentArchives","status",["Active","active","ACTIVE"],who.token,1000):await getFirestoreDocumentsByField(env,"departmentArchives","status","Active",who.token,100);
    const archives=rows.map(row=>({...(firestoreDocumentToPlain(row)||{}),id:String(row?.name||"").split("/").pop()||String(firestoreDocumentToPlain(row)?.id||"")})).filter(item=>item.id&&item.id!=="undefined"&&String(item.status||"").toLowerCase()==="active"&&clean(item.name)&&clean(item.departmentId)).map(item=>({id:item.id,name:clean(item.name),departmentId:clean(item.departmentId),departmentName:clean(item.departmentName),classification:clean(item.classification)||"Internal",archiveType:clean(item.archiveType)||"Departmental Records"})).sort((a,b)=>a.departmentName.localeCompare(b.departmentName)||a.name.localeCompare(b.name));
    return json({ok:true,archives},200,headers);
   }
   if(pathname==="/api/staff-form-workflow/config"&&request.method==="GET"){
    const formType=clean(url.searchParams.get("formType")).toUpperCase();
    if(!FORM_TYPES.has(formType))fail(400,"INVALID_FORM_TYPE","Select a supported staff form.");
    const config=await get(env,who.token,"staffFormWorkflowConfigs",formType);
    return json({ok:true,formType,config:config||null,fieldOptions:fieldsForForm(formType),employees:admin?(await staff(env,who.token)).map(p=>({uid:p.uid,name:p.fullName||p.name||p.uid,appointment:currentTitle(p),office:currentOffice(p)})):[]},200,headers);
   }
   if(pathname==="/api/staff-form-workflow/config"&&request.method==="PUT"){
    if(!admin)fail(403,"ED_AUTHORITY_REQUIRED","Only the current Executive Director authority can configure these routes.");
    const formType=clean(body.formType).toUpperCase(),stages=body.stages;
    if(!FORM_TYPES.has(formType)||!Array.isArray(stages)||stages.length<1)fail(422,"INVALID_ROUTE","A route must contain between 1 and 100 sequential approval stages.");
    const people=await staff(env,who.token),fieldOwners=new Map(),normalized=[];
    for(let i=0;i<stages.length;i++){
     const stage=stages[i]||{},uid=clean(stage.assigneeUid),person=people.find(p=>String(p.uid)===uid);
     if(!person)fail(422,"INVALID_STAGE_ASSIGNEE","Each stage requires an active eligible Employee Register profile.");
     const effectiveFrom=date(stage.effectiveFrom),effectiveTo=stage.effectiveTo?endDate(stage.effectiveTo):null;if(!effectiveFrom||(effectiveTo&&effectiveTo<effectiveFrom))fail(422,"INVALID_STAGE_DATES","Every stage requires a valid effective-from date and an optional end date not before it.");
     if(!Array.isArray(stage.formTypes)||!stage.formTypes.includes(formType))fail(422,"INVALID_STAGE_SCOPE","Every stage must explicitly include this staff form.");
     const fieldNames=[...new Set((Array.isArray(stage.fieldNames)?stage.fieldNames:[]).map(clean).filter(Boolean))];
     for(const fieldName of fieldNames){const field=fieldsForForm(formType).find(item=>item.name===fieldName);if(!field)fail(422,"UNKNOWN_AUTHORISATION_FIELD","Unknown field "+fieldName+".");const owner=String(field.fieldOwner||"APPLICANT").toUpperCase();if(owner==="FINANCE")fail(422,"FINANCE_FIELD_STAGE_FORBIDDEN","Finance-owned fields remain in the separate Finance processing step.");if(owner==="HR"&&!/(human\s*resources|(^|\W)hr($|\W))/i.test(currentTitle(person)+" "+currentOffice(person)))fail(422,"HR_FIELD_STAGE_FORBIDDEN","HR-owned eligibility fields may only be assigned to a current Human Resources officer.");if(fieldOwners.has(fieldName))fail(422,"DUPLICATE_FIELD_OWNER","Each authorisation field may be assigned to only one route stage.");fieldOwners.set(fieldName,uid);}
     normalized.push({sequence:i+1,stageName:clean(stage.stageName)||("Approval stage "+(i+1)),assigneeUid:uid,authorisingOfficerUid:uid,authorisingOffice:currentOffice(person),assigneeName:String(person.fullName||person.name||uid),appointmentTitle:currentTitle(person),decisionType:clean(stage.decisionType)||"AUTHORISE",mandatory:stage.mandatory!==false,fieldNames,effectiveFrom:clean(stage.effectiveFrom),effectiveTo:clean(stage.effectiveTo)||null,formTypes:[formType]});
    }
    if(!normalized.some(stage=>stage.mandatory))fail(422,"MANDATORY_STAGE_REQUIRED","At least one mandatory approval stage is required for each staff form.");
    const finalStageIndex=normalized.map(stage=>stage.mandatory!==false).lastIndexOf(true);
    normalized[finalStageIndex]={...normalized[finalStageIndex],finalAuthorisingStage:true,decisionType:"AUTHORISE"};
    if(formType==="EMERGENCY_LOAN_REQUEST"){
     const firstStageIndex=nextRequiredStage(normalized,0),firstStage=normalized[firstStageIndex];
     if(firstStageIndex<0||!["hrEligibilityStatus","hrEligibilityNotes"].every(name=>(firstStage.fieldNames||[]).includes(name))||finalStageIndex<=firstStageIndex)
      fail(422,"HR_ELIGIBILITY_STAGE_REQUIRED","Emergency Loan must route first through an HR eligibility stage and then to a separate final ED-office decision stage.");
    }
    const financeUid=clean(body.financeAssigneeUid),finance=people.find(p=>String(p.uid)===financeUid);
    if(FINANCIAL_FORM_TYPES.has(formType)&&(!finance||financeUid===who.uid||!/(finance|accountant)/i.test(currentTitle(finance))))fail(422,"INVALID_FINANCE_ASSIGNEE","Financial staff forms require an active Finance/Accountancy handoff. The same person may also hold approval stages.");
    if(!FINANCIAL_FORM_TYPES.has(formType)&&financeUid)fail(422,"UNEXPECTED_FINANCE_ASSIGNEE","Leave and return-to-duty forms do not route to Finance.");
    const current=await get(env,who.token,"staffFormWorkflowConfigs",formType),now=new Date().toISOString();
    const finalAuthoriser=normalized[finalStageIndex];
    const config={formType,version:Number(current?.version||0)+1,stages:normalized,authorisingOffice:finalAuthoriser.authorisingOffice,authorisingOfficerUid:finalAuthoriser.authorisingOfficerUid,authorisingOfficerName:finalAuthoriser.assigneeName,_updateTime:current?._updateTime,financeAssigneeUid:FINANCIAL_FORM_TYPES.has(formType)?financeUid:null,financeAssigneeName:FINANCIAL_FORM_TYPES.has(formType)?String(finance.fullName||finance.name||financeUid):null,updatedByUid:who.uid,updatedAt:now,status:"ACTIVE"};
    await put(env,who.token,"staffFormWorkflowConfigs",formType,config,!(current));
    return json({ok:true,config},200,headers);
   }
   if(pathname==="/api/staff-form-workflow/requests"&&request.method==="POST"){
    const formType=clean(body.formType).toUpperCase();
    if(!FORM_TYPES.has(formType))fail(400,"INVALID_FORM_TYPE","Unsupported staff form.");
    const archiveId=clean(body.archiveId);
    if(!archiveId)fail(422,"ARCHIVE_SELECTION_REQUIRED","Select an active archive for tracing before submitting this form.");
    const archiveRecord=await get(env,who.token,"departmentArchives",archiveId);
    if(!archiveRecord||String(archiveRecord.status||"").toLowerCase()!=="active"||!clean(archiveRecord.name)||!clean(archiveRecord.departmentId))fail(422,"ARCHIVE_SELECTION_INVALID","The selected archive is missing or inactive. Refresh the archive list and select an active archive.");
    const archiveReference={id:archiveId,name:clean(archiveRecord.name),departmentId:clean(archiveRecord.departmentId),departmentName:clean(archiveRecord.departmentName),classification:clean(archiveRecord.classification)||"Internal",archiveType:clean(archiveRecord.archiveType)||"Departmental Records",selectedAt:new Date().toISOString()};
    const signatureDeclaration=validateSignaturePrerequisiteDeclaration(body.signatureDeclaration);
    const config=await get(env,who.token,"staffFormWorkflowConfigs",formType);
    if(!config?.stages?.length||(FINANCIAL_FORM_TYPES.has(formType)&&!config.financeAssigneeUid))fail(409,"WORKFLOW_NOT_CONFIGURED","This staff form has no approved authorisation route and required Finance handoff.");
    let routeStages=[...config.stages];
    if(norm(currentTitle(who.profile))==="executivedirector"){
     const independent=await mostSeniorDirector(env,who.token,who.uid);if(!independent)fail(409,"INDEPENDENT_ED_APPROVER_UNAVAILABLE","An ED-originated request requires an active independent director; no eligible director is available.");
     const independentStage={stageName:"Independent authorisation for ED-originated request",assigneeUid:String(independent.uid),assigneeName:String(independent.fullName||independent.name||independent.uid),appointmentTitle:currentTitle(independent),decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:null,formTypes:[formType]};
     if(["FUNDS_AVAILABILITY_CONFIRMATION","EMERGENCY_LOAN_REQUEST"].includes(formType)){
      routeStages=[...routeStages.filter(s=>String(s.assigneeUid)!==String(independent.uid)&&String(s.assigneeUid)!==who.uid),independentStage].map((s,i)=>({...s,sequence:i+1}));
     }else{
      routeStages=[independentStage,...routeStages.filter(s=>String(s.assigneeUid)!==String(independent.uid))].map((s,i)=>({...s,sequence:i+1}));
     }
    }
    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||(FINANCIAL_FORM_TYPES.has(formType)&&String(config.financeAssigneeUid)===who.uid))fail(403,"SELF_APPROVAL_FORBIDDEN","A requester cannot be assigned to any approval or Finance stage in their own request.");
    const id=crypto.randomUUID(),now=new Date().toISOString(),firstStageIndex=nextRequiredStage(routeStages),stage=routeStages[firstStageIndex];
     const routeAssignedFields=routeStages.filter(stage=>stage.mandatory!==false).flatMap(stage=>Array.isArray(stage.fieldNames)?stage.fieldNames:[]);
     const payload=validateFormPayload(formType,body.payload,{deferredFields:routeAssignedFields});
    const financeFirst=formType==="FUNDS_AVAILABILITY_CONFIRMATION";
    const record={id,formType,requesterUid:who.uid,requesterName:String(who.profile.fullName||who.profile.name||who.uid),requesterEmail:String(who.profile.email||who.profile.emailAddress||who.email||"").trim().toLowerCase(),requesterProfileId:String(who.profile.id||who.profile.profileId||who.uid),requesterAppointment:currentTitle(who.profile),recordOrigin:env.IRPA_ENVIRONMENT==="production"?"PRODUCTION":"TRIAL",archiveReference,signatureDeclaration,externalSignatureDeliveryStatus:isExternalSignatureDeclaration(signatureDeclaration.type)?"AWAITING_EXTERNAL_DELIVERY":"NOT_REQUIRED",payload,status:financeFirst?"FINANCE_PENDING":"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:financeFirst?0:firstStageIndex+1,assignedUid:financeFirst?config.financeAssigneeUid:stage.assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},financeBeforeFinal:financeFirst,financeResumeStage:financeFirst?1:null,authorisingOffice:config.authorisingOffice||routeStages.filter(s=>s.mandatory!==false).at(-1)?.authorisingOffice||"",authorisingOfficerUid:config.authorisingOfficerUid||routeStages.filter(s=>s.mandatory!==false).at(-1)?.authorisingOfficerUid||"",authorisingOfficerName:config.authorisingOfficerName||routeStages.filter(s=>s.mandatory!==false).at(-1)?.assigneeName||"",createdAt:now,updatedAt:now,audit:[{event:"SUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,at:now,stage:0,archiveId:archiveReference.id,archiveName:archiveReference.name,archiveDepartmentId:archiveReference.departmentId}],financeStatus:financeFirst?"PENDING":"NOT_READY"};
    await put(env,who.token,"staffFormWorkflowRequests",id,record,true);
    await auditEvent(env,who.token,id,record.audit[0]);
    return json({ok:true,request:record},201,headers);
   }
   if(pathname==="/api/staff-form-workflow/requests"&&request.method==="GET"){
    const all=await getFirestoreDocumentsByField(env,"staffFormWorkflowRequests","requesterUid",who.uid,who.token,500).catch(()=>[]);
    const own=all.map(firestoreDocumentToPlain).filter(Boolean);
    const assigned=await getFirestoreDocumentsByField(env,"staffFormWorkflowRequests","assignedUid",who.uid,who.token,500).catch(()=>[]);
    const merged=[...new Map([...own,...assigned].map(x=>{const p=firestoreDocumentToPlain(x);const id=String(p?.id||x?.name?.split("/").pop()||p?.reference||p?.requestId||"");return [id,{...p,id}]})).values()].filter(x=>x.id);
    return json({ok:true,requests:merged},200,headers);
   }
   const cancelMatch=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/cancel$/);
   if(cancelMatch&&request.method==="POST"){
    const id=cancelMatch[1],record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(record.requesterUid!==who.uid)fail(403,"CANCELLATION_FORBIDDEN","Only the original requester may cancel this staff-form request.");
    if(record.externalSignatureDeliveryStatus==="SIGNED")fail(409,"EXTERNAL_SIGNATURE_ALREADY_COMPLETED","A verified external signature has already been recorded; this request cannot be cancelled.");
    if(record.externalSignatureDeliveryStatus!=="AWAITING_EXTERNAL_DELIVERY"||record.externalDeliveryDispatchedAt||record.externalDeliveryId)fail(409,"EXTERNAL_DELIVERY_ALREADY_STARTED","This request is no longer awaiting initial external delivery; use the active signature lifecycle to return or revoke it.");
    if(!["PENDING_APPROVAL","FINANCE_PENDING","RETURNED_TO_REQUESTER","APPROVED"].includes(record.status))fail(409,"REQUEST_NOT_CANCELLABLE","This request is not in a cancellable pre-delivery state.");
    const reason=clean(body.reason);if(!reason)fail(422,"CANCELLATION_REASON_REQUIRED","A cancellation reason is required.");
    const now=new Date().toISOString(),event={event:"CANCELLED",actorUid:who.uid,authorityRole:who.session.authorityRole,reason,at:now};
    const next={...record,status:"CANCELLED",applicationStatus:"CANCELLED",externalSignatureDeliveryStatus:"CANCELLED",financeStatus:record.financeStatus==="NOT_APPLICABLE"?"NOT_APPLICABLE":"CANCELLED",assignedUid:null,cancelledAt:now,cancellationReason:reason,updatedAt:now,audit:[...(record.audit||[]),event]};
    await put(env,who.token,"staffFormWorkflowRequests",id,next);await auditEvent(env,who.token,id,event);
    return json({ok:true,request:next},200,headers);
   }
   const reviewMatch=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/review$/);
   if(reviewMatch&&request.method==="POST"){
    const id=reviewMatch[1],record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(record.status!=="PENDING_APPROVAL"||record.assignedUid!==who.uid)fail(403,"NOT_CURRENT_ASSIGNEE","Only the current assigned approver may start review.");
    if(record.requesterUid===who.uid)fail(403,"SELF_REVIEW_FORBIDDEN","A requester cannot review their own application.");
    if(record.applicationStatus==="UNDER_REVIEW")return json({ok:true,request:record},200,headers);
    const now=new Date().toISOString(),event={event:"UNDER_REVIEW",actorUid:who.uid,authorityRole:who.session.authorityRole,stage:record.currentStage,at:now};
    const next={...record,applicationStatus:"UNDER_REVIEW",reviewStartedAt:now,updatedAt:now,audit:[...(record.audit||[]),event]};
    await put(env,who.token,"staffFormWorkflowRequests",id,next);await auditEvent(env,who.token,id,event);return json({ok:true,request:next},200,headers);
   }
   const resubmitMatch=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/resubmit$/);
   if(resubmitMatch&&request.method==="POST"){
    const id=resubmitMatch[1],record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(record.requesterUid!==who.uid||record.status!=="RETURNED_TO_REQUESTER")fail(403,"RESUBMISSION_FORBIDDEN","Only the original requester may resubmit a returned request.");
    const signatureDeclaration=validateSignaturePrerequisiteDeclaration(body.signatureDeclaration??record.signatureDeclaration);
    const suppliedPayload=body.payload??record.payload;
    const config=await get(env,who.token,"staffFormWorkflowConfigs",record.formType);
    if(!config?.stages?.length||(FINANCIAL_FORM_TYPES.has(record.formType)&&!config.financeAssigneeUid))fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route and required Finance handoff are required before resubmission.");
    let routeStages=[...config.stages];
    if(norm(currentTitle(who.profile))==="executivedirector"){
     const independent=await mostSeniorDirector(env,who.token,who.uid);if(!independent)fail(409,"INDEPENDENT_ED_APPROVER_UNAVAILABLE","An ED-originated request requires an active independent director; no eligible director is available.");
     routeStages=[{sequence:1,stageName:"Independent authorisation for ED-originated request",assigneeUid:String(independent.uid),assigneeName:String(independent.fullName||independent.name||independent.uid),appointmentTitle:currentTitle(independent),decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:null,formTypes:[record.formType]},...routeStages.filter(s=>String(s.assigneeUid)!==String(independent.uid))].map((s,i)=>({...s,sequence:i+1}));
    }
    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||(FINANCIAL_FORM_TYPES.has(record.formType)&&String(config.financeAssigneeUid)===who.uid))fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route is required before resubmission.");
    const firstStageIndex=nextRequiredStage(routeStages);if(firstStageIndex<0)fail(409,"WORKFLOW_NOT_CONFIGURED","At least one mandatory approval stage is required.");
    const now=new Date().toISOString(),event={event:"RESUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,stage:1,at:now};
    const routeAssignedFields=routeStages.filter(stage=>stage.mandatory!==false).flatMap(stage=>Array.isArray(stage.fieldNames)?stage.fieldNames:[]);
    const payload=validateFormPayload(record.formType,suppliedPayload,{deferredFields:routeAssignedFields});
    const finalAuthoriser=routeStages.filter(s=>s.mandatory!==false).at(-1);
     const next={...record,signatureDeclaration,externalSignatureDeliveryStatus:isExternalSignatureDeclaration(signatureDeclaration.type)?"AWAITING_EXTERNAL_DELIVERY":"NOT_REQUIRED",payload,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:firstStageIndex+1,assignedUid:routeStages[firstStageIndex].assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},authorisingOffice:finalAuthoriser?.authorisingOffice||"",authorisingOfficerUid:finalAuthoriser?.authorisingOfficerUid||"",authorisingOfficerName:finalAuthoriser?.assigneeName||"",updatedAt:now,audit:[...(record.audit||[]),event],returnReason:null,financeStatus:"NOT_READY"};
    await put(env,who.token,"staffFormWorkflowRequests",id,next);await auditEvent(env,who.token,id,event);return json({ok:true,request:next},200,headers);
   }
   const stageFieldsMatch=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/fields$/);
   if(stageFieldsMatch&&request.method==="POST"){
    const id=stageFieldsMatch[1],record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(record.status!=="PENDING_APPROVAL"||record.assignedUid!==who.uid||record.requesterUid===who.uid)
      fail(403,"NOT_CURRENT_ASSIGNEE","Only the current assigned approver may edit stage-owned fields.");
    const stage=record.routeSnapshot?.stages?.[Number(record.currentStage)-1];
    if(!stage||stage.mandatory===false||String(stage.assigneeUid)!==who.uid||String(stage.authorisingOfficerUid||stage.assigneeUid)!==who.uid)
      fail(409,"STAGE_MISMATCH","The request is not assigned to this mandatory approval stage.");
    if(norm(stage.appointmentTitle)!==norm(currentTitle(who.profile))||norm(currentTitle(who.profile))===BOARD)
      fail(403,"APPROVER_APPOINTMENT_CHANGED","The assigned approval appointment is no longer current.");
    const from=date(stage.effectiveFrom),to=stage.effectiveTo?endDate(stage.effectiveTo):null,nowDate=new Date();
    if(!from||from>nowDate||(to&&to<nowDate))fail(403,"APPROVAL_STAGE_OUTSIDE_EFFECTIVE_DATES","This approval stage is outside its configured effective period.");
    const allowed=new Set(Array.isArray(stage.fieldNames)?stage.fieldNames:[]);
    if(!allowed.size)fail(409,"NO_STAGE_FIELDS_ASSIGNED","No fields are assigned to this approval stage.");
    const supplied=body.fields&&typeof body.fields==="object"&&!Array.isArray(body.fields)?body.fields:{};
    const keys=Object.keys(supplied);
    if(!keys.length)fail(422,"STAGE_FIELDS_REQUIRED","Provide at least one assigned field to update.");
    if(keys.some(key=>!allowed.has(key)))fail(403,"STAGE_FIELD_SCOPE_FORBIDDEN","An approval stage may update only its explicitly assigned fields.");
    const catalogue=new Map(fieldsForForm(record.formType).map(field=>[field.name,field]));
    const patch={};
    for(const key of keys){
      const field=catalogue.get(key),raw=supplied[key];
      if(!field)fail(422,"UNKNOWN_STAGE_FIELD","The assigned field is not in the registered staff-form catalogue.");
      if(String(field.fieldOwner||"APPLICANT").toUpperCase()==="FINANCE"||String(field.editableByStage||"APPLICANT").toUpperCase()==="FINANCE")
        fail(403,"FINANCE_FIELD_STAGE_FORBIDDEN","Finance-owned fields may only be completed by the Finance processing stage.");
      if(raw===null||raw===undefined||String(raw).trim()===""){
        if(field.required)fail(422,"STAGE_FIELD_REQUIRED","The assigned field "+field.label+" is required.");
        patch[key]="";
        continue;
      }
      if(field.type==="number"){
        const number=Number(raw);
        if(!Number.isFinite(number)||number<0)fail(422,"INVALID_STAGE_FIELD_VALUE","The field "+field.label+" must be a non-negative number.");
        patch[key]=number;
      }else if(field.type==="date"){
        const value=String(raw).trim(),parsed=date(value);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!parsed||parsed.toISOString().slice(0,10)!==value)
          fail(422,"INVALID_STAGE_FIELD_VALUE","The field "+field.label+" must be a valid date in YYYY-MM-DD format.");
        patch[key]=value;
      }else if(field.type==="select"){
        const value=String(raw).trim();
        if(!Array.isArray(field.options)||!field.options.includes(value))fail(422,"INVALID_STAGE_FIELD_OPTION","Choose a registered option for "+field.label+".");
        patch[key]=value;
      }else{
        if(typeof raw!=="string"&&typeof raw!=="number")fail(422,"INVALID_STAGE_FIELD_VALUE","The field "+field.label+" must be text.");
        const value=String(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,"").trim();
        if(value.length>5000)fail(422,"STAGE_FIELD_TOO_LONG","The field "+field.label+" exceeds the 5,000 character limit.");
        patch[key]=value;
      }
    }
    const mergedPayload={...record.payload,...patch};
    const stillDeferred=(record.routeSnapshot?.stages||[]).filter(item=>item.mandatory!==false).flatMap(item=>(item.fieldNames||[]).filter(fieldName=>!clean(mergedPayload[fieldName])));
    const payload=validateFormPayload(record.formType,mergedPayload,{deferredFields:stillDeferred});
    const now=new Date().toISOString(),changed=Object.keys(patch);
    const event={event:"STAGE_FIELDS_UPDATED",actorUid:who.uid,authorityRole:who.session.authorityRole,stage:Number(record.currentStage),stageName:stage.stageName||("Approval stage "+record.currentStage),fields:changed,at:now};
    const next={...record,payload,stageFieldUpdates:[...(record.stageFieldUpdates||[]),{stage:Number(record.currentStage),stageName:stage.stageName||"",actorUid:who.uid,fields:changed,at:now}],updatedAt:now,audit:[...(record.audit||[]),event]};
    await put(env,who.token,"staffFormWorkflowRequests",id,next);
    await auditEvent(env,who.token,id,event);
    return json({ok:true,request:next,updatedFields:changed},200,headers);
   }
   const match=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/(decision|finance)$/);
   if(match&&request.method==="POST"){
    const [,id,action]=match,record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(action==="decision"){
     if(record.status!=="PENDING_APPROVAL"||record.assignedUid!==who.uid)fail(403,"NOT_CURRENT_ASSIGNEE","Only the current assigned approver may decide this stage.");
     if(record.requesterUid===who.uid)fail(403,"SELF_APPROVAL_FORBIDDEN","A requester cannot approve or review their own request.");
     const stage=record.routeSnapshot?.stages?.[Number(record.currentStage)-1];
     if(!stage||stage.assigneeUid!==who.uid||String(stage.authorisingOfficerUid||stage.assigneeUid)!==who.uid)fail(409,"STAGE_MISMATCH","The request is not assigned to this approval office and officer.");
     if(norm(stage.appointmentTitle)!==norm(currentTitle(who.profile))||norm(currentTitle(who.profile))===BOARD)fail(403,"APPROVER_APPOINTMENT_CHANGED","The assigned approval appointment is no longer current; the route must be reassigned by an authorised administrator.");
     const from=date(stage.effectiveFrom),to=stage.effectiveTo?endDate(stage.effectiveTo):null,nowDate=new Date();if(!from||from>nowDate||(to&&to<nowDate))fail(403,"APPROVAL_STAGE_OUTSIDE_EFFECTIVE_DATES","This approval stage is outside its configured effective period.");
     const decision=clean(body.decision).toUpperCase(),reason=clean(body.reason);
     if(!["APPROVE","RETURN","REJECT"].includes(decision)||(["RETURN","REJECT"].includes(decision)&&!reason))fail(422,"INVALID_DECISION","Choose Approve, Return or Reject; a reason is required for Return and Reject.");
     if(decision==="APPROVE"){
      const missing=(stage.fieldNames||[]).filter(name=>!clean(record.payload?.[name]));
      if(missing.length)fail(409,"STAGE_FIELDS_REQUIRED","Complete all fields assigned to this stage before approval: "+missing.join(", "));
      if(record.formType==="EMERGENCY_LOAN_REQUEST"&&(stage.fieldNames||[]).includes("hrEligibilityStatus")&&clean(record.payload?.hrEligibilityStatus)!=="ELIGIBLE")fail(409,"HR_ELIGIBILITY_NOT_CONFIRMED","HR must record ELIGIBLE before an Emergency Loan can proceed to Finance.");
     }
     const now=new Date().toISOString(),audit=[...(record.audit||[]),{event:decision,actorUid:who.uid,authorityRole:who.session.authorityRole,stage:record.currentStage,stageName:stage.stageName||("Approval stage "+record.currentStage),authorisedFields:decision==="APPROVE"?(stage.fieldNames||[]):[],reason,at:now}];
     let next={...record,audit,updatedAt:now};
     if(decision==="REJECT")next={...next,status:"REJECTED",applicationStatus:"REJECTED",assignedUid:null,financeStatus:"NOT_READY"};
     else if(decision==="RETURN")next={...next,status:"RETURNED_TO_REQUESTER",applicationStatus:"RETURNED",assignedUid:record.requesterUid,returnReason:reason};
     else {
      const followingIndex=nextRequiredStage(record.routeSnapshot.stages,Number(record.currentStage));
      const finalStageIndex=record.routeSnapshot.stages.map(stage=>stage.mandatory!==false).lastIndexOf(true);
      const financeBeforeFinalTypes=new Set(["FUNDS_AVAILABILITY_CONFIRMATION","EMERGENCY_LOAN_REQUEST"]);
      if(financeBeforeFinalTypes.has(record.formType)&&followingIndex>=0&&followingIndex===finalStageIndex){
       next={...next,status:"FINANCE_PENDING",applicationStatus:"UNDER_REVIEW",currentStage:finalStageIndex+1,assignedUid:record.routeSnapshot.financeAssigneeUid,financeStatus:"PENDING",financeBeforeFinal:true,financeResumeStage:finalStageIndex+1};
      }else if(followingIndex>=0){
       const following=record.routeSnapshot.stages[followingIndex];next={...next,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:followingIndex+1,assignedUid:following.assigneeUid};
      }else if(FINANCIAL_FORM_TYPES.has(record.formType)&&!financeBeforeFinalTypes.has(record.formType)){
       next={...next,status:"FINANCE_PENDING",applicationStatus:"APPROVED",currentStage:record.routeSnapshot.stages.length+1,assignedUid:record.routeSnapshot.financeAssigneeUid,financeStatus:"PENDING",allAuthorisationsCompleteAt:now};
      }else{
       next={...next,status:"APPROVED",applicationStatus:"APPROVED",assignedUid:null,financeStatus:record.financeStatus==="COMPLETED"?"COMPLETED":"NOT_APPLICABLE",allAuthorisationsCompleteAt:now};
      }
     }
     if(decision==="APPROVE"&&next.status==="APPROVED"){
      const delivered=await startFinalSignature(env,who.token,next,who.uid,who.profile);
      await auditEvent(env,who.token,id,audit[audit.length-1]);
      return json({ok:true,request:delivered},200,headers);
     }
     await put(env,who.token,"staffFormWorkflowRequests",id,next);
     await auditEvent(env,who.token,id,audit[audit.length-1]);
     return json({ok:true,request:next},200,headers);
    }
    if(record.status!=="FINANCE_PENDING"||record.assignedUid!==who.uid||record.requesterUid===who.uid)fail(403,"FINANCE_HANDOFF_FORBIDDEN","Only the separately assigned Finance officer may process this Finance stage.");
    if(who.uid===record.requesterUid||norm(currentTitle(who.profile))===BOARD||!/(finance|accountant)/i.test(currentTitle(who.profile)))fail(403,"FINANCE_PROFILE_REQUIRED","A current Finance/Accountancy appointment is required for payment processing.");
    const transactionReference=clean(body.transactionReference),decision=clean(body.decision).toUpperCase(),reason=clean(body.reason);
    const financeBeforeFinal=record.financeBeforeFinal===true;
    if(decision==="COMPLETE"&&!financeBeforeFinal&&isExternalSignatureDeclaration(record.signatureDeclaration?.type)&&record.externalSignatureDeliveryStatus!=="SIGNED")fail(409,"EXTERNAL_SIGNATURE_PENDING","This request requires a verified external signature before payment completion. The staff-form route cannot mark it signed while external delivery/signature remains pending.");
    if(decision==="COMPLETE"&&!financeBeforeFinal&&!transactionReference)fail(422,"PAYMENT_REFERENCE_REQUIRED","A bank/payment transaction reference is required to complete Finance processing.");
    if(!["COMPLETE","RETURN"].includes(decision)||decision==="RETURN"&&!reason)fail(422,"INVALID_FINANCE_DECISION","Finance must complete with a transaction reference or return with a reason.");
    const suppliedFinanceFields=body.financeFields&&typeof body.financeFields==="object"&&!Array.isArray(body.financeFields)?body.financeFields:{};
     const financePatch={};
     for(const field of financeOwnedFields(record.formType)){const value=suppliedFinanceFields[field.name];if(decision==="COMPLETE"&&field.required!==false&&(value===undefined||value===null||String(value).trim()===""))fail(422,"FINANCE_FIELDS_REQUIRED","Finance must complete the "+field.label+" field before processing.");if(value!==undefined&&value!==null&&String(value).trim()!==""){if(field.type==="number"&&(!Number.isFinite(Number(value))||Number(value)<0))fail(422,"INVALID_FINANCE_FIELD","Finance field "+field.name+" must be a valid non-negative number.");financePatch[field.name]=field.type==="number"?Number(value):String(value).trim();}}
     if(decision==="COMPLETE"&&record.formType==="EMERGENCY_LOAN_REQUEST"){
      const months=Number(record.payload?.recoveryMonths),monthly=Number(financePatch.monthlyRecovery);
      if(!String(financePatch.verifiedRepaymentSchedule||"").trim()||!Number.isInteger(months)||months<1||months>60||!Number.isFinite(monthly)||monthly<=0||monthly*months>Number(record.payload?.amount))
       fail(422,"INVALID_EMERGENCY_LOAN_FINANCE_SCHEDULE","Finance must record a verified repayment schedule and a positive monthly recovery amount that does not exceed the applicant's requested amount over the requested period.");
    }
    const now=new Date().toISOString(),financeEvent={event:financeBeforeFinal&&decision==="COMPLETE"?"FINANCE_VERIFIED":"FINANCE_"+decision,actorUid:who.uid,authorityRole:who.session.authorityRole,financeFields:Object.keys(financePatch),reason,transactionReference:decision==="COMPLETE"&&!financeBeforeFinal?transactionReference:null,at:now},next={...record,payload:{...record.payload,...financePatch},financeFieldsCompletedByUid:who.uid,financeFieldsCompletedAt:now,status:decision==="COMPLETE"?"COMPLETED":"RETURNED_TO_REQUESTER",applicationStatus:decision==="COMPLETE"?"COMPLETED":"RETURNED",financeStatus:decision==="COMPLETE"?"COMPLETED":"RETURNED",paymentTransactionReference:decision==="COMPLETE"&&!financeBeforeFinal?transactionReference:null,financeReason:reason,updatedAt:now,assignedUid:null,audit:[...(record.audit||[]),financeEvent]};
    if(decision==="COMPLETE"&&financeBeforeFinal){
      const resumeStageNumber=Number(record.financeResumeStage||record.currentStage);
      const resumeIndex=nextRequiredStage(record.routeSnapshot?.stages||[],Math.max(0,resumeStageNumber-1));
      const resumeStage=resumeIndex>=0?record.routeSnapshot.stages[resumeIndex]:null;
      if(!resumeStage)fail(409,"FINAL_ED_STAGE_MISSING","The configured final authorisation stage is unavailable after Finance verification.");
      const resumed={...next,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:resumeIndex+1,assignedUid:resumeStage.assigneeUid,financeBeforeFinal:false,financeResumeStage:null,financeVerificationCompletedAt:now,allAuthorisationsCompleteAt:null};
      await put(env,who.token,"staffFormWorkflowRequests",id,resumed);
      await auditEvent(env,who.token,id,financeEvent);
      return json({ok:true,request:resumed},200,headers);
    }
    if(decision==="COMPLETE"){
      const delivered=await startFinalSignature(env,who.token,next,who.uid,who.profile);
      await auditEvent(env,who.token,id,financeEvent);
      return json({ok:true,request:delivered},200,headers);
    }
    await put(env,who.token,"staffFormWorkflowRequests",id,next);
    await auditEvent(env,who.token,id,financeEvent);
    return json({ok:true,request:next},200,headers);
   }
   fail(404,"NOT_FOUND","Staff-form workflow endpoint not found.");
  }catch(error){return json({ok:false,error:String(error?.message||"Staff form workflow failed."),code:String(error?.code||"STAFF_FORM_WORKFLOW_FAILED")},Number(error?.status)||500,headers);}
 };
 return route;
}
