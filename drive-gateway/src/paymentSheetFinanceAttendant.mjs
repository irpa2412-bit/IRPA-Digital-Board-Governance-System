const ACTIVE_STATUSES=new Set(["active","activated","registered"]);
const INACTIVE_STATUSES=new Set(["inactive","suspended","former","terminated","archived","rejected"]);
const FINANCE_ROLE_EXACT=new Set(["directorfinanceadministration","directorfinanceandadministration","directoroffinanceadministration","directoroffinanceandadministration","dfa"]);
const roleKey=value=>String(value||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");

export function paymentSheetFinanceRoleValues(record,nowMs=Date.now()){
 const hasCurrentAppointment=Boolean(record?.currentAppointment&&typeof record.currentAppointment==="object");
 const appointmentIsCurrent=appointment=>{
  if(!appointment||typeof appointment!=="object"||appointment.current===false)return false;
  const from=appointment.effectiveFrom||appointment.startDate||appointment.appointedAt||appointment.createdAt;
  const to=appointment.effectiveTo||appointment.endDate||appointment.expiresAt;
  const start=from?Date.parse(from):NaN,end=to?Date.parse(to):NaN;
  return (!Number.isFinite(start)||start<=nowMs)&&(!Number.isFinite(end)||end>=nowMs);
 };
 const directCurrent=!hasCurrentAppointment||appointmentIsCurrent(record.currentAppointment);
 const roles=directCurrent?[record?.role,record?.title,record?.position,record?.departmentalRole]:[];
 if(hasCurrentAppointment&&directCurrent)roles.push(record.currentAppointment.title,record.currentAppointment.position,record.currentAppointment.designation);
 for(const appointment of Array.isArray(record?.appointments)?record.appointments:[])if(appointment?.current!==false&&appointmentIsCurrent(appointment))roles.push(appointment?.title,appointment?.position,appointment?.designation);
 if(directCurrent)for(const value of [record?.roles,record?.assignedRoles,record?.selectedRoles])if(Array.isArray(value))roles.push(...value);
 return [...new Set(roles.map(value=>String(value||"").trim()).filter(Boolean))];
}
export function getPaymentSheetFinanceRole(record,nowMs=Date.now()){
 return paymentSheetFinanceRoleValues(record,nowMs).find(value=>{
  const key=roleKey(value);
  return key.startsWith("finance")||key.startsWith("account")||FINANCE_ROLE_EXACT.has(key);
 })||null;
}
export function isActivePaymentSheetFinanceRegisterRecord(record,collection,nowMs=Date.now()){
 const statuses=[record?.status,record?.employmentStatus,record?.registrationStatus].filter(value=>value!==null&&value!==undefined&&String(value).trim()!=="").map(value=>String(value).trim().toLowerCase());
 if(statuses.some(value=>INACTIVE_STATUSES.has(value)))return false;
 const active=statuses.some(value=>ACTIVE_STATUSES.has(value))||(collection==="members"&&record?.accountActivated===true);
 return active&&record?.accountActivated!==false&&Boolean(getPaymentSheetFinanceRole(record,nowMs));
}
const displayName=(record,uid)=>String(record?.displayName||record?.fullName||record?.name||[record?.firstName,record?.middleName,record?.lastName].filter(Boolean).join(" ")||uid).trim();
const engagementType=record=>String(record?.engagementType||record?.personnelType||record?.engagementStatus||"").trim()||null;

export function createPaymentSheetFinanceAttendantResolver({env,getFirestoreAdminAccessToken,getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain,now=()=>new Date()}={}){
 if(!env||typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocument!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function")throw new Error("Finance attendant resolution requires active Employee Register and Member Register readers.");
 return async uidValue=>{
  const uid=String(uidValue||"").trim();if(!uid)return null;
  const token=await getFirestoreAdminAccessToken(env),records=[],at=now().getTime();
  for(const collection of ["employees","members"]){
   const byId=await getFirestoreDocument(env,collection+"/"+uid,token);
   const byUid=await getFirestoreDocumentsByField(env,collection,"uid",uid,token,5);
   for(const raw of [byId,...byUid]){
    if(!raw?.fields)continue;
    const id=String(raw.name||"").split("/").pop()||uid,record=firestoreDocumentToPlain(raw)||{};
    if(String(record.uid||id)!==uid||!isActivePaymentSheetFinanceRegisterRecord(record,collection,at))continue;
    records.push({uid,sourceCollection:collection,sourceRecordId:id,displayName:displayName(record,uid),role:getPaymentSheetFinanceRole(record,at),email:String(record.email||record.emailAddress||"").trim().toLowerCase(),engagementType:engagementType(record)});
   }
  }
  const unique=[...new Map(records.map(item=>[item.sourceCollection+":"+item.sourceRecordId,item])).values()];
  if(!unique.length)return null;
  const chosen=unique.find(item=>item.sourceCollection==="employees")||unique[0];
  return chosen;
 };
}
export function createPaymentSheetFinanceAttendantLister({env,getFirestoreAdminAccessToken,getFirestoreDocumentsByField,firestoreDocumentToPlain,now=()=>new Date()}={}){
 if(!env||typeof getFirestoreAdminAccessToken!=="function"||typeof getFirestoreDocumentsByField!=="function"||typeof firestoreDocumentToPlain!=="function")throw new Error("Finance attendant listing requires active Employee Register and Member Register readers.");
 return async()=>{
  const token=await getFirestoreAdminAccessToken(env),at=now().getTime();
  const queries=[
   ["employees","status","Active"],["employees","status","Activated"],["employees","employmentStatus","Active"],
   ["employees","registrationStatus","Activated"],["employees","accountActivated",true],
   ["members","status","Active"],["members","status","Activated"],["members","registrationStatus","Activated"],
   ["members","accountActivated",true]
  ];
  const documents=await Promise.all(queries.map(([collection,field,value])=>getFirestoreDocumentsByField(env,collection,field,value,token,250)));
  const byId=new Map();
  for(let i=0;i<queries.length;i++){
   const [collection]=queries[i];
   for(const raw of documents[i]||[]){
    if(!raw?.fields)continue;
    const id=String(raw.name||"").split("/").pop(),record=firestoreDocumentToPlain(raw)||{},uid=String(record.uid||id).trim();
    if(!uid||uid!==id||!isActivePaymentSheetFinanceRegisterRecord(record,collection,at)||byId.has(uid))continue;
    byId.set(uid,{uid,sourceCollection:collection,sourceRecordId:id,displayName:displayName(record,uid),role:getPaymentSheetFinanceRole(record,at),engagementType:engagementType(record)});
   }
  }
  return [...byId.values()].sort((a,b)=>a.displayName.localeCompare(b.displayName));
 };
}
