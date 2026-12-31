const clean = value => String(value ?? "").trim();
const number = value => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export class FinancialControlError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "FinancialControlError";
    this.status = status;
    this.code = code;
  }
}

const reject = (status, code, message) => {
  throw new FinancialControlError(status, code, message);
};

/**
 * Canonical budget-line identity is the Firestore document ID of financeBudgets.
 * A human-readable budget code is descriptive only and must never be used as
 * the authoritative join key.
 */
export function canonicalBudgetLineUid(budgetLine) {
  const uid = clean(budgetLine?.id || budgetLine?.budgetLineUid);
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(uid)) {
    reject(409, "BUDGET_LINE_IDENTITY_MISSING", "The selected budget line has no valid canonical system identity.");
  }
  return uid;
}

export function resolveBudgetLineAllocation(budgetLine) {
  const allocation = number(budgetLine?.amount ?? budgetLine?.budgetAmount ?? budgetLine?.allocatedAmount);
  if (allocation === null) {
    reject(409, "BUDGET_ALLOCATION_INVALID", "The budget line has no valid non-negative approved allocation.");
  }
  const status = clean(budgetLine?.status).toLowerCase();
  if (!["active", "board approved"].includes(status) || budgetLine?.approvalStatus === "Rejected") {
    reject(409, "BUDGET_LINE_NOT_ACTIVE", "Only an approved active budget line can support a new expenditure request.");
  }
  return allocation;
}

const isOpenCommitment = record => {
  const status = clean(record?.status).toLowerCase();
  return ["committed", "partially utilized", "pending", "approved", "active"].includes(status);
};

function commitmentOutstanding(record) {
  const total = number(record?.committedAmount ?? record?.amount);
  const utilized = number(record?.utilizedAmount ?? record?.postedAmount ?? 0);
  if (total === null || utilized === null) {
    reject(409, "COMMITMENT_AMOUNT_INVALID", "An existing commitment has an invalid amount and the available balance cannot be verified.");
  }
  return Math.max(0, total - utilized);
}

function postedExpenditure(record) {
  const status = clean(record?.status).toLowerCase();
  if (!["posted", "reconciled"].includes(status)) return 0;
  const amount = number(record?.amount);
  if (amount === null) reject(409, "POSTED_EXPENDITURE_INVALID", "A posted expenditure has an invalid amount and the available balance cannot be verified.");
  return amount;
}

/**
 * Calculates one budget line's uncommitted balance. Records with no canonical
 * budgetLineUid are not silently attributed to a line; callers must reconcile
 * legacy records before enabling this control for production.
 */
export function calculateBudgetLinePosition({ budgetLine, commitments = [], transactions = [] }) {
  const budgetLineUid = canonicalBudgetLineUid(budgetLine);
  const allocation = resolveBudgetLineAllocation(budgetLine);
  if (commitments.some(record => !clean(record?.budgetLineUid) && isOpenCommitment(record))) {
    reject(409, "COMMITMENT_BUDGET_LINE_RECONCILIATION_REQUIRED", "An active commitment has no canonical budget-line identity. Finance must reconcile it before a new commitment can be accepted.");
  }
  if (transactions.some(record => !clean(record?.budgetLineUid) && ["posted", "reconciled"].includes(clean(record?.status).toLowerCase()))) {
    reject(409, "EXPENDITURE_BUDGET_LINE_RECONCILIATION_REQUIRED", "A posted expenditure has no canonical budget-line identity. Finance must reconcile it before a new commitment can be accepted.");
  }
  const lineCommitments = commitments.filter(record => clean(record?.budgetLineUid) === budgetLineUid && isOpenCommitment(record));
  const lineTransactions = transactions.filter(record => clean(record?.budgetLineUid) === budgetLineUid);
  const outstandingCommitments = lineCommitments.reduce((sum, record) => sum + commitmentOutstanding(record), 0);
  const postedExpenditureTotal = lineTransactions.reduce((sum, record) => sum + postedExpenditure(record), 0);
  const available = allocation - outstandingCommitments - postedExpenditureTotal;
  return {
    budgetLineUid,
    allocation,
    outstandingCommitments,
    postedExpenditure: postedExpenditureTotal,
    available,
    exhausted: available <= 0
  };
}

export function assertBudgetLineCanStart({ budgetLine, commitments = [], transactions = [], requestedAmount }) {
  const amount = number(requestedAmount);
  if (amount === null || amount <= 0) {
    reject(422, "EXPENDITURE_AMOUNT_INVALID", "The initial expenditure request must have a positive amount.");
  }
  const position = calculateBudgetLinePosition({ budgetLine, commitments, transactions });
  if (position.exhausted || position.available < amount) {
    reject(409, "BUDGET_LINE_EXHAUSTED", "The selected budget line has insufficient uncommitted funds. The request cannot be started or filled.");
  }
  return { ...position, requestedAmount: amount, projectedAvailable: position.available - amount };
}

export function assertFafChainReference({ faf, originatingRequestId, downstreamRequest = null }) {
  if (!faf || !clean(faf.id) || !clean(faf.originatingRequestId)) {
    reject(409, "FAF_ORIGIN_NOT_FOUND", "The originating Funds Availability Confirmation could not be verified.");
  }
  if (clean(faf.originatingRequestId) !== clean(originatingRequestId)) {
    reject(409, "FAF_ORIGIN_MISMATCH", "The Funds Availability Confirmation does not belong to this originating expenditure request.");
  }
  if (downstreamRequest && clean(downstreamRequest.fafUid) !== clean(faf.id)) {
    reject(409, "FAF_CHAIN_REFERENCE_MISMATCH", "The downstream requisition does not inherit the originating request's Funds Availability Confirmation.");
  }
  if (["rejected", "cancelled", "void"].includes(clean(faf.status).toLowerCase())) {
    reject(409, "FAF_NOT_VALID", "The originating Funds Availability Confirmation is not valid.");
  }
  return { fafUid: clean(faf.id), originatingRequestId: clean(faf.originatingRequestId), status: clean(faf.status) };
}

export function assertFafAuthorisationFreshness({ faf, now = new Date(), validityWorkingDays = 5, isWorkingDay = day => day.getDay() !== 0 && day.getDay() !== 6 }) {
  const status = clean(faf?.status).toLowerCase();
  if (["authorised", "authorized"].includes(status)) return false;
  if (!faf || status !== "pending_authorisation") {
    reject(409, "FAF_NOT_AWAITING_AUTHORISATION", "Only a pending Funds Availability Confirmation can be authorised.");
  }
  const confirmedAt = new Date(faf.fundsConfirmedAt || faf.availabilityConfirmedAt || "");
  if (Number.isNaN(confirmedAt.getTime())) {
    reject(409, "FAF_CONFIRMATION_DATE_MISSING", "The funds-availability confirmation date is missing; availability must be reconfirmed.");
  }
  let elapsed = 0;
  const cursor = new Date(confirmedAt);
  while (cursor < now && elapsed <= validityWorkingDays) {
    cursor.setDate(cursor.getDate() + 1);
    if (isWorkingDay(cursor)) elapsed += 1;
  }
  if (elapsed > validityWorkingDays) {
    reject(409, "FAF_FUNDS_CONFIRMATION_EXPIRED", "The five-working-day funds confirmation has expired. Finance must reconfirm availability before authorisation.");
  }
  return true;
}


/**
 * Explicitly records the narrow ED-authorised overlap exception for ambiguous
 * or open-ended budget lines supporting urgent institutional issues.
 *
 * authorityVerification must be produced by the existing Gateway authority
 * mechanism after authenticating the acting officer and checking current
 * authority/delegation. A client-supplied boolean or role label is not proof.
 * This exception does not waive donor restrictions, statutory controls, or
 * any separate Board approval requirement.
 */
export function assertBudgetLineOverlapPermitted({ overlap, authorityVerification }) {
  if (!overlap || overlap.kind !== "ambiguous_or_open_ended") {
    reject(409, "BUDGET_OVERLAP_SCOPE_INVALID", "The ED overlap exception applies only to ambiguous or open-ended budget lines.");
  }
  if (!clean(overlap.urgentIssue) || !clean(overlap.rationale) || !clean(overlap.auditUid)) {
    reject(422, "BUDGET_OVERLAP_JUSTIFICATION_REQUIRED", "The urgent issue, rationale and audit reference are required for an authorised budget-line overlap.");
  }
  if (authorityVerification?.verified !== true ||
      authorityVerification?.decision !== "approved" ||
      authorityVerification?.authoritySource !== "gateway_authority_service" ||
      !clean(authorityVerification?.decisionUid) ||
      !clean(authorityVerification?.actorUid)) {
    reject(403, "BUDGET_OVERLAP_ED_AUTHORIZATION_REQUIRED", "A current approval verified through the Gateway authority service is required before this budget-line overlap can proceed.");
  }
  if (overlap.donorRestricted === true || overlap.boardApprovalRequired === true) {
    reject(403, "BUDGET_OVERLAP_HIGHER_APPROVAL_REQUIRED", "ED overlap authorization does not replace applicable donor consent or Board approval.");
  }
  return {
    permitted: true,
    kind: overlap.kind,
    urgentIssue: clean(overlap.urgentIssue),
    rationale: clean(overlap.rationale),
    auditUid: clean(overlap.auditUid),
    authorityDecisionUid: clean(authorityVerification.decisionUid),
    actorUid: clean(authorityVerification.actorUid)
  };
}
