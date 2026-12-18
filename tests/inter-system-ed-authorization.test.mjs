import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(path,"utf8");
const resolver=read("drive-gateway/src/employeeRegisterApproverResolver.mjs");
const financial=read("drive-gateway/src/financialApprovalRoutes.mjs");
const documentGovernance=read("drive-gateway/src/documentGovernanceRouter.mjs");
const documentIssue=read("src/documents/IrpaDocumentIssueWorkspace.jsx");
const authorisation=read("src/pages/AuthorizationWorkflow.jsx");
const procurementPortal=read("src/pages/ProcurementPortal.jsx");
const firebaseWorkflow=read("src/firebase/authorizationWorkflow.js");
const firestoreRules=read("firestore.rules");

test("Employee Register resolver marks the sitting ED as primary and returns ED first",()=>{
 assert.match(resolver,/isPrimaryAuthorizer:isExecutiveDirector/);
 assert.match(resolver,/Number\(b\.isPrimaryAuthorizer\)-Number\(a\.isPrimaryAuthorizer\)/);
 assert.match(resolver,/ED authority is additive/);
});

test("Documents authoriser discovery uses the shared resolver for ED-first routing",()=>{
 assert.match(documentGovernance,/resolveApprovers\(\{portal:"DOCUMENTS",docType:type,requesterId:requesterUid/);
 assert.match(documentGovernance,/const authorisers=await documentAuthoriserCandidates\(type,env,deps,actor\.uid\)/);
 assert.match(documentIssue,/const primaryAuthoriser=rows\.find\(officer=>officer\.isPrimaryAuthorizer===true\)\|\|rows\[0\]/);\n assert.match(documentIssue,/if\(primaryAuthoriser\)setAuthorisingOfficerUid\(primaryAuthoriser\.uid\)/);
});

test("Finance and Procurement task inboxes include every currently eligible ED task",()=>{
 assert.match(financial,/if\(candidates\.some\(x=>x\.uid===uid\)\)tasks\.push/);
 assert.match(financial,/const targetUid=decision==="assign"\?clean\(body\.approverUid\):uid/);
 assert.match(financial,/const isExecutiveDirector=clean\(eligible\.authorityRole\)/);
});

test("Procurement PO approval opens with the primary ED authoriser selected",()=>{
 assert.match(procurementPortal,/approverUid:r\.approverUid\|\|directors\.find\(d=>d\.isPrimaryAuthorizer&&d\.uid!==r\.requestedByUid\)\?\.uid/);
});

test("generic inter-system requests default to the active ED and do not self-assign the ED requester",()=>{
 assert.match(firebaseWorkflow,/approver:\["Executive Director"\]/);
 assert.match(authorisation,/if\(form\.approverUid\|\|!profile\?\.uid\)return/);\n assert.match(authorisation,/x\.currentAppointment\?\.title\|\|x\.currentAppointment\?\.position/);\n assert.match(authorisation,/person\.uid!==profile\.uid/);
 assert.match(authorisation,/approverUid:executiveDirector\.uid,approverName:executiveDirector\.name/);
 assert.match(authorisation,/Executive Director Authoriser/);
});

test("server-side generic approval remains ED-only and prevents requester self-approval",()=>{
 assert.match(firestoreRules,/function authorizationApproverRole\(uid\)\{[\s\S]*?get\(\/databases\/\$\(database\)\/documents\/employees\/\$\(uid\)\)\.data\.get\("role",""\)=="Executive Director"/);
 assert.match(firestoreRules,/resource\.data\.approverUid==request\.auth\.uid&&authorizationApproverRole\(request\.auth\.uid\)&&resource\.data\.requestedByUid!=request\.auth\.uid/);
});
