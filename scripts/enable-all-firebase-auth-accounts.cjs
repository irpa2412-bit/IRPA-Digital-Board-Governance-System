"use strict";
const fs=require("node:fs"),path=require("node:path"),{createRequire}=require("node:module");
const req=createRequire(path.resolve(process.cwd(),"functions/package.json"));
const {initializeApp,applicationDefault}=req("firebase-admin/app");
const {getAuth}=req("firebase-admin/auth");
const PROJECT="irpa-digital-board-governance",EXPECTED=Number(process.env.IRPA_EXPECTED_AUTH_ACCOUNT_COUNT||"31");
function mask(s){const x=String(s||""),i=x.lastIndexOf("@");if(i<1)return "(email unavailable)";const a=x.slice(0,i),d=x.slice(i+1);return (a.length<2?a[0]+"***":a[0]+"***"+a.slice(-1))+"@"+d;}
(async()=>{
 if(process.env.GOOGLE_CLOUD_PROJECT!==PROJECT)throw Error("PRODUCTION_PROJECT_MISMATCH");
 const c=JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,"utf8"));
 if(c.type!=="external_account"||!String(c.service_account_impersonation_url||"").includes("irpa-member-recovery@"+PROJECT+".iam.gserviceaccount.com"))throw Error("DEDICATED_SERVICE_ACCOUNT_MISMATCH");
 initializeApp({credential:applicationDefault(),projectId:PROJECT});
 const auth=getAuth();let users=[],token;
 do{const page=await auth.listUsers(1000,token);users.push(...page.users);token=page.pageToken;}while(token);
 const unique=new Map(users.map(u=>[u.uid,u]));
 if(unique.size!==EXPECTED||users.length!==EXPECTED)throw Error("ACCOUNT_COUNT_MISMATCH: expected "+EXPECTED+", found "+users.length+" rows / "+unique.size+" unique UIDs");
 const before=[...unique.values()].map(u=>({uid:u.uid,email:u.email||"",disabled:!!u.disabled,claims:JSON.stringify(u.customClaims||{})}));
 // Only the disabled flag is changed. updateUser does not modify custom claims, UID, provider links or refresh-token revocation state.
 for(const u of unique.values())if(u.disabled)await auth.updateUser(u.uid,{disabled:false});
 const after=[];let verifyToken;
 do{const page=await auth.listUsers(1000,verifyToken);after.push(...page.users);verifyToken=page.pageToken;}while(verifyToken);
 const afterByUid=new Map(after.map(u=>[u.uid,u]));
 if(after.length!==EXPECTED||afterByUid.size!==EXPECTED)throw Error("POST_WRITE_ACCOUNT_COUNT_MISMATCH");
 const rows=[];
 for(const b of before){
  const a=afterByUid.get(b.uid);if(!a)throw Error("ACCOUNT_MISSING_AFTER_UPDATE");
  if(a.disabled)throw Error("ACCOUNT_STILL_DISABLED");
  if(JSON.stringify(a.customClaims||{})!==b.claims)throw Error("CUSTOM_CLAIMS_CHANGED_UNEXPECTEDLY");
  rows.push({email:mask(a.email),enabled:"Yes",role:Array.isArray(a.customClaims?.irpaRoles)?a.customClaims.irpaRoles.join(", "):(a.customClaims?.role||a.customClaims?.institutionalRole||"No role claim")});
 }
 const lines=["## IRPA production Firebase account enablement","", "Project: "+PROJECT,"Unique Auth accounts checked: "+EXPECTED,"Enabled and verified: "+rows.length,"Changed fields: disabled flag only","UIDs, custom claims/roles, provider links and revocation state were not intentionally modified.","","| # | Masked email | Enabled | Role |","|---:|---|---|---|"];
 rows.forEach((r,i)=>lines.push("| "+(i+1)+" | "+r.email+" | "+r.enabled+" | "+String(r.role).replace(/\|/g,"\\|")+" |"));
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\n")+"\n");
 console.log("FIREBASE_POST_WRITE_VERIFICATION=PASS; ACCOUNTS="+rows.length);
})().catch(e=>{console.error("RESTORE_FAILED="+String(e.message||e));process.exit(1);});
