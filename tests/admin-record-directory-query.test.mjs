import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { shouldShowAdministrativeProfileRecord } from "../src/utils/administrativeProfileDirectoryPolicy.mjs";

const page = await readFile(new URL("../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");

test("administrative directory Firestore query uses no more than one not-equal filter", () => {
  assert.match(page, /profileFilters=\[where\("subjectUid","!=",uid\)\]/);
  assert.doesNotMatch(page, /where\("subjectEmail","!="/);
  assert.match(page, /where\("recordType","=="/);
});

test("self-record exclusion and category permissions work for every directory category", () => {
  const both={uid:"current-user",email:"me@irpa.or.tz",canEmployee:true,canBoard:true};
  for (const recordType of ["EMPLOYEE","BOARD_MEMBER"]) {
    assert.equal(shouldShowAdministrativeProfileRecord({recordType,subjectUid:"other-user",subjectEmail:"other@irpa.or.tz"},both),true);
    assert.equal(shouldShowAdministrativeProfileRecord({recordType,subjectUid:"current-user",subjectEmail:"other@irpa.or.tz"},both),false);
    assert.equal(shouldShowAdministrativeProfileRecord({recordType,subjectUid:"other-user",subjectEmail:"me@irpa.or.tz"},both),false);
  }
  assert.equal(shouldShowAdministrativeProfileRecord({recordType:"EMPLOYEE",subjectUid:"x"}, {...both,canEmployee:false}),false);
  assert.equal(shouldShowAdministrativeProfileRecord({recordType:"BOARD_MEMBER",subjectUid:"x"}, {...both,canBoard:false}),false);
  assert.equal(shouldShowAdministrativeProfileRecord({recordType:"OTHER",subjectUid:"x"},both),false);
});
