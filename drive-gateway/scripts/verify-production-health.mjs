import { pathToFileURL } from "node:url";

export async function verifyHealth({
  fetchImpl = fetch,
  expectedCommit = process.env.EXPECTED_WORKER_COMMIT,
  timeoutMs = 300_000,
  intervalMs = 15_000,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  onAttempt = (attempt, detail) => console.log(`Health attempt ${attempt}: ${detail}`),
} = {}) {
  if (!expectedCommit) throw new Error("EXPECTED_WORKER_COMMIT is required.");
  const url = "https://irpa-google-drive-gateway.irpa-governance.workers.dev/health";
  const deadline = now() + timeoutMs;
  let attempt = 0;
  let lastError = "No health response received.";

  while (true) {
    attempt += 1;
    let attemptReported = false;
    try {
      const response = await fetchImpl(url, { headers: { accept: "application/json" } });
      if (!response.ok) {
        onAttempt(attempt, `observed HTTP=${response.status}, health payload unavailable; expected commit=${expectedCommit}, V2=false, mode=disabled, canaryCount=0`);
        attemptReported = true;
        throw new Error(`HTTP ${response.status}`);
      }
      const health = await response.json();
      onAttempt(attempt, `observed HTTP=${response.status}, commit=${String(health?.commit)}, V2=${String(health?.documentPathwayV2Enabled)}, mode=${String(health?.documentPathwayV2Mode)}, canaryCount=${String(health?.documentPathwayV2CanaryCount)}, governanceEnforced=${String(health?.documentGovernanceEnforced)}; expected commit=${expectedCommit}, V2=false, mode=disabled, canaryCount=0, governanceEnforced=false`);
      attemptReported = true;
      if (health?.ok !== true) throw new Error("Health response did not report ok:true.");
      if (health?.storageProvider !== "Google Drive") throw new Error("Health response storage provider mismatch.");
      if (health?.documentIssuanceModuleEnabled !== true) throw new Error("Document issuance module must remain enabled for this production release.");
      if (health?.documentPathwayV2Enabled !== false) throw new Error("Document V2 must remain disabled for this production release.");
      if (health?.documentPathwayV2Mode !== "disabled") throw new Error("Document V2 mode must be exactly disabled.");
      if (health?.documentPathwayV2CanaryCount !== 0) throw new Error("Document V2 canary UID count must be zero in disabled mode.");
      if (health?.documentGovernanceEnforced !== false) throw new Error("Document governance enforcement must remain OFF for this production release.");
      if (health?.commit !== expectedCommit) {
        throw new Error(`Commit mismatch: expected ${expectedCommit}; received ${String(health?.commit)}.`);
      }
      return { attempts: attempt, commit: health.commit };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (!attemptReported) onAttempt(attempt, `observed error=${lastError}; expected commit=${expectedCommit}, V2=false, mode=disabled, canaryCount=0`);
    }
    const remaining = deadline - now();
    if (remaining <= 0) {
      throw new Error(`Production Worker health verification failed after ${attempt} attempts over ${timeoutMs}ms: ${lastError}`);
    }
    await sleepImpl(Math.min(intervalMs, remaining));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyHealth().then(({ attempts, commit }) => {
    console.log(`Production Worker health verified after ${attempts} attempt(s): ${commit}`);
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
