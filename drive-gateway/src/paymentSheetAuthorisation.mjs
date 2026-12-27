const clean=value=>String(value??"").trim();
const normalized=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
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
function appointmentTitle(appointment,row){
 return clean(appointment?.title||appointment?.position||appointment?.designation||appointment?.institutionalDesignation||row?.role||row?.position);
}
function rowUid(row){
 return clean(row?.uid||row?.employeeUid||row?.id);
}
function unwrap(raw,convert){
 const value=convert(raw);
 if(!value||typeof value!=="object")return null;
 return {...value,uid:rowUid(value)||String(raw?.name||"").split("/").pop()};
}
function validDelegation(grant,{uid,edUid,appointment,now}){
 const status=clean(grant?.status).toUpperCase();
 const type=clean(grant?.grantType||"APPROVER").toUpperCase();
 const portal=clean(grant?.portal).toUpperCase();
 const documentTypes=Array.isArray(grant?.docTypes)?grant.docTypes.map(value=>clean(value).toUpperCase()):[];
 const from=date(grant?.effectiveFrom||grant?.effectiveFromAt),to=endDate(grant?.effectiveTo||grant?.effectiveToAt);
 const grantedAppointment=normalized(grant?.appointmentTitle);
 const currentAppointment=normalized(appointment);
 const boardSecretaryOnly=currentAppointment==="boardsecretary";
 return String(grant?.employeeUid||"")===uid
  &&String(grant?.edUid||"")===edUid
  &&type==="APPROVER"
  &&["ACTIVE","APPROVED"].includes(status)
  &&grant?.revoked!==true&&!grant?.revokedAt&&!grant?.endedAt&&!grant?.revokedByUid
  &&["FINANCE","BOTH"].includes(portal)
  &&(documentTypes.includes("*")||documentTypes.includes("PAYMENT_SHEET"))
  &&(!grantedAppointment||grantedAppointment===currentAppointment)
  &&!boardSecretaryOnly
  &&Boolean(from)&&from<=now&&(!to||to>=now);
}

/**
 * Resolves the current Executive Director or a current ED-issued delegate from
 * Employee Register and approverDelegations at decision time. Delegate job
 * titles are deliberately not used as an eligibility filter: the approved
 * delegation record is the authority source.
 */
export function createPaymentSheetAuthoriserResolver({
 getFirestoreAdminAccessToken,
 getFirestoreDocumentsByField,
 firestoreDocumentToPlain,
 verifyExecutiveDirector,
 now=()=>new Date()
}={}){
 if(typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function"){
  throw new Error("Payment-sheet authoriser resolution requires the Employee Register and delegation readers.");
 }
 return async function resolvePaymentSheetAuthoriser(user){
  const uid=clean(user?.uid);
  if(!uid||user?.emailVerified!==true)throw fail("A freshly verified account is required to authorise a confidential Payment Sheet.",401,"PAYMENT_SHEET_AUTHORISER_IDENTITY_REQUIRED");
  const at=now(),token=await getFirestoreAdminAccessToken();
  const [activeRows,employmentRows,registrationRows]=await Promise.all([
   getFirestoreDocumentsByField("employees","status","Active",token,500),
   getFirestoreDocumentsByField("employees","employmentStatus","Active",token,500),
   getFirestoreDocumentsByField("employees","registrationStatus","Activated",token,500)
  ]);
  const employees=[...new Map([...activeRows,...employmentRows,...registrationRows]
   .map(raw=>unwrap(raw,firestoreDocumentToPlain))
   .filter(row=>row&&row.uid&&!row.fixture&&String(row.recordOrigin||"PRODUCTION").toUpperCase()!=="TRIAL"&&row.trialData!==true&&row.isTrial!==true)
   .map(row=>[String(row.uid),row])).values()];
  const currentEmployees=employees.filter(row=>activeEmployee(row)&&currentAppointments(row,at).length>0);
  const eds=currentEmployees.filter(row=>currentAppointments(row,at).some(appointment=>normalized(appointmentTitle(appointment,row))==="executivedirector"));
  if(eds.length!==1)throw fail("A single current Executive Director appointment could not be verified; authorisation is blocked.",503,"PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS");
  const ed=eds[0],edUid=String(ed.uid);
  const actor=currentEmployees.find(row=>String(row.uid)===uid);
  if(!actor)throw fail("The authoriser does not have an active current Employee Register appointment.",403,"PAYMENT_SHEET_AUTHORISER_APPOINTMENT_REQUIRED");
  if(uid===edUid){
   if(typeof verifyExecutiveDirector!=="function")throw fail("Executive Director session verification is unavailable.",503,"PAYMENT_SHEET_ED_VERIFICATION_UNAVAILABLE");
   const verified=await verifyExecutiveDirector(user);
   if(verified?.verified!==true||normalized(verified.authorityRole)!=="executivedirector")throw fail("The current Executive Director office-holder must verify the active authority session.",403,"PAYMENT_SHEET_ED_AUTHORITY_REQUIRED");
   return {uid,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid,delegationId:null,appointmentTitle:"Executive Director",resolvedAt:at.toISOString()};
  }
  const delegationRows=await getFirestoreDocumentsByField("approverDelegations","employeeUid",uid,token,500);
  const currentAppointment=currentAppointments(actor,at).map(item=>appointmentTitle(item,actor)).find(Boolean)||"";
  const grants=delegationRows.map(raw=>{
   const value=unwrap(raw,firestoreDocumentToPlain)||{};
   return {...value,id:String(raw?.name||"").split("/").pop()||String(value.id||"")};
  }).filter(grant=>validDelegation(grant,{uid,edUid,now:at}));
  if(!grants.length)throw fail("No current, approved Executive Director delegation covers confidential Payment Sheet authorisation.",403,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
  if(grants.length>1)throw fail("More than one current delegation covers this Payment Sheet; resolve the overlapping delegation records before proceeding.",409,"PAYMENT_SHEET_ED_DELEGATION_AMBIGUOUS");
  const grant=grants[0];
  return {
   uid,
   authorityRole:"ED Delegate",
   capacity:"DELEGATE",
   edUid,
   delegationId:grant.id,
   delegationScope:{portal:grant.portal,docTypes:grant.docTypes,effectiveFrom:grant.effectiveFrom,effectiveTo:grant.effectiveTo||null},
   appointmentTitle:appointmentTitle(currentAppointments(actor,at)[0],actor),
   resolvedAt:at.toISOString()
  };
 };
}
