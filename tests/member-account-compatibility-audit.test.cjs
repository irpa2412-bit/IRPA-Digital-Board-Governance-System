"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const script=fs.readFileSync(path.resolve("scripts/verified-member-account-audit.cjs"),"utf8");
const workflow=fs.readFileSync(path.resolve(".github/workflows/member-account-compatibility-dry-run.yml"),"utf8");
test("audit is strictly LOOK_ONLY and has no account write operations",()=>{
 assert.match(script,/IRPA_AUDIT_MODE!=="LOOK_ONLY"/);
 assert.match(script,/mutationPerformed:false/);
 assert.doesNotMatch(script,/\b(?:createUser|updateUser|deleteUser|setDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/);
 assert.doesNotMatch(script,/\.collection\([^)]*\)\.(?:set|update|delete)\s*\(/);
});
test("verification requires two particulars and an agreeing UID trail",()=>{
 assert.match(script,/found\.length>=2&&uidOK/);
 assert.match(script,/Email is never a matching particular/);
 assert.match(script,/national ID/);
 assert.match(script,/membership\/employee number/);
 assert.match(script,/institutional role/);
 assert.match(script,/date joined/);
});
test("sign-in event history and Auth metadata are both reported",()=>{
 assert.match(script,/identitytoolkit\.googleapis\.com/);
 assert.match(script,/lastSignInTime/);
 assert.match(script,/signInHistory/);
});
test("audit uses application default credentials and validates dedicated WIF identity",()=>{
 assert.match(script,/applicationDefault\(\)/);
 assert.match(script,/GOOGLE_APPLICATION_CREDENTIALS/);
 assert.match(script,/irpa-member-recovery@irpa-digital-board-governance\.iam\.gserviceaccount\.com/);
 assert.doesNotMatch(script,/FIREBASE_SERVICE_ACCOUNT/);
});
test("workflow has owner gate, LOOK ONLY mode, OIDC and no static service-account secret",()=>{
 assert.match(workflow,/github\.actor == 'irpa2412-bit'/);
 assert.match(workflow,/I_AUTHORIZE_LOOK_ONLY_IDENTITY_AUDIT/);
 assert.match(workflow,/id-token:\s*write/);
 assert.match(workflow,/google-github-actions\/auth@v2/);
 assert.match(workflow,/create_credentials_file:\s*true/);
 assert.match(workflow,/IRPA_AUDIT_MODE:\s*LOOK_ONLY/);
 assert.doesNotMatch(workflow,/FIREBASE_SERVICE_ACCOUNT|secrets\./);
});
test("detailed identity report is encrypted before artifact upload",()=>{
 assert.match(workflow,/encrypt-member-account-report\.cjs/);
 assert.match(workflow,/test ! -e reports\/verified-member-account-audit\.json/);
 assert.match(workflow,/retention-days: 1/);
});

test("workflow GitHub expressions are not shell-escaped",()=>{assert.equal(workflow.includes("\\${{"),false);});

test("account classifications are deduplicated by Firebase UID and fail closed across linked records",()=>{assert.match(script,/const grouped=new Map\(\)/);assert.match(script,/linked\.every\(x=>x\.classification==="VERIFIED"\)/);assert.match(script,/linkedRecordCount:linked\.length/);});
