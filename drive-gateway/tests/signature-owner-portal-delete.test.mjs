import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const worker = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
const page = fs.readFileSync(new URL("../../src/pages/SignaturePlatform.jsx", import.meta.url), "utf8");
const client = fs.readFileSync(new URL("../../src/firebase/signaturePlatform.js", import.meta.url), "utf8");

const routeStart = worker.indexOf("async function deleteOwnerPortalEnvelopeCopyRoute(");
const routeEnd = worker.indexOf("\nasync function getSignatureWorkflowViewRoute(", routeStart);
const route = worker.slice(routeStart, routeEnd);

test("owner portal deletion is an authenticated, original-owner-only Gateway operation", () => {
  assert.ok(routeStart >= 0 && routeEnd > routeStart, "the dedicated deletion route must exist");
  assert.match(worker, /\/api\/signature-workflow\/delete-owner-copy/);
  assert.match(route, /authenticateFirebaseRequest\(request, env\)/);
  assert.match(route, /getFirestoreDocument\(env,"signatureEnvelopes\/" \+ envelopeId,token\)/);
  assert.match(route, /getFirestoreDocument\(env,"envelopes\/" \+ envelopeId,token\)/);
  assert.match(route, /ownerRecords\.some\(record=>String\(record\.ownerUid \|\| record\.senderUid \|\| ""\) !== uid\)/);
  assert.doesNotMatch(route, /isAdmin|adminProfile|participantUids/);
});

test("owner portal deletion atomically tombstones only the owner view and appends an audit event", () => {
  assert.match(route, /ownerPortalDeleted:true/);
  assert.match(route, /ownerPortalDeletedAt:now/);
  assert.match(route, /ownerPortalDeletedByUid:uid/);
  assert.match(route, /signatureEvents\//);
  assert.match(route, /Owner Personal Portal Copy Removed/);
  assert.match(route, /documents:commit/);
  assert.match(route, /currentDocument:\{exists:true\}/);
  assert.match(route, /currentDocument:\{exists:false\}/);
  assert.match(route, /authoritativeDocumentRetained:true/);
  assert.match(route, /workflowRecordRetained:true/);
  assert.match(route, /signerAssignmentsAndInvitationsRetained:true/);
  assert.match(route, /otherParticipantsUnaffected:true/);
  assert.doesNotMatch(route, /googleapis\.com\/drive\/v3\/files|method:"DELETE"|deleteDriveFile/);
});

test("owner portal tombstones hide the item only from its owner, not other participants", () => {
  const listStart = worker.indexOf("async function getSignatureWorkflowListRoute(");
  const listEnd = worker.indexOf("\nasync function deleteOwnerPortalEnvelopeCopyRoute(", listStart);
  const listRoute = worker.slice(listStart, listEnd);
  assert.match(listRoute, /envelopeOwnerUid === actorUid && envelope\.ownerPortalDeleted === true/);
  const viewStart = worker.indexOf("async function getSignatureWorkflowViewRoute(");
  const viewEnd = worker.indexOf("\nasync function addSignerDryRunRoute(", viewStart);
  const viewRoute = worker.slice(viewStart, viewEnd);
  assert.match(viewRoute, /envelopeOwnerUid === actorUid && envelope\.ownerPortalDeleted === true/);
  assert.match(viewRoute, /filterSignatureEnvelopeForCaller\(envelope,\{authenticatedUid:actorUid,isAdmin\}\)/);
});

test("owner UI exposes deletion on owned signing transactions and document tracking cards", () => {
  assert.match(client, /export async function deleteMyOwnedSignatureEnvelope\(envelopeId\)/);
  assert.match(client, /\/api\/signature-workflow\/delete-owner-copy/);
  assert.match(page, /deleteMyOwnedSignatureEnvelope\(e\.id\)/);
  assert.match(page, /envelopes\.filter\(e=>e\.ownerUid===auth\.currentUser\?\.uid\|\|e\.senderUid===auth\.currentUser\?\.uid/);
  assert.match(page, /deleteMyOwnedSignatureEnvelope\(envelope\.id\)/);
  assert.match(page, /personalCopies\.find\(copy=>copy\.envelopeId===e\.id/);
  assert.match(page, /deleteMySignedDocumentCopy\(completedCopy\.id\)/);
  assert.match(page, /Delete My Copy/);
  assert.match(page, /The IRPA source document, workflow, invitations, other participants/);
});

test("completed personal-copy deletion retains an immutable audit event with the tombstone", () => {
  const start = worker.indexOf("async function deleteMySignatureCopy(");
  const end = worker.indexOf("\nasync function deleteDriveFile(", start);
  const fn = worker.slice(start, end);
  assert.match(fn, /personalCopyDeleted:true/);
  assert.match(fn, /Owner Personal My Documents Copy Deleted/);
  assert.match(fn, /Owner Personal My Documents Copy Deletion Requested/);
  assert.ok(fn.indexOf("Owner Personal My Documents Copy Deletion Requested") < fn.indexOf("www.googleapis.com/drive/v3/files"), "the deletion intent must be durably recorded before Drive removal");
  assert.match(fn, /signatureEvents\//);
  assert.match(fn, /documents:commit/);
  assert.match(fn, /currentDocument:\{exists:true\}/);
  assert.match(fn, /currentDocument:\{exists:false\}/);
  assert.match(fn, /authoritativeDocumentRetained:true/);
  assert.match(fn, /otherParticipantsUnaffected:true/);
});

test("completed personal My Documents copy deletion remains a separate operation", () => {
  assert.match(page, /deleteMySignedDocumentCopy\(d\.id\)/);
  assert.match(client, /\/api\/signature\/distribution\/delete-copy/);
  assert.match(worker, /async function deleteMySignatureCopy\(request, env\)/);
});
