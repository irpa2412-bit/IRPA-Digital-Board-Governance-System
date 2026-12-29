export function evaluateSecurityViolations(currentViolations,baseline){
 if(!Array.isArray(currentViolations))throw new TypeError("currentViolations must be an array");
 if(!baseline||baseline.version!==1||!Array.isArray(baseline.knownViolations))throw new TypeError("security violation baseline version 1 is required");
 const ids=new Set();
 for(const item of baseline.knownViolations){
  if(!item||typeof item.id!=="string"||!item.id.trim())throw new TypeError("every baseline violation requires a stable non-empty id");
  if(ids.has(item.id))throw new TypeError("duplicate security violation baseline id: "+item.id);
  ids.add(item.id);
 }
 const current=new Map();
 for(const item of currentViolations){
  if(!item||typeof item.id!=="string"||!item.id.trim())throw new TypeError("every current security violation requires a stable non-empty id");
  if(current.has(item.id))throw new TypeError("duplicate current security violation id: "+item.id);
  current.set(item.id,item);
 }
 const existing=[],newViolations=[],resolved=[];
 for(const [id,item] of current){
  const known=baseline.knownViolations.find(entry=>entry.id===id);
  if(known)existing.push({...item,baseline:known,status:"EXISTING_REPORT_ONLY"});
  else newViolations.push({...item,status:"NEW_BLOCKING"});
 }
 for(const item of baseline.knownViolations)if(!current.has(item.id))resolved.push({...item,status:"RESOLVED"});
 return {ok:newViolations.length===0,existing,newViolations,resolved};
}

export function formatSecurityViolationReport(result){
 const lines=["IRPA SECURITY VIOLATION BASELINE","Existing violations (report-only): "+result.existing.length,"New violations (blocking): "+result.newViolations.length,"Resolved baseline violations: "+result.resolved.length];
 for(const item of result.existing)lines.push("REPORT-ONLY "+item.id+": "+String(item.description||item.message||"Existing violation"));
 for(const item of result.resolved)lines.push("RESOLVED "+item.id+": "+String(item.description||"Previously recorded violation"));
 for(const item of result.newViolations)lines.push("BLOCKING "+item.id+": "+String(item.description||item.message||"New violation"));
 return lines.join("\n");
}
