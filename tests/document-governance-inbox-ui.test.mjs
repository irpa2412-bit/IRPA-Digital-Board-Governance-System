import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workspace=readFileSync(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx",import.meta.url),"utf8");
const client=readFileSync(new URL("../src/firebase/documentLifecycle.js",import.meta.url),"utf8");

test("Documents workspace exposes a priority inbox with new and pending filters and notifications",()=>{
 assert.match(workspace,/Requests Inbox/);
 assert.match(workspace,/governanceInboxFilter==="NEW"/);
 assert.match(workspace,/governanceInboxFilter==="PENDING"/);
 assert.match(workspace,/<strong>Notifications<\/strong>/);
 assert.match(workspace,/listDocumentGovernanceInbox\(\)/);
});

test("inbox empty state is informational and does not render an enquiry or request form",()=>{
 const start=workspace.indexOf("const inboxPanel=");
 const end=workspace.indexOf("const registerPanel=",start);
 assert.ok(start>=0&&end>start,"inbox panel must exist before the issued register");
 const panel=workspace.slice(start,end);
 assert.match(panel,/No new or pending requests are awaiting your action/);
 assert.doesNotMatch(panel,/<form\b/i);
 assert.doesNotMatch(panel,/enquiry form/i);
});

test("inbox reads its data through the authenticated Document Governance Gateway client",()=>{
 assert.match(client,/export async function listDocumentGovernanceInbox\(\)/);
 assert.match(client,/post\("\/api\/document-governance\/inbox",\{\}\)/);
});

test("emergency appeals are rendered as urgent accessible alerts",()=>{
 assert.match(workspace,/note\.kind==="EMERGENCY_APPEAL"/);
 assert.match(workspace,/role=\{note\.kind==="EMERGENCY_APPEAL"\?"alert":"status"\}/);
});
