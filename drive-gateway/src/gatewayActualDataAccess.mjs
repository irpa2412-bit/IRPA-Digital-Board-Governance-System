export function isTrialActualDataRecord(record) {
  const origin = String(record?.recordOrigin || "");
  return ["TRIAL","trial","Trial"].includes(origin) || record?.trialData === true || record?.isTrial === true;
}

export function evaluateGatewayActualDataWrite({ setting, operation, existingRecord = null, nextRecord = null }) {
  const open = setting?.enabled === true && setting?.status === "OPEN" && setting?.finalTestsAttested === true;
  if (open) return { allowed: true, reason: "actual-data-access-open" };
  if (operation === "create" && isTrialActualDataRecord(nextRecord)) return { allowed: true, reason: "trial-create" };
  if (operation === "update" && isTrialActualDataRecord(existingRecord) && isTrialActualDataRecord(nextRecord)) return { allowed: true, reason: "trial-update" };
  if (operation === "delete" && isTrialActualDataRecord(existingRecord)) return { allowed: true, reason: "trial-delete" };
  return { allowed: false, reason: "actual-data-access-closed" };
}

export async function requireGatewayActualDataWriteAllowed({ readSetting, operation, existingRecord = null, nextRecord = null }) {
  const setting = await readSetting();
  const decision = evaluateGatewayActualDataWrite({ setting, operation, existingRecord, nextRecord });
  if (!decision.allowed) {
    const error = new Error("Actual-data writes are closed. Only TRIAL records may be written until the owner opens actual-data access after final tests.");
    error.status = 423;
    error.code = "ACTUAL_DATA_ACCESS_CLOSED";
    throw error;
  }
  return decision;
}
