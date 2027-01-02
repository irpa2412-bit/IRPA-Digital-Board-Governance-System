import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "../scripts/test-failure-register.mjs";

const failure = (overrides = {}) => ({
  suite: "test:sample",
  kind: "test",
  file: "tests/sample.test.mjs",
  line: 12,
  test: "sample assertion",
  assertion: "Expected true but received false",
  expected: "true",
  actual: "false",
  evidence: "",
  ...overrides
});

test("same assertion failing on the base SHA is INHERITED", () => {
  const result = classify(failure(), {
    status: 1,
    failures: [{ test: "sample assertion" }]
  });
  assert.equal(result.causeClass, "INHERITED");
  assert.equal(result.firstSeenOnMain, "yes");
});

test("a PR-only assertion with a passing base is a DEFECT", () => {
  const result = classify(failure(), { status: 0, failures: [] });
  assert.equal(result.causeClass, "DEFECT");
  assert.equal(result.firstSeenOnMain, "no");
});

test("an explicit protected owner approval is HUMAN_GATE", () => {
  const result = classify(failure({
    assertion: "HUMAN ACTION REQUIRED: owner approval label is missing"
  }), { status: 0, failures: [] });
  assert.equal(result.causeClass, "HUMAN_GATE");
});

test("an explicit runner DNS outage is INFRA", () => {
  const result = classify(failure({
    assertion: "request failed: temporary failure in name resolution (EAI_AGAIN)"
  }), { status: 0, failures: [] });
  assert.equal(result.causeClass, "INFRA");
});

test("a base suite that fails differently does not prove a PR regression", () => {
  const result = classify(failure(), {
    status: 1,
    failures: [{ test: "different assertion" }]
  });
  assert.equal(result.causeClass, "UNKNOWN");
  assert.equal(result.firstSeenOnMain, "unknown");
});

test("missing base evidence remains UNKNOWN", () => {
  const result = classify(failure(), null);
  assert.equal(result.causeClass, "UNKNOWN");
  assert.equal(result.firstSeenOnMain, "unknown");
});

test("application authorization failures are not misclassified as human gates", () => {
  const result = classify(failure({
    assertion: "Expected authorized signer request to return HTTP 200; received HTTP 403"
  }), { status: 0, failures: [] });
  assert.equal(result.causeClass, "DEFECT");
});
