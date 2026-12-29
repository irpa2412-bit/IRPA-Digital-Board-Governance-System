import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read=path=>readFile(new URL("../../"+path,import.meta.url),"utf8");

test("targeted production suite covers only TZS/USD invoices, Cash Receipt, archive/download, QR, stamp and void",async()=>{
 const source=await read("tests/production/targeted-finance-documents.spec.mjs");
 for(const marker of ["issueAndArchive(request,ed,session,\"INVOICE\",\"TZS\",created)","issueAndArchive(request,ed,session,\"INVOICE\",\"USD\",created)","issueAndArchive(request,ed,session,\"CASH_RECEIPT\",\"TZS\",created)","/api/document-lifecycle/download","/api/document-lifecycle/verify","\"/api/documents/\"+tzs.id+\"/stamp\"","/api/document-lifecycle/void-issued"])assert.ok(source.includes(marker),"missing targeted scenario: "+marker);
 assert.match(source,/TARGETED_CANARY_CLEANUP/);
 assert.match(source,/TARGETED_DONOR_EMAIL_RESULT=NO_AUTOMATIC_DISPATCH/);
});

test("donor email dispatch remains explicitly excluded by the current grant policy",async()=>{
 const srs=await read("docs/srs/SRS.md");
 assert.match(srs,/GR-05 — External submission excluded/);
 const lifecycle=await read("drive-gateway/src/documentLifecycle.mjs");
 assert.doesNotMatch(lifecycle,/sendEmail\s*\(/);
});
