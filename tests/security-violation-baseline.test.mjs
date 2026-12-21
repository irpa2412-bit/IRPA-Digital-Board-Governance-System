import test from "node:test";
import assert from "node:assert/strict";
import {evaluateSecurityViolations,formatSecurityViolationReport} from "../scripts/security-violation-baseline.mjs";

test("baseline findings are reported but do not block the security gate",()=>{
 const result=evaluateSecurityViolations([{id:"storage.legacy_public_read",description:"Legacy public read policy"}],{version:1,knownViolations:[{id:"storage.legacy_public_read",description:"Legacy public read policy",firstSeen:"2026-12-20"}]});
 assert.equal(result.ok,true);
 assert.equal(result.existing.length,1);
 assert.equal(result.existing[0].status,"EXISTING_REPORT_ONLY");
 assert.equal(result.newViolations.length,0);
 assert.match(formatSecurityViolationReport(result),/REPORT-ONLY storage\.legacy_public_read/);
});

test("a violation absent from the baseline blocks the gate",()=>{
 const result=evaluateSecurityViolations([{id:"firestore.new_unauthenticated_write",description:"New unauthenticated write"}],{version:1,knownViolations:[]});
 assert.equal(result.ok,false);
 assert.equal(result.newViolations.length,1);
 assert.equal(result.newViolations[0].status,"NEW_BLOCKING");
 assert.match(formatSecurityViolationReport(result),/BLOCKING firestore\.new_unauthenticated_write/);
});

test("resolved baseline findings are reported without blocking",()=>{
 const result=evaluateSecurityViolations([],{version:1,knownViolations:[{id:"storage.old_rule",description:"Old rule"}]});
 assert.equal(result.ok,true);
 assert.deepEqual(result.resolved.map(item=>item.id),["storage.old_rule"]);
});

test("duplicate and unidentified findings fail closed",()=>{
 assert.throws(()=>evaluateSecurityViolations([],{version:1,knownViolations:[{id:"x"},{id:"x"}]}),/duplicate security violation baseline id/);
 assert.throws(()=>evaluateSecurityViolations([{id:""}],{version:1,knownViolations:[]}),/stable non-empty id/);
});
