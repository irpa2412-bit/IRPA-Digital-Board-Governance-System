function adminProfileCleanupPlan({snapshotKnown=false,existed=false,before=null}={}) {
  if (!snapshotKnown) return { action: "skip" };
  if (existed) return { action: "restore", value: before };
  return { action: "delete" };
}

module.exports = { adminProfileCleanupPlan };
