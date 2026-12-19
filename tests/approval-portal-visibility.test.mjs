import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("Approval portal navigation is visible to every selected signed-in authority",async()=>{const app=await read("src/App.jsx");assert.match(app,/m\.push\("Authorization & Approvals"\)/);});
test("Approval workflow retains only ED non-self tasks or tasks assigned to the current profile",async()=>{const source=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(source,/const ownTasks=r\.filter/);assert.match(source,/requester!==currentUid/);assert.match(source,/assigned\.includes\(currentUid\)/);assert.match(source,/setRows\(ownTasks\)/);});
test("Unauthorised and Board Secretary profiles cannot gain workflow actions from visibility",async()=>{const source=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(source,/function canApprove\(r,p\).*r\.requestedByUid!==p\.uid/);assert.match(source,/function canReview\(r,p\)/);assert.match(source,/function canImplement\(r,p\)/);});

test("My authorization inbox reads only tasks assigned to the current authority",async()=>{const source=await read("src/pages/ApprovalPortalDashboard.jsx");assert.match(source,/getAuthorizationWorkflows\(\)/);assert.match(source,/row\.reviewerUid,row\.approverUid,row\.implementerUid/);assert.match(source,/row\.requestedByUid/);assert.doesNotMatch(source,/legacy source registers|Delegation audit history|All accessible audit events/);});
test("Organizational applications are catalogued separately from staff personal applications",async()=>{const registry=await read("src/authorization/organizationalApplicationRegistry.mjs");const workflow=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(registry,/Employee personal applications/);assert.match(registry,/procurement/);assert.match(registry,/information-technology/);assert.match(workflow,/ORGANIZATIONAL_REQUEST_CATEGORIES/);assert.match(workflow,/STAFF_SELF_SERVICE_EXCLUSIONS/);});
test("Central authorization request persists its originating organizational portal",async()=>{const source=await read("src/firebase/authorizationWorkflow.js");assert.match(source,/originPortal:String\(input\.originPortal\|\|input\.sourceApplication\|\|"Organizational Operations"\)/);assert.match(source,/sourceRecordType:String\(input\.relatedType\|\|input\.sourceRecordType\|\|""\)/);assert.match(source,/organizationalRequest:true/);});

test("Authorization request category drives a category-specific field schema",async()=>{const registry=await read("src/authorization/organizationalApplicationRegistry.mjs");const workflow=await read("src/pages/AuthorizationWorkflow.jsx");assert.match(registry,/CATEGORY_FORM_FIELDS/);assert.match(registry,/export function getOrganizationalRequestFormFields/);assert.match(registry,/"Procurement Request"/);assert.match(registry,/"Financial Authorization"/);assert.match(registry,/"GIS \/ Data Collection"/);assert.match(workflow,/getOrganizationalRequestFormFields\(form\.requestCategory\)/);assert.match(workflow,/if\(name==="requestCategory"\)/);});
test("Authorization inbox is limited to assigned tasks and no longer renders global audit/delegation registers",async()=>{const inbox=await read("src/pages/ApprovalPortalDashboard.jsx");assert.match(inbox,/row\.reviewerUid,row\.approverUid,row\.implementerUid/);assert.match(inbox,/My authorization inbox/);assert.doesNotMatch(inbox,/Delegation audit history|Current ED delegations|All accessible audit events|Records by origin portal/);});

test("Executive Director authorization reads avoid the missing composite timestamp index",async()=>{const source=await read("src/firebase/authorizationWorkflow.js");assert.match(source,/isAdmin\?query\(collection\(db,"workflowActions"\),where\("module","==",MODULE\)\)/);assert.doesNotMatch(source,/where\("workflowType","==",WORKFLOW\).*orderBy\("createdAt"/);});

test("Selected authorization category details are persisted and displayed on the request record",async()=>{const workflow=await read("src/pages/AuthorizationWorkflow.jsx");const persistence=await read("src/firebase/authorizationWorkflow.js");assert.match(workflow,/applicationDetails=Object\.fromEntries\(getOrganizationalRequestFormFields\(form\.requestCategory\)/);assert.match(workflow,/selected\.applicationDetails\?\./);assert.match(persistence,/applicationDetails:input\.applicationDetails/);assert.match(workflow,/amount:form\.amount\|\|form\.estimatedAmount/);});

test("Procurement Request is initiated only through central Authorization and removed from Documents issuance",async()=>{
 const types=await read("src/documents/irpaDocumentTypes.mjs"),workspace=await read("src/documents/IrpaDocumentIssueWorkspace.jsx"),registry=await read("src/authorization/organizationalApplicationRegistry.mjs");
 assert.match(types,/PROCUREMENT_REQUEST:\{label:"Procurement Request",code:"PRQ",portal:"Authorization & Approvals",department:"Procurement",issueScope:"CENTRAL_AUTHORIZATION_ONLY"/);
 assert.match(workspace,/key!=="PROCUREMENT_REQUEST"/);
 assert.match(registry,/"Procurement Request"/);
});
test("Central Procurement authorizer is resolved from ED delegation and delivery is addressed to Procurement Portal",async()=>{
 const workflow=await read("src/pages/AuthorizationWorkflow.jsx"),service=await read("src/firebase/authorizationWorkflow.js"),procurement=await read("src/pages/ProcurementPortal.jsx"),gateway=await read("drive-gateway/src/approverAuthorisationRoutes.mjs");
 assert.match(workflow,/getAuthorizationApproverOptions/);
 assert.match(workflow,/Authoriser \(current ED delegation\)/);
 assert.match(gateway,/api\/authorization\/approver-options/);
 assert.match(service,/destinationPortal/);
 assert.match(procurement,/Procurement Portal Delivery Inbox/);
 assert.match(procurement,/acknowledgeProcurementAuthorizationDelivery/);
});


test("Authorization decision audit preserves initiator, approver, authority, ED UID, delegation and rule version",async()=>{
 const source=await read("src/firebase/authorizationWorkflow.js");
 for(const field of ["initiatorUid:r.requestedByUid","approverUid:r.approverUid","authorityRole:r.approverAuthorityRole","edUid:r.approverEdUid","delegationId:r.approverDelegationId","ruleVersion:r.approverRuleVersion"])assert.ok(source.includes(field),field+" must be preserved in decision audit");
 assert.match(source,/edUid:r\.approverEdUid\|\|\(r\.approverAuthorityRole==="Executive Director"\?r\.approverUid:null\)/);
});
