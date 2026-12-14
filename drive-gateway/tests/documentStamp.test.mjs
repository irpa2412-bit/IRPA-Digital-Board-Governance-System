import test from "node:test";
import assert from "node:assert/strict";
import {buildStampAuditEntry,requireStampCapability,stampDocumentType,verifyStampRestoration} from "../src/documentStamp.mjs";

const selectedStampAuthority={uid:"stamp-test-user",role:"Executive Director",capabilities:["institutional-stamp"],emailVerified:true};
const selectedNonStampAuthority={uid:"stamp-test-user",role:"Board Secretary",roles:["Executive Director","Board Secretary"],capabilities:[],emailVerified:true};

test("stamp authorization follows the selected authority capability, not other account duties",()=>{
 assert.equal(requireStampCapability(selectedStampAuthority),selectedStampAuthority);
 assert.throws(()=>requireStampCapability(selectedNonStampAuthority),error=>error.status===403&&error.code==="ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
 assert.throws(()=>requireStampCapability({uid:"test",role:"Administrator",capabilities:[]}),{status:403});
});

test("stamp format detection refuses legacy .doc with the required message",()=>{
 assert.equal(stampDocumentType("minutes.PDF"),"pdf");
 assert.equal(stampDocumentType("minutes.docx"),"docx");
 assert.throws(()=>stampDocumentType("minutes.doc"),{status:415,message:"Save as .docx to stamp"});
 assert.throws(()=>stampDocumentType("minutes.rtf"),{status:415});
});

test("audit payload records actor, document, action, EAT zone and before/after hashes",async()=>{
 const before=new TextEncoder().encode("original"),after=new TextEncoder().encode("stamped");
 const entry=await buildStampAuditEntry({user:selectedStampAuthority,documentId:"DOC-123",action:"STAMP",beforeBytes:before,afterBytes:after,now:new Date("2026-12-09T04:00:00.000Z")});
 assert.equal(entry.userUid,selectedStampAuthority.uid);
 assert.equal(entry.documentId,"DOC-123");
 assert.equal(entry.action,"STAMP");
 assert.equal(entry.occurredAt,"2026-12-09T04:00:00.000Z");
 assert.equal(entry.timeZone,"Africa/Dar_es_Salaam");
 assert.match(entry.beforeSha256,/^[a-f0-9]{64}$/);
 assert.match(entry.afterSha256,/^[a-f0-9]{64}$/);
 assert.notEqual(entry.beforeSha256,entry.afterSha256);
 await assert.rejects(buildStampAuditEntry({user:selectedNonStampAuthority,documentId:"DOC-123",action:"STAMP",beforeBytes:before,afterBytes:after}),{status:403});
});

test("restoration is accepted only when restored bytes match the original SHA-256",async()=>{
 const original=new TextEncoder().encode("exact original document bytes");
 const digest=await crypto.subtle.digest("SHA-256",original);
 const expected=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
 const verified=await verifyStampRestoration(original,expected);
 assert.equal(verified.verified,true);
 assert.equal(verified.restoredSha256,expected);
 await assert.rejects(verifyStampRestoration(new TextEncoder().encode("altered"),expected),{status:409});
});
