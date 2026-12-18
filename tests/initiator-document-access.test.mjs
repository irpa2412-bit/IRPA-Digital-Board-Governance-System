import assert from "node:assert/strict";
import test from "node:test";
import {filterInitiatorDocumentEntries,mergeInitiatorDocumentEntries} from "../src/documents/initiatorDocumentAccess.mjs";

const entries = [
  ["INVOICE", {portal:"Finance Portfolio", registration:true}],
  ["CASH_RECEIPT", {portal:"Finance Portfolio", registration:true}],
  ["PURCHASE_ORDER", {portal:"Procurement Portal", registration:true}],
  ["DOCUMENT_REGISTER", {portal:"Documents Portal", registration:false}],
];

test("INITIATOR scope exposes only explicitly assigned document types", () => {
  assert.deepEqual(
    filterInitiatorDocumentEntries(entries, ["INVOICE", "PURCHASE_ORDER"]),
    [entries[0], entries[2]]
  );
});

test("INITIATOR scope fails closed when the Gateway returns no document types", () => {
  assert.deepEqual(filterInitiatorDocumentEntries(entries, []), []);
  assert.deepEqual(filterInitiatorDocumentEntries(entries, null), []);
});

test("All Documents scope excludes the read-only Document Register", () => {
  assert.deepEqual(
    filterInitiatorDocumentEntries(entries, ["*"]),
    [entries[0], entries[1], entries[2]]
  );
});

test("assigned Administrative Profile duties remain available when the INITIATOR grant response is empty", () => {
  const assignedDutyEntries = [entries[0], entries[1]];
  assert.deepEqual(mergeInitiatorDocumentEntries(assignedDutyEntries, filterInitiatorDocumentEntries(entries, [])), assignedDutyEntries);
});

test("assigned INITIATOR forms are added without removing existing role-based forms", () => {
  const existingRoleEntries = [entries[0]];
  const assignedEntries = [entries[0], entries[2]];
  assert.deepEqual(
    mergeInitiatorDocumentEntries(existingRoleEntries, assignedEntries),
    [entries[0], entries[2]]
  );
});
