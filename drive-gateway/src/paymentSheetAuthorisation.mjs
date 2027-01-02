const clean=value=>String(value??"").trim();
const normalized=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const emailNormalized=value=>clean(value).toLowerCase();
const fail=(message,status=403,code="PAYMENT_SHEET_AUTHORISER_FORBIDDEN")=>Object.assign(new Error(message),{status,code});
const date=value=>{if(value===null||value===undefined||value==="")return null;const parsed=new Date(value);return Number.isFinite(parsed.getTime())?parsed:null;};
const endDate=value=>{const raw=clean(value);if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return new Date(raw+"T23:59:59.999Z");return date(value);};
function activeEmployee(row){
 const statuses=[row?.status,row?.employmentStatus,row?.registrationStatus].filter(value=>value!==null&&value!==undefined&&clean(value)!=="").map(value=>clean(value).toLowerCase());
 return statuses.some(value=>["active","activated","registered"].includes(value))&&!statuses.some(value=>["inactive","suspended","former","terminated","archived"].includes(value));
}
function currentAppointments(row,now){
 const rows=Array.isArray(row?.appointments)?row.appointments:[];
 const direct=row?.currentAppointment&&typeof row.currentAppointment==="object"?[row.currentAppointment]:[];
 const candidates=direct.length?direct:rows.length?rows:[row];
 return candidates.filter(appointment=>{
  if(appointment?.current===false||row?.appointmentCurrent===false)return false;
  const start=date(appointment?.effectiveFrom||appointment?.startDate||row?.appointmentStartDate||row?.startDate);
  const end=endDate(appointment?.effectiveTo||appointment?.endDate||row?.appointmentEndDate||row?.endDate);
  return Boolean(start)&&start<=now&&(!end||end>=now);
 });
}
function appointmentTitle(appointment,row){return clean(appointment?.title||appointment?.position||appointment?.designation||appointment?.institutionalDesignation||row?.role||row?.position);}
function rowUid(row){return clean(row?.uid||row?.employeeUid||row?.id);}
function hasFirebaseUid(row,uid){const expected=clean(uid);return Boolean(expected)&&[row?.uid,row?.authUid,row?.userUid,row?.firebaseUid,row?.id].some(value=>clean(value)===expected);}
function hasAdministratorUid(row,uid){const expected=clean(uid);return Boolean(expected)&&[row?.administratorUid,row?.adminUid,row?.linkedAdministratorUid].some(value=>clean(value)===expected);}
function hasExplicitAccountLink(row){return [row?.authUid,row?.userUid,row?.firebaseUid,row?.administratorUid,row?.adminUid,row?.linkedAdministratorUid].some(value=>Boolean(clean(value)));}
function accountUid(row,{allowAdministratorLink=false}={}){const legacyUid=row?.pcuUid&&clean(row.uid)===clean(row.pcuUid)?"":row?.uid;return clean(row?.authUid||row?.userUid||row?.firebaseUid||(allowAdministratorLink?(row?.administratorUid||row?.adminUid||row?.linkedAdministratorUid):"")||legacyUid);}
function employeeEmails(row){
 return [...new Set(["email","workEmail","primaryEmail","officialEmail","institutionalEmail","contactEmail","emailAddress"].map(key=>emailNormalized(row?.[key])).filter(value=>/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)))];
}
function unwrap(raw,convert){const value=convert(raw);if(!value||typeof value!=="object")return null;const documentId=String(raw?.name||"").split("/").pop()||"";return {...value,id:clean(value.id)||documentId,uid:rowUid(value)||documentId};}
function validDelegation(grant,{uid,edUid,appointment,now}){
 const status=clean(grant?.status).toUpperCase(),type=clean(grant?.grantType||"APPROVER").toUpperCase(),portal=clean(grant?.portal).toUpperCase();
 const documentTypes=Array.isArray(grant?.docTypes)?grant.docTypes.map(value=>clean(value).toUpperCase()):[];
 const from=date(grant?.effectiveFrom||grant?.effectiveFromAt),to=endDate(grant?.effectiveTo||grant?.effectiveToAt);
 const grantedAppointment=normalized(grant?.appointmentTitle),currentAppointment=normalized(appointment);
 return String(grant?.employeeUid||"")===uid&&String(grant?.edUid||"")===edUid&&type==="APPROVER"
  &&["ACTIVE","APPROVED"].includes(status)&&grant?.revoked!==true&&!grant?.revokedAt&&!grant?.endedAt&&!grant?.revokedByUid
  &&["FINANCE","BOTH"].includes(portal)&&(documentTypes.includes("*")||documentTypes.includes("PAYMENT_SHEET"))
  &&(!grantedAppointment||grantedAppointment===currentAppointment)&&currentAppointment!=="boardsecretary"
  &&Boolean(from)&&from<=now&&(!to||to>=now);
}
function isExecutiveDirectorPositionConfig(row){
 return clean(row?.positionId)==="executive-director"&&clean(row?.positionIdentityKey)==="PCU_POSITION_UID"
  &&clean(row?.uidLifecycle)==="PERMANENT"&&clean(row?.identityPurpose)==="ORGANISATION_SYSTEM_OWNER"
  &&clean(row?.ownerIdentityDesignation)==="EXECUTIVE_DIRECTOR"&&Boolean(clean(row?.positionUid));
}
function executiveDirectorCurrentAppointment(row,executiveDirectorPosition,at){
 if(!executiveDirectorPosition||!isExecutiveDirectorPositionConfig(executiveDirectorPosition))return false;
 const rows=Array.isArray(row?.appointments)?row.appointments:[];
 const direct=row?.currentAppointment&&typeof row.currentAppointment==="object"?[row.currentAppointment]:[];
 const candidates=direct.length?direct:rows;
 return candidates.some(appointment=>{
  if(appointment?.current!==true||row?.appointmentCurrent===false)return false;
  if(normalized(appointmentTitle(appointment,row))!=="executivedirector")return false;
  const positionUid=clean(appointment?.positionUid||row?.positionUid);
  if(positionUid!==clean(executiveDirectorPosition.positionUid))return false;
  const start=date(appointment?.effectiveFrom||appointment?.startDate||row?.appointmentStartDate||row?.startDate);
  const end=endDate(appointment?.effectiveTo||appointment?.endDate||row?.appointmentEndDate||row?.endDate);
  return (!start||start<=at)&&(!end||end>=at);
 });
}
function isExecutiveDirectorOfficeHolder(row,executiveDirectorPosition,at){
 return activeEmployee(row)&&executiveDirectorCurrentAppointment(row,executiveDirectorPosition,at);
}
function makeRegisterReader({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now}){
 return async()=>{
  const at=now(),token=await getFirestoreAdminAccessToken();
  const [a,b,c,executiveDirectorPositionRaw]=await Promise.all([
   getFirestoreDocumentsByField("employees","status","Active",token,500),
   getFirestoreDocumentsByField("employees","employmentStatus","Active",token,500),
   getFirestoreDocumentsByField("employees","registrationStatus","Activated",token,500),
   getFirestoreDocument("pcuTenants/irpa/jobDescriptions/jd-executive-director",token)
  ]);
  const employees=[...new Map([...a,...b,...c].map(raw=>unwrap(raw,firestoreDocumentToPlain))
   .filter(row=>row&&row.uid&&!row.fixture&&String(row.recordOrigin||"PRODUCTION").toUpperCase()!=="TRIAL"&&row.trialData!==true&&row.isTrial!==true)
   .map(row=>[String(row.uid),row])).values()];
  const executiveDirectorPositionValue=unwrap(executiveDirectorPositionRaw,firestoreDocumentToPlain);
  const executiveDirectorPositions=executiveDirectorPositionValue&&isExecutiveDirectorPositionConfig(executiveDirectorPositionValue)?[executiveDirectorPositionValue]:[];
  const executiveDirectorPosition=executiveDirectorPositions.length===1?executiveDirectorPositions[0]:null;
  const currentEmployees=employees.filter(row=>activeEmployee(row)&&(currentAppointments(row,at).length>0||executiveDirectorCurrentAppointment(row,executiveDirectorPosition,at)));
  return {at,token,currentEmployees,executiveDirectorPosition,executiveDirectorPositionCount:executiveDirectorPositions.length};
 };
}
function createGrantLookup({getFirestoreDocumentsByField,firestoreDocumentToPlain}){
 return async(uid,edUid,employee,at,token)=>{
  const docs=await getFirestoreDocumentsByField("approverDelegations","employeeUid",uid,token,500);
  const appointment=currentAppointments(employee,at).map(item=>appointmentTitle(item,employee)).find(Boolean)||"";
  const grants=docs.map(raw=>{const value=unwrap(raw,firestoreDocumentToPlain)||{};return {...value,id:String(raw?.name||"").split("/").pop()||String(value.id||"")};})
   .filter(grant=>validDelegation(grant,{uid,edUid,appointment,now:at}));
  return {grants,appointment};
 };
}
/** Resolve an authenticated approver against the current ED or ED-issued Payment Sheet delegation. */
export function createPaymentSheetAuthoriserResolver({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,verifyExecutiveDirector,now=()=>new Date()}={}){
 if(typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocument!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function")throw new Error("Payment-sheet authoriser resolution requires the Employee Register and delegation readers.");
 const read=makeRegisterReader({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now});
 const findGrants=createGrantLookup({getFirestoreDocumentsByField,firestoreDocumentToPlain});
 return async function resolvePaymentSheetAuthoriser(user){
  const uid=clean(user?.uid),email=emailNormalized(user?.email);
  if(!uid||user?.emailVerified!==true||!email)throw fail("A freshly verified account is required to authorise a Payment Sheet.",401,"PAYMENT_SHEET_AUTHORISER_IDENTITY_REQUIRED");
  const {at,token,currentEmployees,executiveDirectorPosition,executiveDirectorPositionCount}=await read(),eds=currentEmployees.filter(row=>isExecutiveDirectorOfficeHolder(row,executiveDirectorPosition,at));
  if(executiveDirectorPositionCount!==1)throw fail("The permanent Executive Director position configuration is missing or ambiguous. Reconcile the PCU Executive Director position configuration before proceeding.",503,"PAYMENT_SHEET_ED_POSITION_CONFIG_MISSING");
  if(eds.length!==1)throw fail("The permanent Executive Director position is not uniquely linked to one active current Employee Register identity. Reconcile the Executive Director identity link; no substitute authoriser will be selected.",503,"PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS");
  const ed=eds[0],edUid=rowUid(ed);
  // Employee Register record identifiers are not necessarily Firebase UIDs.
  // Resolve only explicit Firebase UID fields or an explicit admin link for the ED.
  const directActors=currentEmployees.filter(row=>hasFirebaseUid(row,uid));
  // Resolve the ED office-holder first through every authoritative account-link field.
  // A second employee/admin profile for the same Firebase account must never
  // downgrade the uniquely linked ED appointment to a delegate or ambiguity.
  const linkedEd=(hasFirebaseUid(ed,uid)||hasAdministratorUid(ed,uid))?[ed]:[];
  // A current ED appointment explicitly linked to this administrator UID is
  // the office-holder identity. Do not let a second departmental employee
  // record for the same account downgrade or make that ED identity ambiguous.
  const actorCandidates=linkedEd.length?linkedEd:
   [...new Map(directActors.map(row=>[rowUid(row),row])).values()];
  if(actorCandidates.length!==1)throw fail("The signed-in UID does not resolve to one active Employee Register appointment. Identity reconciliation is required.",403,"PAYMENT_SHEET_AUTHORISER_APPOINTMENT_REQUIRED");
  const actor=actorCandidates[0],actorEmployeeUid=rowUid(actor),isExecutiveDirector=actorEmployeeUid===edUid&&isExecutiveDirectorOfficeHolder(actor,executiveDirectorPosition,at);
  const registeredEmails=employeeEmails(actor);
  if(registeredEmails.length&&!registeredEmails.includes(email))throw fail("The authenticated email does not match the current Employee Register email for this authoriser.",403,"PAYMENT_SHEET_REGISTER_EMAIL_MISMATCH");
  if(isExecutiveDirector){
   if(typeof verifyExecutiveDirector!=="function")throw fail("Executive Director session verification is unavailable.",503,"PAYMENT_SHEET_ED_VERIFICATION_UNAVAILABLE");
   const verified=await verifyExecutiveDirector(user);
   if(verified?.verified!==true||normalized(verified.authorityRole)!=="executivedirector")throw fail("The current Executive Director office-holder must verify the active authority session.",403,"PAYMENT_SHEET_ED_AUTHORITY_REQUIRED");
   const displayName=String(actor.displayName||actor.fullName||actor.name||[actor.firstName,actor.middleName,actor.lastName].filter(Boolean).join(" ")||"").trim();
   return {uid,authoriserEmail:email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid,employeeRegisterUid:actorEmployeeUid,delegationId:null,displayName,appointmentTitle:"Executive Director",resolvedAt:at.toISOString()};
  }
  const {grants,appointment}=await findGrants(actorEmployeeUid,edUid,actor,at,token);
  if(!grants.length)throw fail("No current, approved Executive Director delegation covers Payment Sheet authorisation.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
  if(grants.length>1)throw fail("More than one current delegation covers this Payment Sheet; resolve the overlapping delegation records before proceeding.",409,"PAYMENT_SHEET_ED_DELEGATION_AMBIGUOUS");
  const grant=grants[0];
  const displayName=String(actor.displayName||actor.fullName||actor.name||[actor.firstName,actor.middleName,actor.lastName].filter(Boolean).join(" ")||"").trim();
  return {uid,authoriserEmail:email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid,employeeRegisterUid:actorEmployeeUid,delegationId:grant.id,delegationScope:{portal:grant.portal,docTypes:grant.docTypes,effectiveFrom:grant.effectiveFrom,effectiveTo:grant.effectiveTo||null},displayName,appointmentTitle:appointment,resolvedAt:at.toISOString()};
 };
}
/** Nomination check only. Final authority is re-resolved from the signed-in verified account. */
export function createPaymentSheetAuthoriserEmailResolver({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now=()=>new Date()}={}){
 if(typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocument!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function")throw new Error("Payment-sheet authoriser email resolution requires the canonical PCU position and Employee Register readers.");
 const read=makeRegisterReader({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now});
 const findGrants=createGrantLookup({getFirestoreDocumentsByField,firestoreDocumentToPlain});
 return async function resolvePaymentSheetAuthoriserEmail(emailValue){
  const email=emailNormalized(emailValue);
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||email.length>254)return {authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_INVALID"};
  const {at,token,currentEmployees,executiveDirectorPosition,executiveDirectorPositionCount}=await read(),eds=currentEmployees.filter(row=>isExecutiveDirectorOfficeHolder(row,executiveDirectorPosition,at));
  if(executiveDirectorPositionCount!==1)return {authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_FOUNDER_CONFIG_MISSING"};
  if(eds.length!==1)return {authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS"};
  const ed=eds[0],edUid=rowUid(ed),matches=currentEmployees.filter(row=>employeeEmails(row).includes(email));
  // Email is only a nomination hint, never final authentication. If the same
  // registered email appears on an ED and another profile, retain the ED
  // office-holder candidate; the signed-in account is independently rechecked.
  const edEmailMatches=employeeEmails(ed).includes(email);
  if(!edEmailMatches&&matches.length!==1)return {authorised:false,status:"NO_AUTHORISER",reasonCode:matches.length?"PAYMENT_SHEET_AUTHORISER_EMAIL_AMBIGUOUS":"PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED"};
  const employee=edEmailMatches?ed:matches[0],employeeUid=rowUid(employee),isExecutiveDirector=employeeUid===edUid;
  const uid=accountUid(employee,{allowAdministratorLink:isExecutiveDirector});
  if(!uid)return {authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_UID_UNLINKED"};
  if(isExecutiveDirector)return {authorised:true,status:"ASSIGNED",uid,email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid,employeeRegisterUid:employeeUid,delegationId:null};
  if(!hasExplicitAccountLink(ed))return {authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_IDENTITY_UNLINKED"};
  const {grants,appointment}=await findGrants(employeeUid,edUid,employee,at,token);
  if(grants.length!==1)return {authorised:false,status:"NO_AUTHORISER",reasonCode:grants.length?"PAYMENT_SHEET_ED_DELEGATION_AMBIGUOUS":"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"};
  const grant=grants[0];
  return {authorised:true,status:"ASSIGNED",uid,email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid,employeeRegisterUid:employeeUid,delegationId:grant.id,appointmentTitle:appointment};
 };
}
/** Resolve the currently assigned authoriser by immutable register UID for a bearer-link decision.
 * This intentionally does not authenticate an account or trust an email supplied by the browser.
 * The UID is loaded from the Payment Sheet assignment and rechecked against current register/delegation data.
 */
export function createPaymentSheetAuthoriserUidResolver({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now=()=>new Date()}={}){
 if(typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocument!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function")throw new Error("Payment-sheet authoriser UID resolution requires the canonical PCU position and Employee Register readers.");
 const read=makeRegisterReader({getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now});
 const findGrants=createGrantLookup({getFirestoreDocumentsByField,firestoreDocumentToPlain});
 return async function resolvePaymentSheetAuthoriserUid(uidValue){
  const uid=clean(uidValue);
  if(!uid)throw fail("The assigned authoriser UID is missing.",403,"PAYMENT_SHEET_AUTHORISER_UID_REQUIRED");
  const {at,token,currentEmployees,executiveDirectorPosition,executiveDirectorPositionCount}=await read(),eds=currentEmployees.filter(row=>isExecutiveDirectorOfficeHolder(row,executiveDirectorPosition,at));
  if(executiveDirectorPositionCount!==1)throw fail("The permanent Executive Director position configuration is missing or ambiguous. Reconcile the PCU Executive Director position configuration before proceeding.",503,"PAYMENT_SHEET_ED_FOUNDER_CONFIG_MISSING");
  if(eds.length!==1)throw fail("The permanent Executive Director position is not uniquely linked to one active current Employee Register identity. Reconcile the Executive Director identity link; no substitute authoriser will be selected.",503,"PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS");
  const ed=eds[0],edUid=rowUid(ed);
  const directActors=currentEmployees.filter(row=>hasFirebaseUid(row,uid));
  // The current ED's authoritative account link takes precedence over any
  // additional employee profile sharing the same authenticated UID.
  const linkedEd=(hasFirebaseUid(ed,uid)||hasAdministratorUid(ed,uid))?[ed]:[];
  // A current ED appointment explicitly linked to this administrator UID is
  // the office-holder identity. Do not let a second departmental employee
  // record for the same account downgrade or make that ED identity ambiguous.
  const actorCandidates=linkedEd.length?linkedEd:
   [...new Map(directActors.map(row=>[rowUid(row),row])).values()];
  if(actorCandidates.length!==1)throw fail("The assigned authoriser no longer resolves to one active Employee Register appointment.",403,"PAYMENT_SHEET_AUTHORISER_APPOINTMENT_REQUIRED");
  const actor=actorCandidates[0],employeeUid=rowUid(actor),isExecutiveDirector=employeeUid===edUid;
  const email=employeeEmails(actor)[0]||"";
  if(isExecutiveDirector)return {uid,authoriserEmail:email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid,employeeRegisterUid:employeeUid,delegationId:null,appointmentTitle:"Executive Director",resolvedAt:at.toISOString()};
  if(!hasExplicitAccountLink(ed))throw fail("The current ED Employee Register identity has no authoritative account link. Reconcile the ED identity before any delegated Payment Sheet authorisation.",403,"PAYMENT_SHEET_ED_IDENTITY_UNLINKED");
  const {grants,appointment}=await findGrants(employeeUid,edUid,actor,at,token);
  if(!grants.length)throw fail("The assigned UID no longer has a current, approved Executive Director delegation for Payment Sheet authorisation.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
  if(grants.length>1)throw fail("More than one current delegation covers this Payment Sheet; resolve the overlapping delegation records before proceeding.",409,"PAYMENT_SHEET_ED_DELEGATION_AMBIGUOUS");
  const grant=grants[0];
  return {uid,authoriserEmail:email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid,employeeRegisterUid:employeeUid,delegationId:grant.id,delegationScope:{portal:grant.portal,docTypes:grant.docTypes,effectiveFrom:grant.effectiveFrom,effectiveTo:grant.effectiveTo||null},appointmentTitle:appointment,resolvedAt:at.toISOString()};
 };
}
