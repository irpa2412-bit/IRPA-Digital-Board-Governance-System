import fs from "node:fs";
import {evaluateSecurityViolations,formatSecurityViolationReport} from "./security-violation-baseline.mjs";

const storage = fs.readFileSync("storage.rules","utf8");
const firebase = JSON.parse(fs.readFileSync("firebase.json","utf8"));
const functions = fs.readFileSync("functions/index.js","utf8");
const auth = fs.readFileSync("src/firebase/auth.js","utf8");
const findings=[];

if (!firebase.storage || firebase.storage.rules !== "storage.rules") findings.push({id:"storage.rules.registration_missing",description:"Storage rules are not registered in firebase.json."});
if (!/allow\\s+read,\\s*write:\\s*if\\s+false\\s*;/.test(storage)) findings.push({id:"storage.rules.deny_by_default_missing",description:"Storage is not deny-by-default."});
if (/allow\\s+read,\\s*write:\\s*if\\s+request\\.auth\\s*!=\\s*null/.test(storage)) findings.push({id:"storage.rules.broad_authenticated_access",description:"Broad authenticated-user Storage access remains."});
if (!functions.includes("exports.redeemInvitationToken")) findings.push({id:"functions.invitation_redemption_missing",description:"Invitation redemption callable is missing."});
if (!functions.includes("invitationSecretHash") || !functions.includes("invitationExpiresAt")) findings.push({id:"functions.invitation_token_controls_missing",description:"Invitation expiry/hash controls are missing."});
if (!auth.includes("signInWithCustomToken") || !auth.includes("completeInvitationToken")) findings.push({id:"auth.client_invitation_redemption_missing",description:"Client invitation redemption is missing."});

const baseline=JSON.parse(fs.readFileSync("docs/security/security-violation-baseline.json","utf8"));
const result=evaluateSecurityViolations(findings,baseline);
console.log(formatSecurityViolationReport(result));
if(!result.ok)throw new Error("SECURITY GATE FAILED: new security violations are blocking: "+result.newViolations.map(item=>item.id).join(", "));
console.log("IRPA_SECURITY_BASELINE_GATE_OK");
