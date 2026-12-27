import { gatewayAuthorityCandidates, normalizeGatewayAuthority } from "./signatureAuthority.mjs";
export const FINANCE_REGISTER_ROLES=Object.freeze([
 "Finance Personnel","Finance Person","Finance","Finance Department","Finance Team",
 "Finance Manager","Finance Officer","Finance Assistant","Finance Administrator","Finance Accountant",
 "Finance Clerk","Finance Attendant","Accountant","Accounts Officer","Accounts Assistant",
 "Treasurer","Director Finance & Administration","Director of Finance and Administration",
 "Director Finance and Administration","Director of Finance & Administration"
]);
function activeFinanceAssignment(item){
 if(!item||typeof item!=="object")return true;
 const status=String(item.status||item.assignmentStatus||item.state||"").trim().toLowerCase();
 const allowed=new Set(["active","activated","current","approved","assigned","effective","appointed"]);
 if(status&&!allowed.has(status))return false;
 if(item.active===false||item.isActive===false||item.current===false||item.revoked===true||item.isRevoked===true)return false;
 const startsAt=item.effectiveFrom||item.startDate||item.validFrom;
 const endsAt=item.effectiveTo||item.endDate||item.validUntil||item.expiresAt;
 if(startsAt&&Number.isFinite(Date.parse(startsAt))&&Date.parse(startsAt)>Date.now())return false;
 if(endsAt&&Number.isFinite(Date.parse(endsAt))&&Date.parse(endsAt)<Date.now())return false;
 return true;
}
export function hasFinanceRegisterRole(...records){
 const appointmentValues=record=>{
  const rows=[record?.currentAppointment,...(Array.isArray(record?.appointments)?record.appointments:[])].filter(activeFinanceAssignment);
  return rows.flatMap(item=>[item?.title,item?.position,item?.designation,item?.institutionalDesignation]).filter(Boolean);
 };
 return records.filter(Boolean).some(record=>{
  const roleAssignments=Array.isArray(record.roleAssignments)?record.roleAssignments.filter(activeFinanceAssignment):record.roleAssignments;
  const candidates=[...gatewayAuthorityCandidates({...record,roleAssignments}),...appointmentValues(record)];
  return candidates.some(candidate=>FINANCE_REGISTER_ROLES.some(role=>normalizeGatewayAuthority(role)===normalizeGatewayAuthority(candidate)));
 });
}
