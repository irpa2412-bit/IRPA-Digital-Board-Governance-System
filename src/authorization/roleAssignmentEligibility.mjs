const clean=value=>String(value??"").trim();
export function getActiveRoleAssignmentEntries(record,date=new Date().toISOString().slice(0,10)){
 const entries=Array.isArray(record?.assignedRoleEntries)?record.assignedRoleEntries:[];
 return entries.filter(entry=>entry?.status==="ACTIVE"&&clean(entry.effectiveFrom)<=date&&(!clean(entry.reviewBy)||clean(entry.reviewBy)>=date));
}
export function hasActiveAssignedRole(record,roleTitles,date=new Date().toISOString().slice(0,10)){
 const allowed=new Set((Array.isArray(roleTitles)?roleTitles:[roleTitles]).map(clean).filter(Boolean));
 return getActiveRoleAssignmentEntries(record,date).some(entry=>allowed.has(clean(entry.roleTitle)));
}
export function hasActiveAssignmentId(record,assignmentId,roleTitles,date=new Date().toISOString().slice(0,10)){
 if(!clean(assignmentId))return false;
 const allowed=new Set((Array.isArray(roleTitles)?roleTitles:[roleTitles]).map(clean).filter(Boolean));
 return getActiveRoleAssignmentEntries(record,date).some(entry=>entry.assignmentId===assignmentId&&allowed.has(clean(entry.roleTitle)));
}
