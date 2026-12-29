import test from "node:test";
import assert from "node:assert/strict";
import {
  assertBudgetLineCanStart,
  assertBudgetLineOverlapPermitted,
  assertFafAuthorisationFreshness,
  assertFafChainReference,
  calculateBudgetLinePosition,
  FinancialControlError
} from "../drive-gateway/src/financialControl.mjs";

const budget = { id: "budget-line-2027-01", amount: 100000, status: "Active" };

test("calculates uncommitted balance for the exact budget line", () => {
  const result = calculateBudgetLinePosition({
    budgetLine: budget,
    commitments: [
      { budgetLineUid: budget.id, amount: 30000, utilizedAmount: 5000, status: "Committed" },
      { budgetLineUid: "another-line", amount: 90000, status: "Committed" }
    ],
    transactions: [{ budgetLineUid: budget.id, amount: 10000, status: "Posted" }]
  });
  assert.equal(result.available, 65000);
});

test("rejects starting a request when the budget line is exhausted", () => {
  assert.throws(
    () => assertBudgetLineCanStart({
      budgetLine: budget,
      commitments: [{ budgetLineUid: budget.id, amount: 100000, status: "Committed" }],
      requestedAmount: 1
    }),
    error => error instanceof FinancialControlError && error.code === "BUDGET_LINE_EXHAUSTED"
  );
});

test("rejects a request larger than the remaining uncommitted balance", () => {
  assert.throws(
    () => assertBudgetLineCanStart({
      budgetLine: budget,
      commitments: [{ budgetLineUid: budget.id, amount: 80000, status: "Committed" }],
      requestedAmount: 25000
    }),
    error => error.code === "BUDGET_LINE_EXHAUSTED"
  );
});

test("requires the downstream requisition to inherit the originating FAF", () => {
  assert.throws(
    () => assertFafChainReference({
      faf: { id: "faf-1", originatingRequestId: "origin-1", status: "Authorised" },
      originatingRequestId: "origin-1",
      downstreamRequest: { fafUid: "faf-2" }
    }),
    error => error.code === "FAF_CHAIN_REFERENCE_MISMATCH"
  );
});

test("accepts one FAF shared by components of the same originating request", () => {
  const result = assertFafChainReference({
    faf: { id: "faf-1", originatingRequestId: "origin-1", status: "Authorised" },
    originatingRequestId: "origin-1",
    downstreamRequest: { fafUid: "faf-1", componentDepartment: "Procurement" }
  });
  assert.equal(result.fafUid, "faf-1");
});

test("fails closed when an active commitment has no budget-line identity", () => {
  assert.throws(
    () => calculateBudgetLinePosition({
      budgetLine: budget,
      commitments: [{ amount: 100, status: "Committed" }]
    }),
    error => error.code === "COMMITMENT_BUDGET_LINE_RECONCILIATION_REQUIRED"
  );
});

test("expires pending FAF confirmation after five working days", () => {
  assert.throws(
    () => assertFafAuthorisationFreshness({
      faf: { status: "pending_authorisation", fundsConfirmedAt: "2026-12-21T10:00:00Z" },
      now: new Date("2026-12-30T10:00:00Z")
    }),
    error => error.code === "FAF_FUNDS_CONFIRMATION_EXPIRED"
  );
});

test("does not apply pending confirmation expiry after authorisation", () => {
  assert.equal(assertFafAuthorisationFreshness({
    faf: { status: "Authorised", fundsConfirmedAt: "2026-12-01T10:00:00Z" }
  }), false);
});


test("permits ambiguous budget-line overlap only with verified Gateway ED authorization", () => {
  const result = assertBudgetLineOverlapPermitted({
    overlap: {
      kind: "ambiguous_or_open_ended",
      urgentIssue: "Urgent pastoral water access repair",
      rationale: "Complementary expenditure needed to address the immediate issue",
      auditUid: "audit-overlap-01"
    },
    authorityVerification: {
      verified: true,
      decision: "approved",
      authoritySource: "gateway_authority_service",
      decisionUid: "authority-decision-01",
      actorUid: "officer-uid-01"
    }
  });
  assert.equal(result.permitted, true);
  assert.equal(result.authorityDecisionUid, "authority-decision-01");
});

test("rejects overlap when ED authority has not been verified by Gateway", () => {
  assert.throws(
    () => assertBudgetLineOverlapPermitted({
      overlap: {
        kind: "ambiguous_or_open_ended",
        urgentIssue: "Urgent issue",
        rationale: "Complementary support",
        auditUid: "audit-overlap-02"
      },
      authorityVerification: { verified: false, decision: "approved", actorUid: "officer-uid-02" }
    }),
    error => error.code === "BUDGET_OVERLAP_ED_AUTHORIZATION_REQUIRED"
  );
});

test("ED overlap authorization does not waive donor or Board approval requirements", () => {
  assert.throws(
    () => assertBudgetLineOverlapPermitted({
      overlap: {
        kind: "ambiguous_or_open_ended",
        urgentIssue: "Urgent issue",
        rationale: "Complementary support",
        auditUid: "audit-overlap-03",
        donorRestricted: true
      },
      authorityVerification: {
        verified: true,
        decision: "approved",
        authoritySource: "gateway_authority_service",
        decisionUid: "authority-decision-03",
        actorUid: "officer-uid-03"
      }
    }),
    error => error.code === "BUDGET_OVERLAP_HIGHER_APPROVAL_REQUIRED"
  );
});
