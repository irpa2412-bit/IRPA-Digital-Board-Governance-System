const clean=v=>String(v??"").trim();
const norm=v=>clean(v).toLowerCase().replace(/[^a-z0-9]/g,"");
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const ACTIVE=new Set(["active","activated","registered"]);
const BOARD="boardsecretary";
release/staff-form-authorization-workflow
const FORM_TYPES=new Set(["SALARY_ADVANCE_REQUEST","FUNDS_AVAILABILITY_CONFIRMATION","EMERGENCY_LOAN_REQUEST"]);
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?null:d;};
const endDate=v=>{const raw=clean(v);return /^\\d{4}-\\d{2}-\\d{2}$/.test(raw)?new Date(raw+"T23:59:59.999Z"):date(v);};

const FORM_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION","LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST","LEAVE_CANCELLATION_REQUEST","RETURN_FROM_LEAVE_NOTICE"]);
const FINANCIAL_FORM_TYPES=new Set(["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION"]);
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?null:d;};
const endDate=v=>{const raw=clean(v);return /^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+"T23:59:59.999Z"):date(v);};
main
const nextRequiredStage=(stages,start=0)=>{for(let i=start;i<stages.length;i++)if(stages[i]?.mandatory!==false)return i;return -1;};
const isActive=p=>[p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>ACTIVE.has(norm(v)))&&![p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>["inactive","suspended","terminated","former","archived"].includes(norm(v)));
const currentTitle=p=>String(p?.currentAppointment?.title||p?.currentAppointment?.position||p?.institutionalDesignation||p?.position||p?.role||"");
const appointmentCurrent=p=>{const a=p?.currentAppointment||p||{},from=date(a.effectiveFrom||a.startDate||p?.appointmentDate||p?.appointmentStartDate),to=endDate(a.effectiveTo||a.endDate||p?.tenureEnd||p?.appointmentEndDate);return a.current!==false&&p?.appointmentCurrent!==false&&!!from&&from<=new Date()&&(!to||to>=new Date());};
const plain=doc=>doc?({...(doc.data||{}),id:String(doc.name||"").split("/").pop()}):null;
const encode=v=>v===null||v===undefined?{nullValue:null}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?(Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}):Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}}:{stringValue:String(v)};
const decode=doc=>{const value=v=>{if(!v)return undefined;if(Object.prototype.hasOwnProperty.call(v,"nullValue"))return null;if(Object.prototype.hasOwnProperty.call(v,"stringValue"))return v.stringValue;if(Object.prototype.hasOwnProperty.call(v,"booleanValue"))return v.booleanValue;if(Object.prototype.hasOwnProperty.call(v,"integerValue"))return Number(v.integerValue);if(Object.prototype.hasOwnProperty.call(v,"doubleValue"))return v.doubleValue;if(Object.prototype.hasOwnProperty.call(v,"timestampValue"))return v.timestampValue;if(v.arrayValue)return(v.arrayValue.values||[]).map(value);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,value(x)]));return undefined;};return Object.fromEntries(Object.entries(doc?.fields||{}).map(([k,v])=>[k,value(v)]));};

export function createStaffFormWorkflowRouter(deps){
 const {authenticateFirebaseRequest,readAccessAuthoritySession,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,json,corsHeaders,fetchFn=fetch}=deps;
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
   if(pathname==="/api/staff-form-workflow/config"&&request.method==="GET"){
    const formType=clean(url.searchParams.get("formType")).toUpperCase();
    if(!FORM_TYPES.has(formType))fail(400,"INVALID_FORM_TYPE","Select a supported staff form.");
    const config=await get(env,who.token,"staffFormWorkflowConfigs",formType);
    return json({ok:true,formType,config:config||null,employees:admin?(await staff(env,who.token)).map(p=>({uid:p.uid,name:p.fullName||p.name||p.uid,appointment:currentTitle(p)})):[]},200,headers);
   }
   if(pathname==="/api/staff-form-workflow/config"&&request.method==="PUT"){
    if(!admin)fail(403,"ED_AUTHORITY_REQUIRED","Only the current Executive Director authority can configure these routes.");
    const formType=clean(body.formType).toUpperCase(),stages=body.stages;
    if(!FORM_TYPES.has(formType)||!Array.isArray(stages)||stages.length<1)fail(422,"INVALID_ROUTE","A route must contain between 1 and 100 sequential approval stages.");
    const people=await staff(env,who.token),seen=new Set(),normalized=[];
    for(let i=0;i<stages.length;i++){
     const stage=stages[i]||{},uid=clean(stage.assigneeUid),person=people.find(p=>String(p.uid)===uid);
     if(!person||uid===who.uid||seen.has(uid))fail(422,"INVALID_STAGE_ASSIGNEE","Each stage requires a distinct active eligible Employee Register profile; the configuring ED cannot assign themself.");
     const effectiveFrom=date(stage.effectiveFrom),effectiveTo=stage.effectiveTo?endDate(stage.effectiveTo):null;if(!effectiveFrom||(effectiveTo&&effectiveTo<effectiveFrom))fail(422,"INVALID_STAGE_DATES","Every stage requires a valid effective-from date and an optional end date not before it.");
     if(!Array.isArray(stage.formTypes)||!stage.formTypes.includes(formType))fail(422,"INVALID_STAGE_SCOPE","Every stage must explicitly include this staff form.");
     seen.add(uid);normalized.push({sequence:i+1,stageName:clean(stage.stageName)||("Approval stage "+(i+1)),assigneeUid:uid,assigneeName:String(person.fullName||person.name||uid),appointmentTitle:currentTitle(person),decisionType:clean(stage.decisionType)||"AUTHORISE",mandatory:stage.mandatory!==false,effectiveFrom:clean(stage.effectiveFrom),effectiveTo:clean(stage.effectiveTo)||null,formTypes:[formType]});
    }
    if(!normalized.some(stage=>stage.mandatory))fail(422,"MANDATORY_STAGE_REQUIRED","At least one mandatory approval stage is required for each staff form.");
    const financeUid=clean(body.financeAssigneeUid),finance=people.find(p=>String(p.uid)===financeUid);
 release/staff-form-authorization-workflow
    if(!finance||financeUid===who.uid||seen.has(financeUid)||!/(finance|accountant)/i.test(currentTitle(finance)))fail(422,"INVALID_FINANCE_ASSIGNEE","Finance handoff requires a distinct active Finance/Accountancy profile.");
    const current=await get(env,who.token,"staffFormWorkflowConfigs",formType),now=new Date().toISOString();
    const config={formType,version:Number(current?.version||0)+1,stages:normalized,_updateTime:current?._updateTime,financeAssigneeUid:financeUid,financeAssigneeName:String(finance.fullName||finance.name||financeUid),updatedByUid:who.uid,updatedAt:now,status:"ACTIVE"};

    if(FINANCIAL_FORM_TYPES.has(formType)&&(!finance||financeUid===who.uid||seen.has(financeUid)||!/(finance|accountant)/i.test(currentTitle(finance))))fail(422,"INVALID_FINANCE_ASSIGNEE","Financial staff forms require a distinct active Finance/Accountancy handoff.");
    if(!FINANCIAL_FORM_TYPES.has(formType)&&financeUid)fail(422,"UNEXPECTED_FINANCE_ASSIGNEE","Leave and return-to-duty forms do not route to Finance.");
    const current=await get(env,who.token,"staffFormWorkflowConfigs",formType),now=new Date().toISOString();
    const config={formType,version:Number(current?.version||0)+1,stages:normalized,_updateTime:current?._updateTime,financeAssigneeUid:FINANCIAL_FORM_TYPES.has(formType)?financeUid:null,financeAssigneeName:FINANCIAL_FORM_TYPES.has(formType)?String(finance.fullName||finance.name||financeUid):null,updatedByUid:who.uid,updatedAt:now,status:"ACTIVE"};
 main
    await put(env,who.token,"staffFormWorkflowConfigs",formType,config,!(current));
    return json({ok:true,config},200,headers);
   }
   if(pathname==="/api/staff-form-workflow/requests"&&request.method==="POST"){
    const formType=clean(body.formType).toUpperCase();
    if(!FORM_TYPES.has(formType))fail(400,"INVALID_FORM_TYPE","Unsupported staff form.");
    const config=await get(env,who.token,"staffFormWorkflowConfigs",formType);
 release/staff-form-authorization-workflow
    if(!config?.stages?.length||!config.financeAssigneeUid)fail(409,"WORKFLOW_NOT_CONFIGURED","This staff form has no approved authorisation route and cannot be submitted.");

    if(!config?.stages?.length||(FINANCIAL_FORM_TYPES.has(formType)&&!config.financeAssigneeUid))fail(409,"WORKFLOW_NOT_CONFIGURED","This staff form has no approved authorisation route and required Finance handoff.");
 main
    let routeStages=[...config.stages];
    if(norm(currentTitle(who.profile))==="executivedirector"){
     const independent=await mostSeniorDirector(env,who.token,who.uid);if(!independent)fail(409,"INDEPENDENT_ED_APPROVER_UNAVAILABLE","An ED-originated request requires an active independent director; no eligible director is available.");
     routeStages=[{sequence:1,stageName:"Independent authorisation for ED-originated request",assigneeUid:String(independent.uid),assigneeName:String(independent.fullName||independent.name||independent.uid),appointmentTitle:currentTitle(independent),decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:null,formTypes:[formType]},...routeStages.filter(s=>String(s.assigneeUid)!==String(independent.uid))].map((s,i)=>({...s,sequence:i+1}));
    }
release/staff-form-authorization-workflow
    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||String(config.financeAssigneeUid)===who.uid)fail(403,"SELF_APPROVAL_FORBIDDEN","A requester cannot be assigned to any approval or Finance stage in their own request.");
    const id=crypto.randomUUID(),now=new Date().toISOString(),firstStageIndex=nextRequiredStage(routeStages),stage=routeStages[firstStageIndex];
    const payload=body.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload:{};
    if(!clean(payload.justification)||!(Number(payload.amount)>0)||!["TZS","USD"].includes(clean(payload.currency).toUpperCase())||!clean(payload.period))fail(422,"REQUIRED_FORM_FIELDS","A positive amount, supported currency, period and justification are required.");
    if(formType==="FUNDS_AVAILABILITY_CONFIRMATION"&&(!clean(payload.programme)||!clean(payload.budgetLine)||!clean(payload.fundingSource)))fail(422,"FUNDS_CONFIRMATION_FIELDS_REQUIRED","Programme/activity, budget line and funding source are required.");
    if(formType==="EMERGENCY_LOAN_REQUEST"&&(!clean(payload.urgencyJustification)||!(Number(payload.recoveryMonths)>0)||!(Number(payload.monthlyRecovery)>0)||Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount)))fail(422,"EMERGENCY_LOAN_TERMS_REQUIRED","Emergency loan requires urgency justification and a valid repayment schedule not exceeding the requested amount.");
    if(formType==="SALARY_ADVANCE_REQUEST"&&(!(Number(payload.recoveryMonths)>0)||!(Number(payload.monthlyRecovery)>0)||Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount)))fail(422,"INVALID_RECOVERY_SCHEDULE","Salary advance requires a valid repayment schedule not exceeding the requested amount.");
    const record={id,formType,requesterUid:who.uid,requesterName:String(who.profile.fullName||who.profile.name||who.uid),requesterAppointment:currentTitle(who.profile),payload,status:"PENDING_APPROVAL",currentStage:firstStageIndex+1,assignedUid:stage.assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},createdAt:now,updatedAt:now,audit:[{event:"SUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,at:now,stage:0}],financeStatus:"NOT_READY"};

    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||(FINANCIAL_FORM_TYPES.has(formType)&&String(config.financeAssigneeUid)===who.uid))fail(403,"SELF_APPROVAL_FORBIDDEN","A requester cannot be assigned to any approval or Finance stage in their own request.");
    const id=crypto.randomUUID(),now=new Date().toISOString(),firstStageIndex=nextRequiredStage(routeStages),stage=routeStages[firstStageIndex];
    const payload=body.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload:{};
    const isLeaveForm=formType.startsWith("LEAVE_")||formType==="RETURN_FROM_LEAVE_NOTICE";
    if(!clean(payload.justification)||(!isLeaveForm&&(!(Number(payload.amount)>0)||!["TZS","USD"].includes(clean(payload.currency).toUpperCase())||!clean(payload.period))))fail(422,"REQUIRED_FORM_FIELDS","Financial staff forms require a positive amount, supported currency, period and justification.");
    const leavePeriodForm=["LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST"].includes(formType);
    if(leavePeriodForm&&(!clean(payload.leaveType)||!clean(payload.leaveStartDate)||!clean(payload.leaveEndDate)||!Number.isFinite(Number(payload.workingDays))||Number(payload.workingDays)<1||!clean(payload.handoverOfficer)||date(payload.leaveStartDate)===null||date(payload.leaveEndDate)===null||date(payload.leaveEndDate)<date(payload.leaveStartDate)))fail(422,"LEAVE_FORM_FIELDS_REQUIRED","Leave category, valid leave dates, working days and handover officer are required.");
    if(["LEAVE_CANCELLATION_REQUEST","LEAVE_EXTENSION_REQUEST","RETURN_FROM_LEAVE_NOTICE"].includes(formType)&&!clean(payload.leaveReference))fail(422,"LEAVE_REFERENCE_REQUIRED","Original leave approval reference is required for cancellation, extension or return notice.");
    if(formType==="RETURN_FROM_LEAVE_NOTICE"&&(!clean(payload.returnDate)||date(payload.returnDate)===null))fail(422,"RETURN_DATE_REQUIRED","A valid actual return-to-duty date is required.");
    if(formType==="FUNDS_AVAILABILITY_CONFIRMATION"&&(!clean(payload.programme)||!clean(payload.budgetLine)||!clean(payload.fundingSource)||!clean(payload.availableBalance)||!Number.isFinite(Number(payload.availableBalance))||Number(payload.availableBalance)<0||!(Number(payload.requestedAmount)>0)||!clean(payload.confirmationBasis)||!clean(payload.availabilityNotes)))fail(422,"FUNDS_CONFIRMATION_FIELDS_REQUIRED","Programme/activity, budget line, funding source, available balance, ledger reference and Finance verification notes are required.");
    if(["EMERGENCY_LOAN_REQUEST","SPECIAL_LOAN_REQUEST"].includes(formType)&&(!clean(payload.urgencyJustification)||!(Number(payload.recoveryMonths)>0)||!(Number(payload.monthlyRecovery)>0)||Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount)||formType==="SPECIAL_LOAN_REQUEST"&&(!clean(payload.loanPurpose)||!clean(payload.loanTerms))))fail(422,"EMERGENCY_LOAN_TERMS_REQUIRED","Emergency loan requires urgency justification and a valid repayment schedule not exceeding the requested amount.");
    if(formType==="SALARY_ADVANCE_REQUEST"&&(!(Number(payload.recoveryMonths)>0)||!(Number(payload.monthlyRecovery)>0)||Number(payload.monthlyRecovery)*Number(payload.recoveryMonths)>Number(payload.amount)))fail(422,"INVALID_RECOVERY_SCHEDULE","Salary advance requires a valid repayment schedule not exceeding the requested amount.");
    if(formType==="ALLOWANCE_REQUEST"&&(!clean(payload.allowanceType)||!clean(payload.paymentCategory)))fail(422,"ALLOWANCE_FIELDS_REQUIRED","Allowance category and entitlement basis are required.");
    if(formType==="PER_DIEM_REQUEST"&&(!clean(payload.dutyStation)||!clean(payload.travelDates)))fail(422,"PER_DIEM_FIELDS_REQUIRED","Duty station and travel dates are required.");
    if(["REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM"].includes(formType)&&(!clean(payload.expenseCategory)||!clean(payload.expenseDate)||!clean(payload.receiptReference)))fail(422,"EXPENSE_EVIDENCE_REQUIRED","Expense category, date and receipt/evidence reference are required.");
    if(formType==="OTHER_EMPLOYEE_PAYMENT"&&(!clean(payload.paymentCategory)||!clean(payload.payee)))fail(422,"OTHER_PAYMENT_FIELDS_REQUIRED","Payment category and beneficiary are required.");
    const record={id,formType,requesterUid:who.uid,requesterName:String(who.profile.fullName||who.profile.name||who.uid),requesterAppointment:currentTitle(who.profile),payload,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:firstStageIndex+1,assignedUid:stage.assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},createdAt:now,updatedAt:now,audit:[{event:"SUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,at:now,stage:0}],financeStatus:"NOT_READY"};
 main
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
 release/staff-form-authorization-workflow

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
 main
   const resubmitMatch=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/resubmit$/);
   if(resubmitMatch&&request.method==="POST"){
    const id=resubmitMatch[1],record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(record.requesterUid!==who.uid||record.status!=="RETURNED_TO_REQUESTER")fail(403,"RESUBMISSION_FORBIDDEN","Only the original requester may resubmit a returned request.");
    const config=await get(env,who.token,"staffFormWorkflowConfigs",record.formType);
 release/staff-form-authorization-workflow
    if(!config?.stages?.length)fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route is required before resubmission.");

    if(!config?.stages?.length||(FINANCIAL_FORM_TYPES.has(record.formType)&&!config.financeAssigneeUid))fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route and required Finance handoff are required before resubmission.");
 main
    let routeStages=[...config.stages];
    if(norm(currentTitle(who.profile))==="executivedirector"){
     const independent=await mostSeniorDirector(env,who.token,who.uid);if(!independent)fail(409,"INDEPENDENT_ED_APPROVER_UNAVAILABLE","An ED-originated request requires an active independent director; no eligible director is available.");
     routeStages=[{sequence:1,stageName:"Independent authorisation for ED-originated request",assigneeUid:String(independent.uid),assigneeName:String(independent.fullName||independent.name||independent.uid),appointmentTitle:currentTitle(independent),decisionType:"AUTHORISE",mandatory:true,effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:null,formTypes:[record.formType]},...routeStages.filter(s=>String(s.assigneeUid)!==String(independent.uid))].map((s,i)=>({...s,sequence:i+1}));
    }
 release/staff-form-authorization-workflow
    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||String(config.financeAssigneeUid)===who.uid)fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route is required before resubmission.");
    const firstStageIndex=nextRequiredStage(routeStages);if(firstStageIndex<0)fail(409,"WORKFLOW_NOT_CONFIGURED","At least one mandatory approval stage is required.");
    const now=new Date().toISOString(),event={event:"RESUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,stage:1,at:now};
    const next={...record,status:"PENDING_APPROVAL",currentStage:firstStageIndex+1,assignedUid:routeStages[firstStageIndex].assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},updatedAt:now,audit:[...(record.audit||[]),event],returnReason:null,financeStatus:"NOT_READY"};

    if(routeStages.some(s=>String(s.assigneeUid)===who.uid)||(FINANCIAL_FORM_TYPES.has(record.formType)&&String(config.financeAssigneeUid)===who.uid))fail(409,"WORKFLOW_NOT_CONFIGURED","A valid independent approval route is required before resubmission.");
    const firstStageIndex=nextRequiredStage(routeStages);if(firstStageIndex<0)fail(409,"WORKFLOW_NOT_CONFIGURED","At least one mandatory approval stage is required.");
    const now=new Date().toISOString(),event={event:"RESUBMITTED",actorUid:who.uid,authorityRole:who.session.authorityRole,stage:1,at:now};
    const next={...record,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:firstStageIndex+1,assignedUid:routeStages[firstStageIndex].assigneeUid,routeSnapshot:{version:config.version,stages:routeStages,edOriginIndependentApproval:norm(currentTitle(who.profile))==="executivedirector",financeAssigneeUid:config.financeAssigneeUid,financeAssigneeName:config.financeAssigneeName},updatedAt:now,audit:[...(record.audit||[]),event],returnReason:null,financeStatus:"NOT_READY"};
 main
    await put(env,who.token,"staffFormWorkflowRequests",id,next);await auditEvent(env,who.token,id,event);return json({ok:true,request:next},200,headers);
   }
   const match=pathname.match(/^\/api\/staff-form-workflow\/requests\/([A-Za-z0-9_-]+)\/(decision|finance)$/);
   if(match&&request.method==="POST"){
    const [,id,action]=match,record=await get(env,who.token,"staffFormWorkflowRequests",id);
    if(!record)fail(404,"REQUEST_NOT_FOUND","Staff form request not found.");
    if(action==="decision"){
     if(record.status!=="PENDING_APPROVAL"||record.assignedUid!==who.uid)fail(403,"NOT_CURRENT_ASSIGNEE","Only the current assigned approver may decide this stage.");
 release/staff-form-authorization-workflow

     if(record.applicationStatus!=="UNDER_REVIEW")fail(409,"REVIEW_NOT_STARTED","The assigned approver must start review before recording a decision.");
 main
     if(record.requesterUid===who.uid)fail(403,"SELF_APPROVAL_FORBIDDEN","A requester cannot approve or review their own request.");
     const stage=record.routeSnapshot?.stages?.[Number(record.currentStage)-1];
     if(!stage||stage.assigneeUid!==who.uid)fail(409,"STAGE_MISMATCH","The request is not assigned to this approval stage.");
     if(norm(stage.appointmentTitle)!==norm(currentTitle(who.profile))||norm(currentTitle(who.profile))===BOARD)fail(403,"APPROVER_APPOINTMENT_CHANGED","The assigned approval appointment is no longer current; the route must be reassigned by an authorised administrator.");
     const from=date(stage.effectiveFrom),to=stage.effectiveTo?endDate(stage.effectiveTo):null,nowDate=new Date();if(!from||from>nowDate||(to&&to<nowDate))fail(403,"APPROVAL_STAGE_OUTSIDE_EFFECTIVE_DATES","This approval stage is outside its configured effective period.");
     const decision=clean(body.decision).toUpperCase(),reason=clean(body.reason);
     if(!["APPROVE","RETURN","REJECT"].includes(decision)||(["RETURN","REJECT"].includes(decision)&&!reason))fail(422,"INVALID_DECISION","Choose Approve, Return or Reject; a reason is required for Return and Reject.");
     const now=new Date().toISOString(),audit=[...(record.audit||[]),{event:decision,actorUid:who.uid,authorityRole:who.session.authorityRole,stage:record.currentStage,reason,at:now}];
     let next={...record,audit,updatedAt:now};
 release/staff-form-authorization-workflow
     if(decision==="REJECT")next={...next,status:"REJECTED",assignedUid:null,financeStatus:"NOT_READY"};
     else if(decision==="RETURN")next={...next,status:"RETURNED_TO_REQUESTER",assignedUid:record.requesterUid,returnReason:reason};
     else {const followingIndex=nextRequiredStage(record.routeSnapshot.stages,Number(record.currentStage));if(followingIndex>=0){const following=record.routeSnapshot.stages[followingIndex];next={...next,status:"PENDING_APPROVAL",currentStage:followingIndex+1,assignedUid:following.assigneeUid};}else next={...next,status:"FINANCE_PENDING",currentStage:record.routeSnapshot.stages.length+1,assignedUid:record.routeSnapshot.financeAssigneeUid,financeStatus:"PENDING",allAuthorisationsCompleteAt:now};}

     if(decision==="REJECT")next={...next,status:"REJECTED",applicationStatus:"REJECTED",assignedUid:null,financeStatus:"NOT_READY"};
     else if(decision==="RETURN")next={...next,status:"RETURNED_TO_REQUESTER",applicationStatus:"RETURNED",assignedUid:record.requesterUid,returnReason:reason};
     else {const followingIndex=nextRequiredStage(record.routeSnapshot.stages,Number(record.currentStage));if(followingIndex>=0){const following=record.routeSnapshot.stages[followingIndex];next={...next,status:"PENDING_APPROVAL",applicationStatus:"SUBMITTED",currentStage:followingIndex+1,assignedUid:following.assigneeUid};}else if(FINANCIAL_FORM_TYPES.has(record.formType))next={...next,status:"FINANCE_PENDING",applicationStatus:"APPROVED",currentStage:record.routeSnapshot.stages.length+1,assignedUid:record.routeSnapshot.financeAssigneeUid,financeStatus:"PENDING",allAuthorisationsCompleteAt:now};else next={...next,status:"APPROVED",applicationStatus:"APPROVED",assignedUid:null,financeStatus:"NOT_APPLICABLE",allAuthorisationsCompleteAt:now};}
 main
     await put(env,who.token,"staffFormWorkflowRequests",id,next);
     await auditEvent(env,who.token,id,audit[audit.length-1]);
     return json({ok:true,request:next},200,headers);
    }
    if(record.status!=="FINANCE_PENDING"||record.assignedUid!==who.uid||record.requesterUid===who.uid)fail(403,"FINANCE_HANDOFF_FORBIDDEN","Only the separately assigned Finance officer may process a fully authorised request.");
    if(who.uid===record.requesterUid||norm(currentTitle(who.profile))===BOARD||!/(finance|accountant)/i.test(currentTitle(who.profile)))fail(403,"FINANCE_PROFILE_REQUIRED","A current Finance/Accountancy appointment is required for payment processing.");
    const transactionReference=clean(body.transactionReference),decision=clean(body.decision).toUpperCase(),reason=clean(body.reason);
    if(decision==="COMPLETE"&&!transactionReference)fail(422,"PAYMENT_REFERENCE_REQUIRED","A bank/payment transaction reference is required to complete Finance processing.");
    if(!["COMPLETE","RETURN"].includes(decision)||decision==="RETURN"&&!reason)fail(422,"INVALID_FINANCE_DECISION","Finance must complete with a transaction reference or return with a reason.");
 release/staff-form-authorization-workflow
    const now=new Date().toISOString(),next={...record,status:decision==="COMPLETE"?"COMPLETED":"RETURNED_TO_REQUESTER",financeStatus:decision==="COMPLETE"?"COMPLETED":"RETURNED",paymentTransactionReference:decision==="COMPLETE"?transactionReference:null,financeReason:reason,updatedAt:now,assignedUid:null,audit:[...(record.audit||[]),{event:"FINANCE_"+decision,actorUid:who.uid,authorityRole:who.session.authorityRole,reason,transactionReference:decision==="COMPLETE"?transactionReference:null,at:now}]};

    const now=new Date().toISOString(),next={...record,status:decision==="COMPLETE"?"COMPLETED":"RETURNED_TO_REQUESTER",applicationStatus:decision==="COMPLETE"?"COMPLETED":"RETURNED",financeStatus:decision==="COMPLETE"?"COMPLETED":"RETURNED",paymentTransactionReference:decision==="COMPLETE"?transactionReference:null,financeReason:reason,updatedAt:now,assignedUid:null,audit:[...(record.audit||[]),{event:"FINANCE_"+decision,actorUid:who.uid,authorityRole:who.session.authorityRole,reason,transactionReference:decision==="COMPLETE"?transactionReference:null,at:now}]};
 main
    await put(env,who.token,"staffFormWorkflowRequests",id,next);
    await auditEvent(env,who.token,id,next.audit[next.audit.length-1]);
    return json({ok:true,request:next},200,headers);
   }
   fail(404,"NOT_FOUND","Staff-form workflow endpoint not found.");
  }catch(error){return json({ok:false,error:String(error?.message||"Staff form workflow failed."),code:String(error?.code||"STAFF_FORM_WORKFLOW_FAILED")},Number(error?.status)||500,headers);}
 };
 return route;
}
