import { resolveApprovers } from "./employeeRegisterApproverResolver.mjs";
import { validateSignaturePrerequisiteDeclaration } from "../../src/authorization/signaturePrerequisiteDeclaration.mjs";
import { ORGANIZATIONAL_REQUEST_CATEGORIES, getOrganizationalRequestFormFields } from "../../src/authorization/organizationalApplicationRegistry.mjs";

const MODULE="Authorization & Approvals",WORKFLOW="Authorization";
const IMPLEMENTERS=["Executive Director","Director Finance & Administration","Finance Manager","Operations Manager","Programme/Technical Officer","Director Human Resources","HR Manager"];
const TRANSITIONS={Draft:{Submitted:"requester"},Submitted:{"Under Review":"checker",Returned:"checker"},"Under Review":{Approved:"approver",Rejected:"approver",Returned:"checker"},Returned:{Submitted:"requester"},Approved:{Completed:"implementer"}};
const STAGES=["Draft","Submitted","Under Review","Approved","Rejected","Returned","Completed"];
const clean=v=>String(v??"").trim(),norm=v=>clean(v).toLowerCase().replace(/[^a-z0-9]/g,"");
const LINK_DEFINITIONS=[["meetingId","meetingReference","Meetings"],["participantId","participantReference","Participants"],["resolutionId","resolutionReference","Resolutions"],["votingIssueId","votingReference","Voting"],["decisionId","decisionReference","Decisions"],["actionId","actionReference","Actions"],["documentId","documentReference","Documents"],["signatureEnvelopeId","signatureReference","Signature Platform"],["authorizationRequestId","authorizationReference","Authorization & Approvals"],["employeeUid","employeeNumber","Employee Payments"],["procurementId","procurementReference","Procurement"],["reportId","reportReference","Reports"],["researchStudyId","researchReference","Research, Statistics and Knowledge"],["researchDatasetId","datasetReference","Research, Statistics and Knowledge"],["workingRelationshipId","workingRelationshipReference","Authorization & Approvals"]];
const workflowLinks=input=>Object.fromEntries(LINK_DEFINITIONS.flatMap(([a,b])=>[[a,input?.[a]],[b,input?.[b]]]).filter(([,v])=>v!==undefined&&v!==null&&String(v).trim()!==""));
const workflowLinkEntries=input=>LINK_DEFINITIONS.filter(([a,b])=>input?.[a]||input?.[b]).map(([a,b,module])=>({module,id:input[a]||null,reference:input[b]||input[a]||""}));
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const active=p=>[p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>["active","activated","registered"].includes(norm(v)))&&! [p?.status,p?.employmentStatus,p?.registrationStatus].some(v=>["inactive","suspended","terminated","former","archived"].includes(norm(v)));
const appointment=p=>p?.currentAppointment&&typeof p.currentAppointment==="object"?p.currentAppointment:p||{};
const title=p=>clean(appointment(p).title||appointment(p).position||appointment(p).designation||p?.institutionalDesignation||p?.role);
const current=p=>{const a=appointment(p),from=new Date(a.effectiveFrom||a.startDate||p?.appointmentStartDate||p?.startDate||0),toRaw=a.effectiveTo||a.endDate||p?.appointmentEndDate||p?.endDate,to=toRaw?new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(toRaw))?String(toRaw)+"T23:59:59.999Z":toRaw):null;return a.current!==false&&p?.appointmentCurrent!==false&&Number.isFinite(from.getTime())&&from<=new Date()&&(!to||Number.isFinite(to.getTime())&&to>=new Date());};
const fs=v=>v===null||v===undefined?{nullValue:null}:v instanceof Date?{timestampValue:v.toISOString()}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?(Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v}):Array.isArray(v)?{arrayValue:{values:v.map(fs)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fs(x)]))}}:{stringValue:String(v)};
const decodeValue=v=>{if(!v)return undefined;if(Object.prototype.hasOwnProperty.call(v,"nullValue"))return null;if(v.stringValue!==undefined)return v.stringValue;if(v.booleanValue!==undefined)return v.booleanValue;if(v.integerValue!==undefined)return Number(v.integerValue);if(v.doubleValue!==undefined)return v.doubleValue;if(v.timestampValue!==undefined)return v.timestampValue;if(v.arrayValue)return(v.arrayValue.values||[]).map(decodeValue);if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decodeValue(x)]));return undefined;};
const decode=doc=>Object.fromEntries(Object.entries(doc?.fields||{}).map(([k,v])=>[k,decodeValue(v)]));
const encodeFields=data=>Object.fromEntries(Object.entries(data).map(([k,v])=>[k,fs(v)]));
const firestoreName=(env,collection,id)=>"projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/"+collection+"/"+id;
const roleIn=(p,roles)=>roles.some(r=>norm(r)===norm(title(p))|| (Array.isArray(p?.roles)&&p.roles.some(x=>norm(x)===norm(r))));
const canonicalize=value=>Array.isArray(value)?value.map(canonicalize):value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalize(value[key])])):value;
async function sha256(value){const bytes=new TextEncoder().encode(JSON.stringify(canonicalize(value)));const digest=await crypto.subtle.digest("SHA-256",bytes);return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");}
const stamp=()=>new Date().toISOString();
function event(status,from,action,reason,uid,email){return{status,from:from||null,action,reason:reason||null,actorUid:uid,actorEmail:email||null,at:stamp()};}
function audit(action,id,details,uid,email){return{action,collection:"workflowActions",recordId:id,details,actorUid:uid,actorEmail:email||null,createdAt:new Date()};}

export function createAuthorizationWorkflowRouter(deps){
 const {authenticateFirebaseRequest,readAccessAuthoritySession,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,json,corsHeaders,fetchFn=fetch}=deps;
 async function actor(request,env){
  let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{fail(401,"AUTH_REQUIRED","Authentication is required.");}
  const uid=clean(claims?.user_id);if(!uid)fail(401,"AUTH_REQUIRED","Authentication is required.");
  const sessionId=clean(request.headers.get("x-irpa-access-session")),session=await readAccessAuthoritySession(env,uid,sessionId);
  if(!session?.authorityRole)fail(403,"ACCESS_AUTHORITY_REQUIRED","Select a verified access authority.");
  const token=await getFirestoreAdminAccessToken(env);
  const employeeRows=await getFirestoreDocumentsByField(env,"employees","uid",uid,token,10);
  let profile=(employeeRows||[]).map(firestoreDocumentToPlain).find(p=>String(p?.uid||"")===uid),identitySource="employees";
  if(!profile||!active(profile)||!current(profile)){const memberRows=await getFirestoreDocumentsByField(env,"members","uid",uid,token,10);profile=(memberRows||[]).map(firestoreDocumentToPlain).find(p=>String(p?.uid||"")===uid);identitySource="members";}
  if(!profile||!active(profile)||!current(profile))fail(403,"ACTIVE_MEMBER_OR_EMPLOYEE_PROFILE_REQUIRED","A current active Member or Employee Register identity is required.");
  const held=[title(profile),...(Array.isArray(profile.roles)?profile.roles:[])].map(norm);
  if(!held.includes(norm(session.authorityRole)))fail(403,"SELECTED_AUTHORITY_MISMATCH","The selected access authority does not match the current Member or Employee Register appointment.");
  return{uid,claims,session,token,profile,identitySource,email:clean(claims.email||profile.email||profile.emailAddress)};
 }
 async function listArchives(env,token){
  const all=[];let pageToken="";
  for(let page=0;page<20;page++){
   const url=new URL("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/departmentArchives");
   url.searchParams.set("pageSize","1000");if(pageToken)url.searchParams.set("pageToken",pageToken);
   const response=await fetchFn(url.toString(),{headers:{Authorization:"Bearer "+token}});
   if(!response.ok)fail(503,"ARCHIVE_REGISTER_UNAVAILABLE","The registered archive list could not be verified.");
   const result=await response.json();for(const raw of result.documents||[]){const data=decode(raw),id=String(raw.name||"").split("/").pop();all.push({id,...data});}
   pageToken=result.nextPageToken||"";if(!pageToken)return all;
  }
  fail(503,"ARCHIVE_REGISTER_INCOMPLETE","The archive register exceeded the safe page limit; archive choices are unavailable until a complete list can be verified.");
 }
 async function archiveReference(env,token,id){
  if(!/^[A-Za-z0-9_-]{1,150}$/.test(clean(id)))fail(422,"ARCHIVE_REQUIRED","Select an active registered archive before submitting.");
  const rows=await listArchives(env,token),row=rows.find(x=>x.id===id);
  if(!row||norm(row.status)!=="active"||String(row.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL"||row.trialData===true||row.isTrial===true||!clean(row.departmentId)||!clean(row.name))fail(422,"ARCHIVE_NOT_ACTIVE","The selected archive is missing, unregistered or inactive. Select an active registered archive.");
  return Object.freeze({archiveId:row.id,name:clean(row.name),departmentId:clean(row.departmentId),departmentName:clean(row.departmentName),classification:clean(row.classification)||"Internal",archiveType:clean(row.archiveType)||"Departmental Records"});
 }
 async function getDoc(env,token,collection,id){
  const response=await fetchFn("https://firestore.googleapis.com/v1/"+firestoreName(env,collection,encodeURIComponent(id)),{headers:{Authorization:"Bearer "+token}});
  if(response.status===404)return null;if(!response.ok)fail(503,"AUTHORIZATION_STORE_UNAVAILABLE","The authorisation record could not be read.");
  return response.json();
 }
 async function commit(env,token,writes){
  const response=await fetchFn("https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents:commit",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({writes})});
  if(!response.ok){const detail=await response.text().catch(()=> "");fail(response.status===409||response.status===400?409:503,"AUTHORIZATION_COMMIT_FAILED","The authorisation and audit transaction was not committed. "+detail.slice(0,300));}
 }
 async function profile(env,token,uid){
  const rows=await getFirestoreDocumentsByField(env,"employees","uid",uid,token,10);
  return(rows||[]).map(firestoreDocumentToPlain).find(p=>String(p?.uid||"")===String(uid))||null;
 }
 const route=async(request,env,pathname=new URL(request.url).pathname)=>{
  if(!pathname.startsWith("/api/authorization-workflow"))return null;
  const headers=corsHeaders(request);
  try{
   if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
   const who=await actor(request,env),url=new URL(request.url),body=request.method==="GET"?{}:await request.json().catch(()=>({}));
   if(pathname==="/api/authorization-workflow/archives"&&request.method==="GET"){
    const rows=await listArchives(env,who.token);
    const archives=rows.filter(x=>norm(x.status)==="active"&&String(x.recordOrigin||"PRODUCTION").toUpperCase()!=="TRIAL"&&x.trialData!==true&&x.isTrial!==true&&clean(x.departmentId)&&clean(x.name)).map(x=>({id:x.id,name:clean(x.name),departmentId:clean(x.departmentId),departmentName:clean(x.departmentName),classification:clean(x.classification)||"Internal",archiveType:clean(x.archiveType)||"Departmental Records"})).sort((a,b)=>a.departmentName.localeCompare(b.departmentName)||a.name.localeCompare(b.name));
    return json({ok:true,archives},200,headers);
   }
   if(pathname==="/api/authorization-workflow/checker-assignments"&&request.method==="GET"){
    if(who.identitySource!=="employees"||!active(who.profile)||!current(who.profile)||norm(title(who.profile))!==norm("Executive Director"))fail(403,"ED_CHECKER_ASSIGNMENT_REQUIRED","Only the current Executive Director office-holder in the Employee Register may assign document checkers.");
    const rows=await getFirestoreDocumentsByField(env,"workflowActions","module",MODULE,who.token,1000);
    const assignments=(rows||[]).map(raw=>{const row=firestoreDocumentToPlain(raw)||{};return{...row,id:clean(String(raw?.name||"").split("/").pop()||row.id||row.documentId)}}).filter(row=>row.workflowType===WORKFLOW&&row.module===MODULE&&row.organizationalRequest===true&&row.status==="Submitted").map(row=>({id:row.id,reference:clean(row.reference),title:clean(row.title),requesterName:clean(row.requestedByName||row.requestedByEmail),requestCategory:clean(row.requestCategory),checkerUid:clean(row.checkerUid||row.reviewerUid),checkerName:clean(row.checkerName||row.reviewerName),status:clean(row.status)})).filter(row=>row.id);
    return json({ok:true,assignments},200,headers);
   }
   if(pathname==="/api/authorization-workflow/create"&&request.method==="POST"){
    const input=body.input&&typeof body.input==="object"?body.input:body;
    const idempotencyKey=clean(request.headers.get("Idempotency-Key"));if(!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey))fail(400,"IDEMPOTENCY_KEY_REQUIRED","A valid Idempotency-Key header is required.");
    if(!clean(input.title)||!clean(input.justification))fail(422,"REQUIRED_FIELDS","Title and justification are required.");
    for(const key of ["requestedAction","authorityBasis","requestCategory","decisionAuthority"])if(!clean(input[key]))fail(422,"REQUIRED_FIELDS",key+" is required.");
    const approverUid=clean(input.approverUid),implementerUid=clean(input.implementerUid||approverUid);
    if(!approverUid)fail(422,"ASSIGNED_OFFICERS_REQUIRED","A named authoriser is required.");
    if(clean(input.checkerUid)||clean(input.reviewerUid))fail(403,"CHECKER_ASSIGNMENT_ED_REQUIRED","The document checker is assigned by the Executive Director after submission.");
    if(approverUid===who.uid)fail(403,"SELF_APPROVAL_FORBIDDEN","The requester cannot approve their own request.");
    const category=clean(input.requestCategory);
    if(!ORGANIZATIONAL_REQUEST_CATEGORIES.includes(category))fail(422,"INVALID_REQUEST_CATEGORY","Select one of the registered organisational authorisation form categories.");
    const applicationDetails=input.applicationDetails&&typeof input.applicationDetails==="object"&&!Array.isArray(input.applicationDetails)?input.applicationDetails:{};
    const missingApplicationFields=getOrganizationalRequestFormFields(category).filter(field=>field.required&&!clean(applicationDetails[field.name]??input[field.name]));
    if(missingApplicationFields.length)fail(422,"CATEGORY_FIELDS_REQUIRED","Complete the required "+missingApplicationFields.map(field=>field.label).join(", ")+" fields for this form.");
    const procurement=category.toLowerCase().includes("procurement")||category==="RFQ / Supplier Sourcing"||category==="Purchase Order Authorization"||category==="Contract / Agreement";
    const finance=["Financial Authorization","Funds Availability Confirmation","Budget / Reallocation","Funding / Grant Commitment","Payment / Expense Authorization","Travel / Representation","Asset / Property"].includes(category);
    const portal=procurement?"PROCUREMENT":finance?"FINANCE":"DOCUMENTS";
    const docType=category==="RFQ / Supplier Sourcing"?"REQUEST_FOR_QUOTATION":category==="Purchase Order Authorization"?"PURCHASE_ORDER":category==="Funds Availability Confirmation"||category==="Budget / Reallocation"?"FINANCE_BUDGET":category==="Funding / Grant Commitment"?"FUND_RELEASE":category==="Payment / Expense Authorization"?"PAYMENT_VOUCHER":category==="Travel / Representation"?"EXPENSE_CLAIM":category==="Asset / Property"?"ACCOUNTING_CONTROL_CHANGE":category==="Financial Authorization"?"PAYMENT_VOUCHER":"PROCUREMENT_REQUEST";
    const archive=await archiveReference(env,who.token,input.archiveId);
    const implementer=await profile(env,who.token,implementerUid);
    if(!implementer||!active(implementer)||!current(implementer)||!roleIn(implementer,IMPLEMENTERS))fail(422,"IMPLEMENTER_NOT_ELIGIBLE","The selected implementer must hold a current eligible Employee Register appointment.");
    const resolved=await resolveApprovers({portal,docType,requesterId:who.uid,deps:{getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain},env});
    const eligible=resolved.filter(x=>x.delegated||x.authorityRole==="Executive Director"||(portal==="FINANCE"&&x.authorityRole==="Director Internal Oversight"));
    const selected=eligible.find(x=>String(x.uid)===approverUid);
    if(!selected)fail(403,"APPROVER_NOT_ELIGIBLE","The selected authoriser is not currently eligible under the ED delegation register.");
    const signatureDeclaration=validateSignaturePrerequisiteDeclaration(input.signatureDeclaration);
    const requiredText=["requestedAction","authorityBasis","requestCategory","decisionAuthority"].filter(k=>!clean(input[k]));
    if(requiredText.length)fail(422,"REQUIRED_FIELDS","Missing required governance fields: "+requiredText.join(", "));
    const involved=[...new Set([who.uid,approverUid,implementerUid,...String(input.involvedUids||"").split(",").map(clean).filter(Boolean)])];
    const requestFingerprint=await sha256({requesterUid:who.uid,input});const idempotencyFingerprint=await sha256({requesterUid:who.uid,idempotencyKey});const ref="auth_"+idempotencyFingerprint.slice(0,48),auditId="auth_create_"+idempotencyFingerprint.slice(0,48);const existing=await getDoc(env,who.token,"workflowActions",ref);if(existing){const saved=decode(existing);if(saved.requestedByUid===who.uid&&saved.idempotencyFingerprint===idempotencyFingerprint&&saved.requestFingerprint===requestFingerprint)return json({ok:true,id:ref,record:saved,replayed:true},200,headers);fail(409,"IDEMPOTENCY_KEY_CONFLICT","This authorisation request identifier is already bound to different content.");}const reference=clean(input.reference)||("IRPA-AUTH-"+new Date().getFullYear()+"-"+Date.now().toString().slice(-8)),now=stamp();
    const links=workflowLinks(input),linkEntries=workflowLinkEntries(input);
    const payload={workflowType:WORKFLOW,module:MODULE,status:"Draft",stageIndex:0,workflowVersion:1,requestFingerprint,idempotencyFingerprint,idempotencyVersion:1,reference,title:clean(input.title),requestedByUid:who.uid,requestedByEmail:who.email,requestedByName:clean(input.requestedByName),checkerUid:null,checkerName:null,checkerAssignedByUid:null,checkerAssignedAt:null,checkerAssignmentVersion:0,approverUid,approverName:clean(selected.displayName||input.approverName),approverAuthorityRole:clean(selected.authorityRole),approverDelegationId:selected.delegationId||null,approverEdUid:selected.edUid||(selected.authorityRole==="Executive Director"?selected.uid:null),approverRuleVersion:selected.ruleVersion||null,approverPortal:portal,approverDocType:docType,approverDelegated:Boolean(selected.delegated),destinationPortal:"Authorization & Approvals",implementerUid,implementerName:clean(input.implementerName||input.approverName),amount:input.amount||input.estimatedAmount||"",currency:clean(input.currency||"TZS"),budgetLine:input.budgetLine||"",fundingSource:input.fundingSource||"",justification:clean(input.justification),applicationDetails,requestedAction:clean(input.requestedAction),requestCategory:clean(input.requestCategory),originPortal:clean(input.originPortal||"Organizational Operations"),sourceApplication:clean(input.sourceApplication||input.originPortal||"Organizational Operations"),sourceRecordType:clean(input.relatedType)||null,sourceRecordId:clean(input.relatedId)||null,sourceRecordReference:clean(input.relatedReference)||null,organizationalRequest:true,urgency:clean(input.urgency||"Normal"),authorityBasis:clean(input.authorityBasis),decisionAuthority:clean(input.decisionAuthority),decisionRequiredBy:input.decisionRequiredBy||"",riskLevel:clean(input.riskLevel||"Medium"),riskSummary:clean(input.riskSummary),complianceConfirmation:Boolean(input.complianceConfirmation),conflictDisclosure:clean(input.conflictDisclosure),requestedEffectiveDate:input.requestedEffectiveDate||"",signatureDeclaration,supportingDocumentId:input.documentId||(input.relatedType==="Document"?input.relatedId:null),supportingDocumentReference:input.documentReference||(input.relatedType==="Document"?input.relatedReference:null),signatureFields:Array.isArray(input.signatureFields)?input.signatureFields:[],signatureFieldSetVersion:input.signatureFieldSetVersion||"IRPA-UNIFIED-FIELD-PALETTE-V1",archiveId:archive.archiveId,archiveReference:archive,archiveSnapshot:archive,involvedUids:involved,workflowLinks:links,linkedWorkflowModules:linkEntries.map(x=>x.module),history:[event("Draft",null,"Created","",who.uid,who.email)],createdAt:new Date(now),updatedAt:new Date(now)};
    const auditRecord=audit("AUTHORIZATION_CREATED",ref,{reference,status:"Draft",initiatorUid:who.uid,requestedByUid:who.uid,checkerUid:null,approverUid,approverAuthorityRole:payload.approverAuthorityRole,approverEdUid:payload.approverEdUid,approverDelegationId:payload.approverDelegationId,approverRuleVersion:payload.approverRuleVersion,approverPortal:portal,approverDocType:docType,implementerUid,archiveReference:archive,links},who.uid,who.email);
    try{await commit(env,who.token,[{update:{name:firestoreName(env,"workflowActions",ref),fields:encodeFields(payload)},currentDocument:{exists:false}},{update:{name:firestoreName(env,"audit",auditId),fields:encodeFields(auditRecord)},currentDocument:{exists:false}}]);}catch(error){const replay=await getDoc(env,who.token,"workflowActions",ref);if(replay){const saved=decode(replay);if(saved.requestedByUid===who.uid&&saved.idempotencyFingerprint===idempotencyFingerprint&&saved.requestFingerprint===requestFingerprint)return json({ok:true,id:ref,record:saved,replayed:true},200,headers);}throw error;}
    return json({ok:true,id:ref,record:payload,replayed:false},201,headers);
   }
   const match=pathname.match(/^\/api\/authorization-workflow\/([A-Za-z0-9_-]{1,128})\/transition$/);
   const checkerAssignmentMatch=pathname.match(/^\/api\/authorization-workflow\/([A-Za-z0-9_-]{1,128})\/assign-checker$/);
   if(checkerAssignmentMatch&&request.method==="POST"){
    if(who.identitySource!=="employees"||!active(who.profile)||!current(who.profile)||norm(title(who.profile))!==norm("Executive Director"))fail(403,"ED_CHECKER_ASSIGNMENT_REQUIRED","Only the current Executive Director office-holder in the Employee Register may assign document checkers.");
    const id=checkerAssignmentMatch[1],raw=await getDoc(env,who.token,"workflowActions",id);
    if(!raw)fail(404,"AUTHORIZATION_NOT_FOUND","Authorization request not found.");
    const record=decode(raw);
    if(record.workflowType!==WORKFLOW||record.module!==MODULE||record.organizationalRequest!==true)fail(400,"WRONG_WORKFLOW","This is not an organisational Authorization & Approvals request.");
    if(record.status!=="Submitted")fail(409,"CHECKER_ASSIGNMENT_STAGE_INVALID","A checker may be assigned or reassigned only while the request is Submitted.");
    const checkerUid=clean(body.checkerUid);
    if(!/^[A-Za-z0-9_-]{1,150}$/.test(checkerUid))fail(422,"CHECKER_REQUIRED","Select an active Employee Register officer to check this request.");
    if(checkerUid===String(record.requestedByUid||""))fail(422,"CHECKER_REQUESTER_SEPARATION_REQUIRED","The requester cannot be assigned as the document checker.");
    if(checkerUid===String(record.approverUid||""))fail(422,"CHECKER_APPROVER_SEPARATION_REQUIRED","The checker and authoriser must be different officers.");
    const checker=await profile(env,who.token,checkerUid);
    if(!checker||!active(checker)||!current(checker)||String(checker.recordOrigin||"PRODUCTION").toUpperCase()==="TRIAL"||checker.trialData===true||checker.isTrial===true)fail(422,"CHECKER_NOT_ELIGIBLE","The selected checker must be a current active Employee Register officer.");
    const previousCheckerUid=clean(record.checkerUid||record.reviewerUid),checkerName=clean(checker.name||checker.fullName||checker.displayName||checker.email||checkerUid),checkerAssignmentAt=stamp();
    const involvedUids=[...new Set([...(Array.isArray(record.involvedUids)?record.involvedUids:[]).filter(value=>clean(value)!==previousCheckerUid),record.requestedByUid,record.approverUid,record.implementerUid,checkerUid].map(clean).filter(Boolean))];
    const checkerAssignmentHistory=[...(Array.isArray(record.checkerAssignmentHistory)?record.checkerAssignmentHistory:[]),{checkerUid,checkerName,assignedByUid:who.uid,assignedByEmail:who.email,assignedAt:checkerAssignmentAt,previousCheckerUid:previousCheckerUid||null}];
    const history=[...(Array.isArray(record.history)?record.history:[]),event(record.status,record.status,previousCheckerUid?"Checker Reassigned":"Checker Assigned","The Executive Director assigned the document checker.",who.uid,who.email)];
    const changes={checkerUid,checkerName,checkerAssignedByUid:who.uid,checkerAssignedByEmail:who.email,checkerAssignedAt:new Date(checkerAssignmentAt),checkerAssignmentVersion:Number(record.checkerAssignmentVersion||0)+1,checkerAssignmentHistory,involvedUids,history,workflowVersion:Number(record.workflowVersion||1)+1,lastWorkflowActionAt:new Date(),updatedAt:new Date()};
    const auditId=crypto.randomUUID(),auditRecord=audit("AUTHORIZATION_CHECKER_"+(previousCheckerUid?"REASSIGNED":"ASSIGNED"),id,{reference:record.reference,checkerUid,checkerName,previousCheckerUid:previousCheckerUid||null,checkerAssignmentVersion:changes.checkerAssignmentVersion,requesterUid:record.requestedByUid},who.uid,who.email);
    await commit(env,who.token,[{update:{name:raw.name,fields:encodeFields(changes)},updateMask:{fieldPaths:Object.keys(changes)},currentDocument:{updateTime:raw.updateTime}},{update:{name:firestoreName(env,"audit",auditId),fields:encodeFields(auditRecord)},currentDocument:{exists:false}}]);
    return json({ok:true,record:{...record,...changes}},200,headers);
   }
   const transitionMatch=pathname.match(/^\/api\/authorization-workflow\/([A-Za-z0-9_-]{1,128})\/transition$/);
   if(transitionMatch&&request.method==="POST"){
    const id=transitionMatch[1],next=clean(body.next),decision=body.decision&&typeof body.decision==="object"?body.decision:{reason:body.reason},reason=clean(decision.reason);
    if(!next)fail(422,"TARGET_STAGE_REQUIRED","A target workflow stage is required.");
    if(["Returned","Rejected"].includes(next)&&!reason)fail(422,"DECISION_REASON_REQUIRED","A reason is required when returning or rejecting a request.");
    if(next==="Approved"&&!reason)fail(422,"APPROVAL_STATEMENT_REQUIRED","An approval decision statement is required.");
    if(next==="Approved"&&decision.conditionsRequired&&!clean(decision.conditions))fail(422,"APPROVAL_CONDITIONS_REQUIRED","Approval conditions are required when conditions are marked as required.");
    const raw=await getDoc(env,who.token,"workflowActions",id);if(!raw)fail(404,"AUTHORIZATION_NOT_FOUND","Authorization request not found.");
    const record=decode(raw);
    if(record.workflowType!==WORKFLOW||record.module!==MODULE)fail(400,"WRONG_WORKFLOW","This is not an Authorization & Approvals workflow record.");
    if(record.archiveId&&record.archiveReference?.archiveId!==record.archiveId)fail(409,"ARCHIVE_REFERENCE_MISMATCH","The stored archive reference is inconsistent; transition blocked.");
    if((record.status==="Draft"&&next==="Submitted")&&(!record.archiveId||!record.archiveReference))fail(409,"ARCHIVE_REFERENCE_MISSING","Select an active registered archive before submitting this draft.");
    if(["Completed","Rejected"].includes(record.status))fail(409,"WORKFLOW_CLOSED","This authorisation workflow is closed and cannot be changed.");
    const required=TRANSITIONS[record.status]?.[next];if(!required)fail(409,"TRANSITION_NOT_PERMITTED","The requested workflow transition is not permitted.");
    const assignedCheckerUid=clean(record.checkerUid||record.reviewerUid);
    const allowed=required==="requester"?record.requestedByUid===who.uid:required==="checker"?assignedCheckerUid===who.uid&&who.identitySource==="employees":required==="approver"?record.approverUid===who.uid&&(roleIn(who.profile,["Executive Director"])||Boolean(record.approverDelegationId)):record.implementerUid===who.uid&&roleIn(who.profile,IMPLEMENTERS);
    if(!allowed)fail(403,"TRANSITION_FORBIDDEN","The current authenticated officer is not authorised for this workflow stage.");
    if(required==="approver"&&record.requestedByUid===who.uid)fail(403,"SELF_APPROVAL_FORBIDDEN","Self-approval is prohibited.");
    if(required==="approver"&&record.approverDelegationId){
     const resolved=await resolveApprovers({portal:record.approverPortal||"DOCUMENTS",docType:record.approverDocType||"PROCUREMENT_REQUEST",requesterId:record.requestedByUid,deps:{getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain},env});
     const live=resolved.some(x=>String(x.uid)===who.uid&&String(x.delegationId||"")===String(record.approverDelegationId));
     if(!live&&!roleIn(who.profile,["Executive Director"]))fail(403,"DELEGATION_NO_LONGER_ACTIVE","The assigned ED delegation is no longer active.");
    }
    const history=Array.isArray(record.history)?[...record.history]:[];history.push(event(next,record.status,next,reason,who.uid,who.email));
    const decisionRecord=["Approved","Rejected","Returned"].includes(next)?{decision:next,decisionReason:reason||null,decisionBasis:clean(decision.basis)||null,conditions:clean(decision.conditions)||null,conditionsRequired:Boolean(decision.conditionsRequired),authorityConfirmation:Boolean(decision.authorityConfirmation),initiatorUid:record.requestedByUid,approverUid:record.approverUid,authorityRole:record.approverAuthorityRole||null,edUid:record.approverEdUid||(record.approverAuthorityRole==="Executive Director"?record.approverUid:null),delegationId:record.approverDelegationId||null,ruleVersion:record.approverRuleVersion||null,recordedByUid:who.uid,recordedByEmail:who.email,recordedAt:stamp()}:null;
    const changes={status:next,stageIndex:STAGES.indexOf(next),history,workflowVersion:Number(record.workflowVersion||1)+1,lastWorkflowActionAt:new Date(),updatedAt:new Date()};
    if(next==="Under Review")changes.reviewStartedAt=new Date();if(next==="Approved")changes.approvedAt=new Date();if(next==="Rejected")changes.rejectedAt=new Date();if(next==="Returned")changes.returnedAt=new Date();if(next==="Completed")changes.completedAt=new Date();
    if(reason)changes.decisionReason=reason;if(decisionRecord)changes.decisionRecord=decisionRecord;if(decision.basis)changes.decisionBasis=clean(decision.basis);if(decision.conditions)changes.decisionConditions=clean(decision.conditions);if(decision.conditionsRequired!==undefined)changes.conditionsRequired=Boolean(decision.conditionsRequired);if(decision.authorityConfirmation!==undefined)changes.decisionAuthorityConfirmed=Boolean(decision.authorityConfirmation);
    const auditId=crypto.randomUUID(),auditRecord=audit("AUTHORIZATION_"+next.replace(/\s+/g,"_").toUpperCase(),id,{reference:record.reference,from:record.status,to:next,reason:reason||null,initiatorUid:record.requestedByUid,approverUid:record.approverUid,authorityRole:record.approverAuthorityRole||null,edUid:record.approverEdUid||(record.approverAuthorityRole==="Executive Director"?record.approverUid:null),delegationId:record.approverDelegationId||null,ruleVersion:record.approverRuleVersion||null,decision:decisionRecord,archiveReference:record.archiveReference,links:record.workflowLinks||{}},who.uid,who.email);
    await commit(env,who.token,[{update:{name:raw.name,fields:encodeFields(changes)},updateMask:{fieldPaths:Object.keys(changes)},currentDocument:{updateTime:raw.updateTime}},{update:{name:firestoreName(env,"audit",auditId),fields:encodeFields(auditRecord)},currentDocument:{exists:false}}]);
    return json({ok:true,record:{...record,...changes}},200,headers);
   }
   return json({ok:false,error:"Not found."},404,headers);
  }catch(error){return json({ok:false,error:String(error?.message||"Authorization workflow request failed."),code:error?.code||"AUTHORIZATION_WORKFLOW_ERROR"},Number(error?.status)||500,headers);}
 };
 return route;
}
