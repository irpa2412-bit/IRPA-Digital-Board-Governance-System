/** Opt-in Payment Sheet polling reduction; OFF preserves the previous 10-second behavior. */
export function getPaymentSheetPollingPolicy(flagValue) {
  const enabled = flagValue === true || String(flagValue || "").trim().toLowerCase() === "true";
  return Object.freeze({
    reducedPollingEnabled: enabled,
    intervalMs: enabled ? 30_000 : 10_000,
    pauseWhenHidden: enabled
  });
}
