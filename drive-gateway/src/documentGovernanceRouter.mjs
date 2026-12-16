import {createCloudflareGovernanceStore} from "./cloudflareGovernanceStore.mjs";
import {createDocumentRequest,assignDocumentRequest,decideDocumentRequest,recordDocumentReminder,recordDocumentEmergencyAppeal,withdrawAndReassignDocumentRequest,assertDocumentIssueAllowed,markDocumentRequestIssued,selectDocumentAuthoriser} from "./documentGovernance.mjs";
import {IRPA_DOCUMENT_GOVERNANCE_TIERS,IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,documentGovernanceTier} from "../../src/documents/irpaDocumentTypes.mjs";

const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const clean=v=>String(v??"").trim();
const idOk=v=>/^[A-Za-z0-9_-]{3,128}$/.test(clean(v));
const boardSecretary=role=>String(role||"").toLowerCase().replace(/[^a-z]/g,"")==="boardsecretary";
const edRole=role=>String(role||"").toLowerCase().replace(/[^a-z]/g,"")==="executivedirector";
function fail(status,message,code){const e=new Error(message);e.status=status;e.code=code;throw e;}
const routeClock=deps=>deps.clock||Date.now;
async function actorFor(request,env,deps){
 const claims=await deps.authenticateFirebaseRequest(request,env);
 const uid=clean(claims?.user_id);if(!uid)fail(401,"Authentication required.","AUTH_REQUIRED");
 const sessionId=clean(request.headers.get("x-irpa-access-session"));
 const session=await deps.readAccessAuthoritySession(env,uid,sessionId);
 const authorityRole=clean(session?.authorityRole);
 if(!authorityRole)fail(403,"Select a verified access authority first.","ACCESS_AUTHORITY_REQUIRED");
 if(boardSecretary(authorityRole))return {claims,uid,authorityRole,boardReadOnly:true};
 const verified=await deps.verifyAuthority(env,{...claims,uid},authorityRole);
 if(verified?.verified!==true)fail(403,"The selected authority could not be verified.","AUTHORITY_NOT_VERIFIED");
 return {claims,uid,authorityRole,boardReadOnly:false};
}
async function requireActor(request,env,deps,{boardRead=false}={}){
 const actor=await actorFor(request,env,deps);
 if(actor.boardReadOnly&&!boardRead)fail(403,"Board Secretary has read-only board-report access.","BOARD_SECRETARY_READ_ONLY");
 return actor;
}
async function profileForUid(uid,env,deps){
 const token=await deps.getFirestoreAdminAccessToken(env);
 const [employee,member,administrative]=await Promise.all([
  deps.getFirestoreDocument(env,"employees/"+uid,token),
  deps.getFirestoreDocument(env,"members/"+uid,token),
  deps.getFirestoreDocument(env,"administrativeProfiles/"+uid,token)
 ]);
 const e=deps.firestoreDocumentToPlain(employee)||null,m=deps.firestoreDocumentToPlain(member)||null;
 let adminProfile=deps.firestoreDocumentToPlain(administrative)||null;
 if(!adminProfile&&deps.getFirestoreDocumentsByField){
  const matches=await deps.getFirestoreDocumentsByField(env,"administrativeProfiles","subjectUid",uid,token,5).catch(()=>[]);
  adminProfile=matches.map(deps.firestoreDocumentToPlain).find(value=>value?.subjectUid===uid)||null;
 }
 const p=e||m;if(!p)return null;
 const active=[p.status,p.employmentStatus,p.registrationStatus].some(v=>["active","activated","registered"].includes(String(v||"").toLowerCase()));
 const roles=[p.role,p.institutionalDesignation,p.position,adminProfile?.institutionalDesignation,adminProfile?.position,adminProfile?.role,...(Array.isArray(p.roles)?p.roles:[]),...(Array.isArray(p.assignedRoles)?p.assignedRoles:[]),...(Array.isArray(p.selectedRoles)?p.selectedRoles:[]),...(Array.isArray(adminProfile?.roles)?adminProfile.roles:[])].filter(Boolean).map(String);
 const rankValue=adminProfile?.seniorityRank??p.seniorityRank??p.directorSeniorityRank??p.hierarchyRank??p.rank;
 const parsedRank=Number(rankValue);
 const seniorityRank=Number.isSafeInteger(parsedRank)&&parsedRank>0?parsedRank:9999;
 const approvalFlag=adminProfile?.documentApprovalAvailable??p.documentApprovalAvailable;
 const availableForDocumentApproval=![false,0,"false","0","no"].includes(typeof approvalFlag==="string"?approvalFlag.trim().toLowerCase():approvalFlag);
 const displayName=String(p.fullName||p.name||adminProfile?.displayName||adminProfile?.fullName||adminProfile?.name||"").trim();
 return {uid,profile:p,adminProfile,active,roles,authorityRole:roles.find(r=>r.toLowerCase().includes("director")||r==="Executive Director"||r==="Board Secretary")||roles[0]||"",seniorityRank,availableForDocumentApproval,displayName};
}
async function rankedDirectorCandidates(env,deps,requesterUid){
 if(typeof deps.getFirestoreDocumentsByField!=="function")fail(503,"Administrative Profiles are unavailable for director routing.","ED_REQUEST_DIRECTOR_DIRECTORY_UNAVAILABLE");
 const token=await deps.getFirestoreAdminAccessToken(env);
 const [employeeRows,activeRows]=await Promise.all([
  deps.getFirestoreDocumentsByField(env,"administrativeProfiles","recordType","EMPLOYEE",token,100),
  deps.getFirestoreDocumentsByField(env,"administrativeProfiles","status","Active",token,100)
 ]);
 const rows=[...employeeRows,...activeRows];
 const profileRows=rows.map(deps.firestoreDocumentToPlain).filter(profile=>profile&&profile.subjectUid&&profile.fixture!==true&&String(profile.recordOrigin||"").toUpperCase()!=="TRIAL");
 const candidateUids=[...new Set(profileRows.map(profile=>clean(profile.subjectUid)).filter(uid=>uid&&uid!==clean(requesterUid)))];
 const candidates=[];
 for(const uid of candidateUids){
  const candidate=await profileForUid(uid,env,deps);
  if(candidate?.active&&candidate.availableForDocumentApproval!==false&&
     !boardSecretary(candidate.authorityRole)&&String(candidate.authorityRole||"").toLowerCase().includes("director")){
   candidates.push({...candidate,authorised:true});
  }
 }
 return candidates;
}
async function documentAuthoriserCandidates(type,env,deps,requesterUid){
 const tier=documentGovernanceTier(type);
 if(!["tier1","tier2"].includes(tier)||IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))return [];
 if(typeof deps.getFirestoreDocumentsByField!=="function")fail(503,"Administrative Profiles are unavailable for authoriser selection.","AUTHORISER_DIRECTORY_UNAVAILABLE");
 const token=await deps.getFirestoreAdminAccessToken(env);
 const [employeeRows,activeRows]=await Promise.all([
  deps.getFirestoreDocumentsByField(env,"administrativeProfiles","recordType","EMPLOYEE",token,100),
  deps.getFirestoreDocumentsByField(env,"administrativeProfiles","status","Active",token,100)
 ]);
 const rows=[...employeeRows,...activeRows].map(deps.firestoreDocumentToPlain).filter(p=>p&&p.subjectUid&&p.fixture!==true&&String(p.recordOrigin||"").toUpperCase()!=="TRIAL");
 const eligibleRoles=type==="PURCHASE_ORDER"
  ?["procurementofficer","financeofficer","directorinternaloversight","directorofinternaloversight","internaloversightdirector"]
  :null;
 const out=[];
 for(const uid of [...new Set(rows.map(p=>clean(p.subjectUid))) ]){
  if(!uid||uid===clean(requesterUid))continue;
  const candidate=await profileForUid(uid,env,deps);
  if(!candidate?.active||candidate.availableForDocumentApproval===false)continue;
  const role=candidate.roles.find(value=>{
   const normalized=String(value).toLowerCase().replace(/[^a-z]/g,"");
   return eligibleRoles?eligibleRoles.includes(normalized):normalized.includes("director");
  });
  if(!role||boardSecretary(role))continue;
  out.push({uid,displayName:candidate.displayName||role,authorityRole:role,seniorityRank:candidate.seniorityRank,profile:candidate.profile,active:true,authorised:true});
 }
 return out.sort((a,b)=>a.seniorityRank-b.seniorityRank||a.displayName.localeCompare(b.displayName));
}
async function sendNotice(env,deps,record,profile,subject,text){
 const to=profile?.emailAddress||profile?.email;
 if(!to||record?.testRunId||!deps.sendNotification)return false;
 const origin=String(env?.IRPA_APP_URL||"https://irpa-digital-board-governance.web.app").replace(/\/$/,"");
 const slug=String(record.type||"").toLowerCase().replaceAll("_","-");
 const taskUrl=origin+"/?documentGovernanceRequest="+encodeURIComponent(record.id)+"#/documents/"+slug;
 try{await deps.sendNotification(env,{to,subject,text:text+"\n\nOpen the tracked IRPA-DBGS task: "+taskUrl});return true;}catch{return false;}
}
async function persist(store,record){
 const previous=await store.get("documentGovernanceRequests",record.id);
 if(!previous)fail(404,"Document request was not found.","REQUEST_NOT_FOUND");
 const nextVersion=Number(previous._v||1);
 const patch={...record};delete patch.id;delete patch._v;
 await store.update("documentGovernanceRequests",record.id,patch,{ifVersion:nextVersion});
 const priorAudit=Array.isArray(previous.audit)?previous.audit:[];
 for(const item of (record.audit||[]).slice(priorAudit.length))await store.create(record.testRunId?"documentGovernanceCanaryAudit":"documentGovernanceAudit",item.id,{...item,recordOrigin:record.testRunId?"TRIAL":"PRODUCTION",testRunId:record.testRunId||null});
 return record;
}
async function createRecord(store,record){
 await store.create("documentGovernanceRequests",record.id,record);
 const first=record.audit?.[0];if(first)await store.create(record.testRunId?"documentGovernanceCanaryAudit":"documentGovernanceAudit",first.id,{...first,recordOrigin:record.testRunId?"TRIAL":"PRODUCTION",testRunId:record.testRunId||null});
 return record;
}
export function governanceEnforced(env){return String(env?.DOCUMENT_GOVERNANCE_ENFORCED||"").toLowerCase()==="true";}
export async function assertGovernanceIssue({env,requestId,type,store}){
 if(IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))return null;
 const tier=documentGovernanceTier(type);
 if(tier==="tier3")return null;
 if(tier==="readOnly")fail(400,"Document Register is read-only and cannot be issued.","DOCUMENT_REGISTER_NOT_ISSUABLE");
 if(!governanceEnforced(env))return null;
 if(!clean(requestId))fail(409,"An approved Document Governance request is required before issue.","DOCUMENT_REQUEST_APPROVAL_REQUIRED");
 const record=await store.get("documentGovernanceRequests",requestId);
 assertDocumentIssueAllowed(type,record);
 return record;
}
export async function markGovernanceIssued({store,record,actor,documentId,reference}){
 if(!record)return null;
 const next=markDocumentRequestIssued(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole},documentId,reference});
 return persist(store,next);
}
export function createDocumentGovernanceRouter(deps){
 return async function route(request,env,pathname=new URL(request.url).pathname){
  if(!pathname.startsWith("/api/document-governance/"))return null;
  try{
   if(request.method==="OPTIONS")return new Response(null,{status:204});
   const store=deps.createStore?deps.createStore(env):createCloudflareGovernanceStore(env);
   const url=new URL(request.url),body=request.method==="GET"?{}:await request.json().catch(()=>({}));
   const actor=await requireActor(request,env,deps,{boardRead:pathname==="/api/document-governance/board-reports"});
   if(pathname==="/api/document-governance/authorisers"&&request.method==="GET"){
    const type=clean(url.searchParams.get("documentType"));
    if(!IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1.includes(type)&&!IRPA_DOCUMENT_GOVERNANCE_TIERS.tier2.includes(type))return json(200,{ok:true,required:false,authorisers:[]});
    if(IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(type))return json(200,{ok:true,required:false,authorisers:[]});
    const authorisers=await documentAuthoriserCandidates(type,env,deps,actor.uid);
    return json(200,{ok:true,required:true,authorisers});
   }
   if(pathname==="/api/document-governance/rights"&&request.method==="GET"){
    const target=clean(url.searchParams.get("uid"))||actor.uid;
    if(target!==actor.uid&&!actor.claims.firebaseClaims?.admin&&!edRole(actor.authorityRole))fail(403,"Only the Executive Director or administrator may view another employee's request rights.","RIGHTS_FORBIDDEN");
    return json(200,{ok:true,uid:target,rights:await store.get("documentRequestRights",target)||{}});
   }
   if(pathname==="/api/document-governance/rights"&&request.method==="PUT"){
    if(!actor.claims.firebaseClaims?.admin&&!edRole(actor.authorityRole))fail(403,"Only the Executive Director or administrator may edit employee request rights.","RIGHTS_FORBIDDEN");
    const target=clean(body.uid);if(!idOk(target))fail(400,"A valid employee UID is required.","INVALID_UID");
    const testRunId=clean(body.testRunId);
    const targetProfile=await profileForUid(target,env,deps);
    if(!targetProfile?.active)fail(404,"The selected employee profile is not active.","EMPLOYEE_PROFILE_NOT_ACTIVE");
    if(testRunId){if(!/^\d{1,20}$/.test(testRunId))fail(400,"Invalid canary run identifier.","INVALID_CANARY_RUN");if(targetProfile.profile?.fixtureRunId!==testRunId||targetProfile.profile?.fixture!==true)fail(403,"Canary request rights may only be set for identities created by this test run.","CANARY_IDENTITY_MISMATCH");}
    const rights=body.rights&&typeof body.rights==="object"&&!Array.isArray(body.rights)?body.rights:{};
    const allowed=new Set([...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1,...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier2,...IRPA_DOCUMENT_GOVERNANCE_TIERS.tier3]);
    const normalized=Object.fromEntries(Object.entries(rights).filter(([type,value])=>allowed.has(type)&&value===true));
    const current=await store.get("documentRequestRights",target);
    if(current&&current.testRunId&&current.testRunId!==testRunId)fail(409,"Existing employee request rights are not a run-scoped canary record.","CANARY_RIGHTS_CONFLICT");
    const value={rights:normalized,updatedByUid:actor.uid,updatedAt:new Date().toISOString(),...(testRunId?{testRunId}: {})};
    if(current)await store.update("documentRequestRights",target,value,{ifVersion:current._v});
    else await store.create("documentRequestRights",target,value);
    return json(200,{ok:true,uid:target,rights:normalized});
   }
   if(pathname==="/api/document-governance/requests"&&request.method==="POST"){
    const testRunId=clean(body.testRunId);
    if(testRunId){if(!/^\d{1,20}$/.test(testRunId))fail(400,"Invalid canary run identifier.","INVALID_CANARY_RUN");const fixture=await profileForUid(actor.uid,env,deps);if(fixture?.profile?.fixtureRunId!==testRunId||fixture?.profile?.fixture!==true)fail(403,"Canary requests require a run-scoped fixture identity.","CANARY_IDENTITY_MISMATCH");}
    const rights=await store.get("documentRequestRights",actor.uid);
    if(testRunId&&rights?.testRunId!==testRunId)fail(403,"No request rights are configured for this canary run.","DOCUMENT_REQUEST_FORBIDDEN");
    const requestedType=clean(body.documentType);
    if(!IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1.includes(requestedType)&&!IRPA_DOCUMENT_GOVERNANCE_TIERS.tier2.includes(requestedType))fail(400,"This document type does not require a separate authorisation request.","DOCUMENT_AUTHORIZATION_NOT_REQUIRED");
    const profile={active:true,documentRequestRights:rights?.rights||{}};
    const selectedOfficerUid=clean(body.authorisingOfficerUid);
    if(!selectedOfficerUid&&!edRole(actor.authorityRole))fail(400,"Select the authorising officer before submitting this document request.","DOCUMENT_AUTHORISER_REQUIRED");
    let selectedOfficer=null;
    if(selectedOfficerUid){
     selectedOfficer=await profileForUid(selectedOfficerUid,env,deps);
     const allowed=await documentAuthoriserCandidates(clean(body.documentType),env,deps,actor.uid);
     const match=allowed.find(candidate=>candidate.uid===selectedOfficerUid);
     if(!selectedOfficer?.active||!match)fail(403,"The selected officer is not an eligible authoriser for this document type.","INVALID_DOCUMENT_AUTHORISER");
     selectedOfficer={...selectedOfficer,authorityRole:match.authorityRole,authorised:true};
    }
    let selectedDirector=null;
    if(edRole(actor.authorityRole)&&!selectedOfficer){
     const candidates=await documentAuthoriserCandidates(requestedType,env,deps,actor.uid);
     selectedDirector=candidates[0]||null;
     if(!selectedDirector)fail(409,"No eligible active authorising officer other than the requester is available for this document type.","ED_REQUEST_NO_ELIGIBLE_DIRECTOR");
    }
    const record=createDocumentRequest({id:testRunId?"DOC-GOV-CANARY-"+testRunId+"-"+crypto.randomUUID():crypto.randomUUID(),type:clean(body.documentType),requester:{uid:actor.uid,authorityRole:actor.authorityRole},profile,details:body.details||{},clock:routeClock(deps)});
    if(testRunId)record.testRunId=testRunId;
    await createRecord(store,record);
    if(selectedOfficer){
     const assigned=assignDocumentRequest(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole,canAssign:true},assignee:selectedOfficer,clock:routeClock(deps)});
     await persist(store,assigned);
     const notificationSent=await sendNotice(env,deps,assigned,selectedOfficer.profile,"Authorisation required: "+record.type,"A document created by "+(clean(actor.claims.name)||clean(actor.claims.email)||actor.uid)+" is awaiting your authorisation. Document type: "+record.type+"; request ID: "+record.id+"; enquiry details: "+JSON.stringify(record.details).slice(0,1800)+".");
     return json(201,{ok:true,request:assigned,autoAssigned:false,notificationSent});
    }
    if(selectedDirector){
     const assigned=assignDocumentRequest(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole,canAssign:true},assignee:selectedDirector,clock:routeClock(deps)});
     await persist(store,assigned);
     const notificationSent=await sendNotice(env,deps,assigned,selectedDirector.profile,"IRPA Document Governance task assigned","A document request has been assigned to you. Request ID: "+record.id+"; type: "+record.type+".");
     return json(201,{ok:true,request:assigned,autoAssigned:true,notificationSent});
    }
    return json(201,{ok:true,request:record,autoAssigned:false});
   }
   if(pathname==="/api/document-governance/canary-cleanup"&&request.method==="POST"){
    if(!actor.claims.firebaseClaims?.admin&&!edRole(actor.authorityRole))fail(403,"Executive Director authority is required for canary cleanup.","CANARY_CLEANUP_FORBIDDEN");
    const runId=clean(body.testRunId);if(!/^\d{1,20}$/.test(runId))fail(400,"A valid run identifier is required.","INVALID_CANARY_RUN");
    const fixture=await profileForUid(actor.uid,env,deps);if(fixture?.profile?.fixtureRunId!==runId||fixture?.profile?.fixture!==true)fail(403,"Canary cleanup is restricted to the creating test run.","CANARY_CLEANUP_FORBIDDEN");
    const requests=await store.list("documentGovernanceRequests"),audits=await store.list("documentGovernanceCanaryAudit"),rightsRecords=await store.list("documentRequestRights");
    for(const item of requests.filter(r=>r.testRunId===runId))await store.delete("documentGovernanceRequests",item.id);
    for(const item of audits.filter(r=>r.testRunId===runId))await store.delete("documentGovernanceCanaryAudit",item.id);
    for(const item of rightsRecords.filter(r=>r.testRunId===runId))await store.delete("documentRequestRights",item.id);
    return json(200,{ok:true,cleanedRequests:requests.filter(r=>r.testRunId===runId).length,cleanedAuditEvents:audits.filter(r=>r.testRunId===runId).length,cleanedRights:rightsRecords.filter(r=>r.testRunId===runId).length});
   }
   if(pathname==="/api/document-governance/inbox"&&(request.method==="GET"||request.method==="POST")){
    const profile=await profileForUid(actor.uid,env,deps);
    const authorised=actor.claims.firebaseClaims?.admin===true||edRole(actor.authorityRole)||actor.authorityRole.toLowerCase().includes("director")||profile?.profile?.documentGovernanceAuthoriser===true||profile?.profile?.canAuthoriseDocuments===true;
    if(!authorised)fail(403,"The Document Governance inbox is restricted to authorised officers.","INBOX_FORBIDDEN");
    const records=await store.list("documentGovernanceRequests");
    const visible=records.filter(record=>record.assigneeUid===actor.uid||(edRole(actor.authorityRole)&&record.status==="REQUESTED"&&!record.assigneeUid));
    const requests=visible.map(({audit,...record})=>({...record,auditCount:audit?.length||0}));
    const notifications=visible.map(record=>{
     const latest=(record.audit||[]).slice(-1)[0]||{},action=String(latest.action||"");
     const kind=action==="EMERGENCY_APPEAL"?"EMERGENCY_APPEAL":action==="REMINDER_SENT"?"REQUESTER_REMINDER":record.status==="REQUESTED"&&!record.assigneeUid?"NEW_REQUEST":record.status==="ASSIGNED"?"TASK_ASSIGNED":"REQUEST_UPDATE";
     const title=kind==="EMERGENCY_APPEAL"?"URGENT · Emergency appeal":kind==="REQUESTER_REMINDER"?"Requester reminder":kind==="NEW_REQUEST"?"New document request":kind==="TASK_ASSIGNED"?"Action required: assigned request":"Document request update";
     const reason=kind==="EMERGENCY_APPEAL"?clean(latest.details?.reason):"";
     return {id:record.id+":"+kind,requestId:record.id,kind,title,message:record.type+" · "+record.id+(reason?" · "+reason:""),priority:kind==="EMERGENCY_APPEAL"?1:kind==="NEW_REQUEST"?2:kind==="REQUESTER_REMINDER"?3:4,createdAt:latest.createdAt||record.updatedAt||record.createdAt,status:record.status};
    }).sort((a,b)=>a.priority-b.priority||String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
    return json(200,{ok:true,requests,notifications,summary:{total:requests.length,new:requests.filter(r=>r.status==="REQUESTED"&&!r.assigneeUid).length,pending:requests.filter(r=>r.status==="ASSIGNED").length}});
   }
   if(pathname==="/api/document-governance/my-tasks"&&request.method==="GET"){
    const records=await store.list("documentGovernanceRequests");
    return json(200,{ok:true,tasks:records.filter(r=>r.assigneeUid===actor.uid&&r.status==="ASSIGNED").map(({audit,...r})=>({...r,auditCount:audit?.length||0}))});
   }
   if(pathname==="/api/document-governance/my-requests"&&request.method==="GET"){
    const records=await store.list("documentGovernanceRequests");
    return json(200,{ok:true,requests:records.filter(r=>r.requesterUid===actor.uid)});
   }
   if(pathname==="/api/document-governance/board-reports"&&request.method==="GET"){
    if(!actor.boardReadOnly&&!edRole(actor.authorityRole))fail(403,"Board-level reports are restricted.","BOARD_REPORT_FORBIDDEN");
    const records=await store.list("documentGovernanceRequests");
    return json(200,{ok:true,reports:records.map(r=>({id:r.id,type:r.type,tier:r.tier,status:r.status,createdAt:r.createdAt,updatedAt:r.updatedAt,requesterUid:r.requesterUid,assigneeUid:r.assigneeUid}))});
   }
   const match=pathname.match(/^\/api\/document-governance\/requests\/([A-Za-z0-9_-]{1,128})(?:\/(assign|approve|reject|remind|appeal|withdraw|timeline))?$/);
   if(!match)return json(404,{ok:false,error:"Not found."});
   const requestId=match[1],action=match[2]||"timeline";
   const record=await store.get("documentGovernanceRequests",requestId);
   if(!record)fail(404,"Document request was not found.","REQUEST_NOT_FOUND");
   if(action==="timeline"&&request.method==="GET"){
    if(actor.uid!==record.requesterUid&&actor.uid!==record.assigneeUid&&!actor.claims.firebaseClaims?.admin&&!edRole(actor.authorityRole))fail(403,"Request timeline is not available to this user.","TIMELINE_FORBIDDEN");
    return json(200,{ok:true,request:{...record,audit:record.audit||[]}});
   }
   if(action==="assign"&&request.method==="POST"){
    const candidate=await profileForUid(clean(body.assigneeUid),env,deps);
    const eligibleCandidates=await documentAuthoriserCandidates(record.type,env,deps,record.requesterUid);
    const eligibleMatch=eligibleCandidates.find(item=>item.uid===clean(body.assigneeUid));
    if(!candidate?.active||!eligibleMatch)fail(403,"The selected assignee is not an eligible authorising officer for this document type.","INVALID_ASSIGNEE");
    candidate.authorityRole=eligibleMatch.authorityRole;
    
    const next=assignDocumentRequest(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole,canAssign:actor.claims.firebaseClaims?.admin||edRole(actor.authorityRole)||actor.uid===record.requesterUid},assignee:{...candidate,authorised:true},clock:routeClock(deps)});
    await persist(store,next);
    const notificationSent=await sendNotice(env,deps,record,candidate.profile,"IRPA Document Governance task assigned","A document request has been assigned to you. Request ID: "+record.id+"; type: "+record.type+".");
    return json(200,{ok:true,request:next,notificationSent});
   }
   if(action==="approve"||action==="reject"){
    if(request.method!=="POST")return json(405,{ok:false,error:"Method not allowed."});
    if(action==="reject"&&!clean(body.reason))return json(400,{ok:false,error:"A rejection reason is required.",code:"REJECTION_REASON_REQUIRED"});
    const next=decideDocumentRequest(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole},decision:action==="approve"?"APPROVED":"REJECTED",reason:body.reason||"",clock:routeClock(deps)});
    await persist(store,next);return json(200,{ok:true,request:next});
   }
   if(action==="remind"&&request.method==="POST"){
    const next=recordDocumentReminder(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole},clock:routeClock(deps)});await persist(store,next);
    const assignee=await profileForUid(record.assigneeUid,env,deps);
    const notificationSent=await sendNotice(env,deps,record,assignee?.profile,"IRPA Document Governance reminder","A requester has sent a reminder for request "+record.id+" ("+record.type+").");
    return json(200,{ok:true,request:next,notificationSent});
   }
   if(action==="appeal"&&request.method==="POST"){
    const authority=await profileForUid(clean(body.authorityUid),env,deps);
    const authorised=authority?.profile?.documentGovernanceAuthoriser===true||authority?.profile?.canAuthoriseDocuments===true||authority?.authorityRole?.toLowerCase().includes("director");
    if(!authority?.active||!authority.authorityRole||boardSecretary(authority.authorityRole)||!authorised)fail(403,"Choose an active authorised officer for the appeal.","INVALID_APPEAL_AUTHORITY");
    
    const next=recordDocumentEmergencyAppeal(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole},authority:{...authority,authorised:true},reason:body.reason||"",clock:routeClock(deps)});
    await persist(store,next);
    const notificationSent=await sendNotice(env,deps,record,authority.profile,"IRPA Document Governance emergency appeal","An emergency appeal has been directed to you. Request ID: "+record.id+"; reason: "+String(body.reason||"").slice(0,1000));
    return json(200,{ok:true,request:next,notificationSent});
   }
   if(action==="withdraw"&&request.method==="POST"){
    const nextAssignee=await profileForUid(clean(body.nextAssigneeUid),env,deps);
    const eligibleCandidates=await documentAuthoriserCandidates(record.type,env,deps,record.requesterUid);
    const eligibleMatch=eligibleCandidates.find(item=>item.uid===clean(body.nextAssigneeUid));
    if(!nextAssignee?.active||!eligibleMatch)fail(403,"Choose an active officer eligible for this document type.","INVALID_ASSIGNEE");
    nextAssignee.authorityRole=eligibleMatch.authorityRole;
    
    const next=withdrawAndReassignDocumentRequest(record,{actor:{uid:actor.uid,authorityRole:actor.authorityRole},nextAssignee:{...nextAssignee,authorised:true},clock:routeClock(deps)});
    const originalAssignee=await profileForUid(record.assigneeUid,env,deps);
    if(!originalAssignee?.active||originalAssignee.seniorityRank>=9999||nextAssignee.seniorityRank>=9999)fail(409,"Official seniority ranks are required before withdrawal/reassignment.","REASSIGNMENT_SENIORITY_UNAVAILABLE");
    if(nextAssignee.seniorityRank>originalAssignee.seniorityRank)fail(403,"Reassignment must be to an officer of equal or higher seniority.","REASSIGNMENT_SENIORITY_TOO_LOW");
    await persist(store,next);
    const notificationSent=await sendNotice(env,deps,record,nextAssignee.profile,"IRPA Document Governance task reassigned","A document request has been reassigned to you. Request ID: "+record.id+"; type: "+record.type+".");
    return json(200,{ok:true,request:next,notificationSent});
   }
   return json(405,{ok:false,error:"Method not allowed."});
  }catch(error){return json(Number(error?.status)||500,{ok:false,error:String(error?.message||"Document Governance request failed."),code:error?.code||"DOCUMENT_GOVERNANCE_ERROR"});}
 };
}
