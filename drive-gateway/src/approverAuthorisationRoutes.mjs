import { resolveApprovers, APPROVER_RULE_VERSION, INSTITUTIONAL_HIGHER_OFFICIAL_APPOINTMENTS } from "./employeeRegisterApproverResolver.mjs";
import { IRPA_DOCUMENT_TYPES } from "../../src/documents/irpaDocumentTypes.mjs";
import { FORM_TEMPLATE_APPROVAL_SCOPE } from "../../src/authorization/formExecutionRegistry.mjs";
const FINANCE_APPROVAL_DOC_TYPES=Object.freeze(["FINANCE_JOURNAL","PAYMENT_VOUCHER","EXPENSE_CLAIM","DONOR_FUNDER_CHANGE","REPORTING_DEADLINE_EXCEPTION","FINANCE_BUDGET","FUND_RELEASE","ACCOUNTING_CONTROL_CHANGE","CASH_RECEIPT","PAYMENT_SHEET"]);
const ALL_APPROVAL_DOC_TYPES=new Set([...Object.keys(IRPA_DOCUMENT_TYPES),...FINANCE_APPROVAL_DOC_TYPES,FORM_TEMPLATE_APPROVAL_SCOPE]);
const norm=v=>String(v??"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?null:d;};
const endDate=v=>{const raw=String(v??"");if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return new Date(raw+"T23:59:59.999Z");return date(v);};
const active=r=>{const s=[r?.status,r?.employmentStatus,r?.registrationStatus].filter(v=>v!==null&&v!==undefined&&String(v).trim()!=="").map(v=>String(v).trim().toLowerCase());return s.some(v=>["active","activated","registered"].includes(v))&&!s.some(v=>["inactive","suspended","former","terminated","archived"].includes(v));};
const appointment=r=>r?.currentAppointment&&typeof r.currentAppointment==="object"?r.currentAppointment:(Array.isArray(r?.appointments)?r.appointments.find(a=>a?.current!==false)||r:r||{});
const title=r=>String(appointment(r).title||appointment(r).position||appointment(r).designation||r?.role||r?.position||"");
const current=r=>{const rows=Array.isArray(r?.appointments)?r.appointments:[],currentRow=r?.currentAppointment&&typeof r.currentAppointment==="object"?[r.currentAppointment]:[],candidates=currentRow.length?currentRow:rows.length?rows:[r];return candidates.some(a=>{const start=date(a.effectiveFrom||a.startDate||r?.appointmentStartDate||r?.startDate),end=endDate(a.effectiveTo||a.endDate||r?.appointmentEndDate||r?.endDate);return !!start&&start<=new Date()&&(!end||end>=new Date())&&a.current!==false&&r?.appointmentCurrent!==false;});};
const ed=r=>active(r)&&current(r)&&norm(title(r))==="executivedirector";
const FINANCE_DELEGATE_TITLES=new Set(["financeofficer","financeassistant","financeaccountant","accountant","accountsofficer","financemanager","directorfinanceadministration","directoroffinanceadministration","directorinternaloversight","directorofinternaloversight","internaloversightdirector"]);
const isFinanceScope=types=>Array.isArray(types)&&types.length>0&&types.every(type=>FINANCE_APPROVAL_DOC_TYPES.includes(String(type).toUpperCase()));
const eligible=(r,scopeDocTypes=null,scopePortal=null)=>{
 const role=norm(title(r));
 const currentEmployee=active(r)&&current(r)&&role!=="boardsecretary";
 const paymentSheetOnly=Array.isArray(scopeDocTypes)&&scopeDocTypes.length===1&&String(scopeDocTypes[0]).toUpperCase()==="PAYMENT_SHEET"&&(!scopePortal||["FINANCE","BOTH"].includes(String(scopePortal).toUpperCase()));
 // A PAYMENT_SHEET-only grant is a named ED delegation, so eligibility comes from
 // the current Employee Register appointment and that explicit grant, not a fixed
 // Finance post-title allowlist. The Board Secretary remains governance-only.
 if(paymentSheetOnly)return eligiblePaymentSheetAuthoriser(r);
 const isDirector=role!=="boardsecretary"&&role.includes("director");
 const financeRole=FINANCE_DELEGATE_TITLES.has(role);
 const financeGrant=financeRole&&(!scopePortal||["FINANCE","BOTH"].includes(String(scopePortal).toUpperCase()))&&(!scopeDocTypes||isFinanceScope(scopeDocTypes));
 return currentEmployee&&r?.documentApprovalAvailable!==false&&r?.approvalEligible!==false&&(isDirector||financeGrant);
};
// Initiation grants are independent of approval eligibility and approval-only flags.
const eligibleInitiator=r=>active(r)&&current(r)&&norm(title(r))!=="boardsecretary";
const eligiblePaymentSheetAuthoriser=r=>active(r)&&current(r)&&norm(title(r))!=="boardsecretary";
const safeId=v=>String(v||"").replace(/[^A-Za-z0-9_-]/g,"");
const fs=v=>v===null||v===undefined?{nullValue:null}:v instanceof Date?{timestampValue:v.toISOString()}:typeof v==="boolean"?{booleanValue:v}:typeof v==="number"?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(fs)}}:typeof v==="object"?{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fs(x)]))}}:{stringValue:String(v)};
const plain=doc=>Object.fromEntries(Object.entries(doc?.fields||{}).map(([k,v])=>[k,v.stringValue??v.booleanValue??v.integerValue??v.timestampValue??(v.arrayValue?.values||[]).map(x=>x.stringValue??x.booleanValue??x.integerValue)??v]));
export function createApproverAuthorisationRouter(deps){
 const {authenticateFirebaseRequest,getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,readAccessAuthoritySession,json,corsHeaders,fetchFn=fetch}=deps;
 async function employees(env,token){
  const [a,b,c]=await Promise.all([
   getFirestoreDocumentsByField(env,"employees","status","Active",token,500),
   getFirestoreDocumentsByField(env,"employees","employmentStatus","Active",token,500),
   getFirestoreDocumentsByField(env,"employees","registrationStatus","Activated",token,500)
  ]);
  return [...new Map([...a,...b,...c].map(firestoreDocumentToPlain).filter(x=>x?.uid).map(x=>[String(x.uid),x])).values()];
 }
 async function queryRows(env,token,collection,field,value){
  return (await getFirestoreDocumentsByField(env,collection,field,value,token,500)).map(x=>({...firestoreDocumentToPlain(x),id:x?.name?.split("/").pop()||firestoreDocumentToPlain(x)?.id}));
 }
 async function write(env,token,collection,id,fields,createOnly=false){
  const url="https://firestore.googleapis.com/v1/projects/"+env.FIREBASE_PROJECT_ID+"/databases/(default)/documents/"+collection+(createOnly?"?documentId="+encodeURIComponent(id):"/"+encodeURIComponent(id));
  const response=await fetchFn(url,{method:createOnly?"POST":"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,fs(v)]))})});
  if(!response.ok)throw Object.assign(new Error("Unable to save approver authorisation record."),{status:503,code:"APPROVER_CONFIG_WRITE_FAILED"});
 }
 return async function route(request,env,pathname){
  if(pathname==="/api/my/initiator-portals"){
   const headers=corsHeaders(request);if(request.method!=="GET")return json({ok:false,error:"Method not allowed."},405,headers);
   let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{return json({ok:false,error:"Authentication is required."},401,headers);}
   const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required."},401,headers);
   const token=await getFirestoreAdminAccessToken(env),staff=await employees(env,token),employee=staff.find(x=>String(x.uid)===uid);
   if(!employee||!eligibleInitiator(employee))return json({ok:true,portals:[],documentTypes:[]},200,headers);
   const grantDocs=await getFirestoreDocumentsByField(env,"approverDelegations","employeeUid",uid,token,500);const grants=grantDocs.map(raw=>{const row=firestoreDocumentToPlain(raw)||{};return {...row,id:String(raw?.name||"").split("/").pop()||String(row.id||"")};});const now=new Date();
   const live=grants.filter(g=>String(g.employeeUid)===uid&&String(g.grantType||"").toUpperCase()==="INITIATOR"&&["ACTIVE","APPROVED"].includes(String(g.status||"").toUpperCase())&&date(g.effectiveFrom)&&date(g.effectiveFrom)<=now&&(!g.effectiveTo||endDate(g.effectiveTo)>=now));
   const portalForType=type=>{if(FINANCE_APPROVAL_DOC_TYPES.includes(type))return "FINANCE";const portal=String(IRPA_DOCUMENT_TYPES[type]?.destinationPortal||IRPA_DOCUMENT_TYPES[type]?.portal||"").toUpperCase();return portal==="DOCUMENTS PORTAL"?"DOCUMENTS":(portal==="PROCUREMENT PORTAL"||portal==="AUTHORIZATION & APPROVALS")?"PROCUREMENT":portal==="FINANCE PORTFOLIO"?"FINANCE":null;};
   const portals=new Set(),documentTypes=new Set();
   for(const grant of live){const types=Array.isArray(grant.docTypes)?grant.docTypes:[];for(const type of [...Object.keys(IRPA_DOCUMENT_TYPES),...FINANCE_APPROVAL_DOC_TYPES]){if(type==="PAYMENT_SHEET"||IRPA_DOCUMENT_TYPES[type]?.registration===false)continue;const scope=portalForType(type);if(!scope)continue;const portal=String(grant.portal||"").toUpperCase();const aliases={DOCUMENTS:"DOCUMENTS","DOCUMENTS PORTAL":"DOCUMENTS",PROCUREMENT:"PROCUREMENT","PROCUREMENT PORTAL":"PROCUREMENT",FINANCE:"FINANCE","FINANCE PORTFOLIO":"FINANCE"};if(portal!=="BOTH"&&aliases[portal]!==scope)continue;if(!types.includes("*")&&!types.includes(type))continue;portals.add(scope);documentTypes.add(type);}}
   return json({ok:true,portals:[...portals],documentTypes:[...documentTypes]},200,headers);
  }
  if(pathname==="/api/authorization/approver-options"){
   const headers=corsHeaders(request);if(request.method!=="GET")return json({ok:false,error:"Method not allowed."},405,headers);
   let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{return json({ok:false,error:"Authentication is required."},401,headers);}
   const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required."},401,headers);
   const portal=String(new URL(request.url).searchParams.get("portal")||"").toUpperCase();
   const docType=String(new URL(request.url).searchParams.get("docType")||"").toUpperCase();
   const initiatorUid=String(new URL(request.url).searchParams.get("initiatorUid")||uid).trim();
   if(initiatorUid!==uid||!["DOCUMENTS","FINANCE","PROCUREMENT"].includes(portal)||!docType)return json({ok:false,error:"Approver options must be resolved for the authenticated initiator and a valid request scope.",code:"INVALID_AUTHORIZATION_SCOPE"},400,headers);
   const resolved=await resolveApprovers({portal,docType,requesterId:uid,deps:{getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain},env});
   const approvers=resolved.filter(x=>x.delegated||x.authorityRole==="Executive Director"||(portal==="FINANCE"&&x.authorityRole==="Director Internal Oversight"));
   return json({ok:true,initiatorUid:uid,portal,docType,ruleVersion:APPROVER_RULE_VERSION,approvers:approvers.map(x=>({uid:x.uid,displayName:x.displayName,authorityRole:x.authorityRole,appointmentTitle:x.appointmentTitle,delegated:x.delegated,delegationId:x.delegationId,edUid:x.edUid||(x.authorityRole==="Executive Director"?x.uid:null),ruleVersion:x.ruleVersion,portal,docType}))},200,headers);
  }
  if(pathname!=="/api/admin-profile/approver-authorisations")return null;
  const headers=corsHeaders(request);
  if(!["GET","POST"].includes(request.method))return json({ok:false,error:"Method not allowed."},405,headers);
  let claims;try{claims=await authenticateFirebaseRequest(request,env);}catch{return json({ok:false,error:"Authentication is required."},401,headers);}
  const uid=String(claims?.user_id||"").trim();if(!uid)return json({ok:false,error:"Authentication is required."},401,headers);
  const sessionId=String(request.headers.get("x-irpa-access-session")||"").trim();
  const session=await readAccessAuthoritySession(env,uid,sessionId);
  if(session?.authorityRole!=="Executive Director")return json({ok:false,error:"Only the active Executive Director authority may manage approver authorisations.",code:"ED_AUTHORITY_REQUIRED"},403,headers);
  const token=await getFirestoreAdminAccessToken(env);
  const staff=await employees(env,token),actor=staff.find(x=>String(x.uid)===uid);
  if(!actor||!ed(actor))return json({ok:false,error:"The Employee Register does not show a current active Executive Director appointment.",code:"ACTIVE_ED_APPOINTMENT_REQUIRED"},403,headers);
  const activeRows=await queryRows(env,token,"approverDelegations","status","ACTIVE");
  const history=await queryRows(env,token,"approverDelegationAudit","edUid",uid);
  if(request.method==="GET"){
   const eligibleEmployees=staff.filter(x=>eligible(x)&&String(x.uid)!==uid).map(x=>({uid:String(x.uid),name:String(x.fullName||x.name||x.displayName||x.uid),position:title(x)})).sort((a,b)=>a.name.localeCompare(b.name));
   const paymentSheetEmployees=staff.filter(x=>eligiblePaymentSheetAuthoriser(x)&&String(x.uid)!==uid).map(x=>({uid:String(x.uid),name:String(x.fullName||x.name||x.displayName||x.uid),position:title(x)})).sort((a,b)=>a.name.localeCompare(b.name));
   const records=activeRows.filter(x=>x.edUid===uid).map(x=>{const employee=staff.find(s=>String(s.uid)===String(x.employeeUid));const grantType=String(x.grantType||"APPROVER").toUpperCase();const isEligible=employee&&(grantType==="INITIATOR"?eligibleInitiator(employee):eligible(employee,x.docTypes,x.portal));return {...x,eligible:!!isEligible};});
   const initiatorEmployees=staff.filter(x=>eligibleInitiator(x)&&String(x.uid)!==uid).map(x=>({uid:String(x.uid),name:String(x.fullName||x.name||x.displayName||x.uid),position:title(x)})).sort((a,b)=>a.name.localeCompare(b.name));
   const documentTypes=[{value:"*",label:"All Documents",portal:"BOTH"},...Object.entries(IRPA_DOCUMENT_TYPES).filter(([,spec])=>spec.registration!==false).map(([value,spec])=>({value,label:spec.label,portal:(spec.destinationPortal||spec.portal)==="Documents Portal"?"DOCUMENTS":((spec.destinationPortal||spec.portal)==="Procurement Portal"||(spec.destinationPortal||spec.portal)==="Authorization & Approvals")?"PROCUREMENT":"FINANCE"})),{value:FORM_TEMPLATE_APPROVAL_SCOPE,label:"Form Template Authorisation",portal:"DOCUMENTS"},...FINANCE_APPROVAL_DOC_TYPES.map(value=>({value,label:value.replace(/_/g," "),portal:"FINANCE"}))];
   return json({ok:true,ruleVersion:APPROVER_RULE_VERSION,employees:eligibleEmployees,paymentSheetEmployees,initiatorEmployees,documentTypes,delegations:records,history:history.sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")))},200,headers);
  }
  const body=await request.json().catch(()=>({})),action=String(body.action||"grant").toLowerCase(),recordId=safeId(body.recordId);
  if(!["grant","edit","revoke","end"].includes(action))return json({ok:false,error:"Unsupported approver authorisation action.",code:"INVALID_DELEGATION_ACTION"},400,headers);
  const employeeUid=String(body.employeeUid||"").trim(),candidate=staff.find(x=>String(x.uid)===employeeUid);
  if(action==="revoke"||action==="end"){
   const record=activeRows.find(x=>x.id===recordId&&x.edUid===uid);
   if(!record)return json({ok:false,error:"Active delegation record was not found.",code:"DELEGATION_NOT_FOUND"},404,headers);
   const now=new Date().toISOString();
   await write(env,token,"approverDelegations",recordId,{...record,status:action==="revoke"?"REVOKED":"ENDED",effectiveTo:now,updatedAt:now,updatedByUid:uid});
   const auditId=crypto.randomUUID();
   await write(env,token,"approverDelegationAudit",auditId,{edUid:uid,approverUid:record.grantType==="INITIATOR"?null:record.employeeUid,initiatorUid:record.grantType==="INITIATOR"?record.employeeUid:null,grantType:record.grantType||"APPROVER",recordId,action:action.toUpperCase(),portal:record.portal,docTypes:record.docTypes,effectiveFrom:record.effectiveFrom,effectiveTo:now,ruleVersion:APPROVER_RULE_VERSION,createdAt:now},true);
   return json({ok:true,record:{...record,status:action==="revoke"?"REVOKED":"ENDED",effectiveTo:now}},200,headers);
  }
  if(!candidate)return json({ok:false,error:"Select an employee from the Employee Register.",code:"DELEGATE_NOT_ELIGIBLE"},422,headers);
  if(employeeUid===uid)return json({ok:false,error:"The Executive Director cannot delegate approval authority to themself.",code:"SELF_DELEGATION_FORBIDDEN"},422,headers);
  const grantType=String(body.grantType||"APPROVER").toUpperCase(),portal=String(body.portal||"").toUpperCase(),docTypes=Array.isArray(body.docTypes)?body.docTypes.map(String):[];
  const allDocuments=docTypes.length===1&&docTypes[0]==="*";
  if(!["APPROVER","INITIATOR"].includes(grantType)||!["DOCUMENTS","FINANCE","PROCUREMENT","BOTH"].includes(portal)||!docTypes.length||(!allDocuments&&docTypes.some(x=>!ALL_APPROVAL_DOC_TYPES.has(x)||(IRPA_DOCUMENT_TYPES[x]?.registration===false))))return json({ok:false,error:"Choose a valid grant type, portal and document type from the Worker-provided list.",code:"INVALID_DELEGATION_SCOPE"},422,headers);
  if(docTypes.includes("PAYMENT_SHEET")&&!["FINANCE","BOTH"].includes(portal))return json({ok:false,error:"Confidential Payment Sheet authorisation may be delegated only under Finance or Both scope.",code:"PAYMENT_SHEET_FINANCE_SCOPE_REQUIRED"},422,headers);
  const from=date(body.effectiveFrom),to=date(body.effectiveTo),now=new Date();
  if(!from||!to||from<new Date(now.toISOString().slice(0,10))||to<from)return json({ok:false,error:"Delegation dates must be valid; the end date cannot precede the start date.",code:"INVALID_DELEGATION_DATES"},422,headers);
  const conflicts=activeRows.filter(x=>x.id!==recordId&&x.edUid===uid&&x.employeeUid===employeeUid&&x.status==="ACTIVE"&&date(x.effectiveFrom)&&date(x.effectiveFrom)<=to&&endDate(x.effectiveTo||"9999-12-31")>=from);
  const grantConflict=conflicts.find(x=>String(x.grantType||"APPROVER").toUpperCase()!==grantType&&(x.docTypes||[]).some(t=>docTypes.includes(t)||t==="*"||docTypes.includes("*")));
  if(grantConflict)return json({ok:false,error:"This employee already holds an overlapping "+String(grantConflict.grantType||"APPROVER").toLowerCase()+" grant for one or more of these document types. Separate initiator and approver duties.",code:"SOD_INITIATOR_APPROVER_OVERLAP"},422,headers);
  if(grantType==="APPROVER"&&!eligible(candidate,docTypes,portal))return json({ok:false,error:"The selected employee appointment is not eligible for every selected document type.",code:"DELEGATE_NOT_ELIGIBLE"},422,headers);
  if(grantType==="INITIATOR"&&docTypes.includes("PAYMENT_SHEET"))return json({ok:false,error:"Confidential Payment Sheet authorisation is an approver-only delegation, not an Initiator grant.",code:"PAYMENT_SHEET_APPROVER_ONLY"},422,headers);
  if(grantType==="INITIATOR"&&!eligibleInitiator(candidate))return json({ok:false,error:"Initiator grants require an active employee with a current appointment. Board Secretary-only and inactive employees are excluded.",code:"INITIATOR_NOT_ELIGIBLE"},422,headers);
  if(!allDocuments&&docTypes.includes("PURCHASE_ORDER")&&docTypes.some(x=>["PAYMENT_VOUCHER","INVOICE","CASH_RECEIPT"].includes(x)))return json({ok:false,error:"A single delegation cannot authorise both Purchase Order and payment-stage documents. This would violate separation of duties.",code:"SOD_PO_PAYMENT_CONFLICT"},422,headers);
  const scopeHas=(scope,type)=>Array.isArray(scope)&&(scope.includes("*")||scope.includes(type));
  if(conflicts.some(x=>allDocuments||(x.docTypes||[]).includes("*")||scopeHas(x.docTypes,"PURCHASE_ORDER")&&docTypes.some(t=>["PAYMENT_VOUCHER","INVOICE","CASH_RECEIPT"].includes(t))||scopeHas(docTypes,"PURCHASE_ORDER")&&(x.docTypes||[]).some(t=>["PAYMENT_VOUCHER","INVOICE","CASH_RECEIPT"].includes(t))))return json({ok:false,error:"This employee already has an overlapping Purchase Order/payment delegation. Assign separate officers.",code:"SOD_PO_PAYMENT_CONFLICT"},422,headers);
  const id=recordId||crypto.randomUUID(),old=activeRows.find(x=>x.id===id&&x.edUid===uid);
  if(action==="edit"&&!old)return json({ok:false,error:"Delegation record was not found for editing.",code:"DELEGATION_NOT_FOUND"},404,headers);
  const nowIso=now.toISOString(),record={id,edUid:uid,employeeUid,employeeName:String(candidate.fullName||candidate.name||candidate.uid),appointmentTitle:title(candidate),grantType,portal,docTypes,allowPurchaseOrder:allDocuments||docTypes.includes("PURCHASE_ORDER"),effectiveFrom:from.toISOString(),effectiveTo:new Date(Date.UTC(to.getUTCFullYear(),to.getUTCMonth(),to.getUTCDate(),23,59,59,999)).toISOString(),effectiveFromAt:from,effectiveToAt:new Date(Date.UTC(to.getUTCFullYear(),to.getUTCMonth(),to.getUTCDate(),23,59,59,999)),status:"ACTIVE",ruleVersion:APPROVER_RULE_VERSION,createdAt:old?.createdAt||nowIso,updatedAt:nowIso};
  await write(env,token,"approverDelegations",id,record,!old);
  await write(env,token,"approverDelegationAudit",crypto.randomUUID(),{edUid:uid,approverUid:employeeUid,initiatorUid:grantType==="INITIATOR"?employeeUid:null,grantType,recordId:id,action:old?"EDIT":"GRANT",portal,docTypes,effectiveFrom:record.effectiveFrom,effectiveTo:record.effectiveTo,ruleVersion:APPROVER_RULE_VERSION,createdAt:nowIso},true);
  return json({ok:true,record},old?200:201,headers);
 };
}
