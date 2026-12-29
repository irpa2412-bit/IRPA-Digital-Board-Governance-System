"use strict";
const fs=require("node:fs");
const reportPath="reports/verified-member-account-audit.json";
const report=JSON.parse(fs.readFileSync(reportPath,"utf8"));
const all=[...(report.verifiedAccounts||[]),...(report.notVerifiedAccounts||[]).filter(x=>x.recordType==="account")];
const byUid=new Map();
for(const row of all){
  const uid=String(row.uidTrail?.authUid||"");
  if(!uid)throw new Error("AUTH_ACCOUNT_ROW_MISSING_UID");
  if(byUid.has(uid))throw new Error("DUPLICATE_AUTH_UID_IN_AUDIT_REPORT");
  byUid.set(uid,row);
}
const accounts=[...byUid.entries()].sort(([a],[b])=>a.localeCompare(b));
if(accounts.length!==Number(report.scannedCounts?.authUsers))throw new Error("ACCOUNT_ROW_COUNT_DOES_NOT_MATCH_AUTH_USER_COUNT");
function maskEmail(value){
  const s=String(value||"");
  const at=s.lastIndexOf("@");
  if(at<1)return "(email unavailable)";
  const local=s.slice(0,at),domain=s.slice(at+1);
  const masked=local.length===1?local[0]+"***":local.slice(0,1)+"***"+local.slice(-1);
  return masked+"@"+domain;
}
function created(row){
  const raw=row.firebase?.creationTime;
  if(!raw)return "unavailable";
  const d=new Date(raw);
  return Number.isNaN(d.getTime())?"unavailable":d.toISOString().slice(0,10);
}
function role(row){
  const roles=[...new Set((row.linkedRecords||[]).map(x=>String(x.role||"").trim()).filter(Boolean))];
  if(roles.length===1)return roles[0];
  if(roles.length>1)return "Multiple: "+roles.join("; ");
  return String(row.role||"No role recorded");
}
const lines=[
  "## IRPA account recovery — Mode 1 (LOOK ONLY)",
  "",
  "No account or Firestore data was changed. No invitations were sent.",
  "",
  "| # | Masked email | UID (first 6) | Date created | Disabled | Current role | Match |",
  "|---:|---|---|---|---|---|---|"
];
accounts.forEach(([uid,row],i)=>{
  lines.push("| "+(i+1)+" | "+maskEmail(row.email)+" | "+uid.slice(0,6)+" | "+created(row)+" | "+(row.firebase?.disabled?"Yes":"No")+" | "+role(row).replace(/\|/g,"\\|")+" | "+(row.classification==="VERIFIED"?"VERIFIED":"NOT VERIFIED")+" |");
});
const verified=accounts.filter(([,r])=>r.classification==="VERIFIED").length;
const notVerified=accounts.length-verified;
lines.push("", "**Unique Firebase accounts:** "+accounts.length+"  ");
lines.push("**VERIFIED:** "+verified+"  ");
lines.push("**NOT VERIFIED:** "+notVerified+"  ");
lines.push("**Changes:** 0");
fs.writeFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\n")+"\n");
console.log("MODE_1_ACCOUNT_SUMMARY_WRITTEN="+accounts.length);
