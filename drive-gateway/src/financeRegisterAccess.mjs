import { gatewayAuthorityCandidates, normalizeGatewayAuthority } from "./signatureAuthority.mjs";
export const FINANCE_REGISTER_ROLES=Object.freeze([
 "Finance Personnel","Finance Person","Finance","Finance Department","Finance Team",
 "Finance Manager","Finance Officer","Finance Assistant","Finance Administrator",
 "Finance Clerk","Finance Attendant","Accountant","Accounts Officer","Accounts Assistant",
 "Treasurer","Director Finance & Administration","Director of Finance and Administration",
 "Director Finance and Administration","Director of Finance & Administration"
]);
export function hasFinanceRegisterRole(...records){
 const appointmentValues=record=>{
  const rows=[record?.currentAppointment,...(Array.isArray(record?.appointments)?record.appointments:[])].filter(Boolean);
  return rows.flatMap(item=>[item?.title,item?.position,item?.designation,item?.institutionalDesignation]).filter(Boolean);
 };
 return records.filter(Boolean).some(record=>{
  const candidates=[...gatewayAuthorityCandidates(record),...appointmentValues(record)];
  return candidates.some(candidate=>FINANCE_REGISTER_ROLES.some(role=>normalizeGatewayAuthority(role)===normalizeGatewayAuthority(candidate)));
 });
}
