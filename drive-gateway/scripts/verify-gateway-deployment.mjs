import fs from "node:fs";
import { pathToFileURL } from "node:url";

const HEALTH_URL = "https://irpa-google-drive-gateway.irpa-governance.workers.dev/health";

function deploymentSnapshot(payload) {
  const deployment = payload?.result?.deployments?.[0] ?? null;
  const versions = Array.isArray(deployment?.versions) ? deployment.versions : [];
  const activeVersions = versions.filter((version) => Number(version?.percentage) > 0);
  return {
    apiSuccess: payload?.success === true,
    deploymentId: deployment?.id ?? null,
    activeVersionCount: activeVersions.length,
    activeVersionIds: activeVersions.map((version) => version?.version_id ?? null),
    activePercentages: activeVersions.map((version) => Number(version?.percentage)),
    activeVersionId: activeVersions.length === 1 ? activeVersions[0]?.version_id ?? null : null,
    activePercentage: activeVersions.length === 1 ? Number(activeVersions[0]?.percentage) : null,
  };
}

function healthSnapshot(health) {
  return {
    ok: health?.ok,
    environment: health?.environment,
    commit: health?.commit,
    documentPathwayV2Enabled: health?.documentPathwayV2Enabled,
    documentPathwayV2Mode: health?.documentPathwayV2Mode,
    documentPathwayV2CanaryCount: health?.documentPathwayV2CanaryCount,
    documentIssuanceModuleEnabled: health?.documentIssuanceModuleEnabled,
    documentGovernanceEnforced: health?.documentGovernanceEnforced,
  };
}

export async function verifyGatewayDeployment({
  fetchImpl = fetch,
  expectedCommit = process.env.EXPECTED_WORKER_COMMIT,
  expectedVersionId = process.env.EXPECTED_WORKER_VERSION_ID,
  accountId = process.env.CLOUDFLARE_ACCOUNT_ID,
  apiToken = process.env.CLOUDFLARE_API_TOKEN,
  timeoutMs = 300_000,
  intervalMs = 15_000,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  onAttempt = (attempt, detail) => console.log("Gateway final verification attempt " + attempt + ": " + detail),
} = {}) {
  if (!expectedCommit) throw new Error("EXPECTED_WORKER_COMMIT is required.");
  if (!expectedVersionId) throw new Error("EXPECTED_WORKER_VERSION_ID is required.");
  if (!accountId) throw new Error("CLOUDFLARE_ACCOUNT_ID is required.");
  if (!apiToken) throw new Error("CLOUDFLARE_API_TOKEN is required.");
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new Error("timeoutMs must be a non-negative finite number.");
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) throw new Error("intervalMs must be a positive finite number.");

  const deploymentsUrl = "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(accountId) +
    "/workers/scripts/irpa-google-drive-gateway/deployments";
  const deadline = now() + timeoutMs;
  const requestOptions = (headers) => ({
    headers,
    signal: AbortSignal.timeout(Math.max(1, Math.min(15_000, deadline - now()))),
  });
  const apiHeaders = { authorization: "Bearer " + apiToken, accept: "application/json" };
  let attempt = 0;
  let lastError = "No verification response received.";

  while (true) {
    attempt += 1;
    const observed = { deploymentBefore: null, health: null, deploymentAfter: null };
    try {
      const beforeResponse = await fetchImpl(deploymentsUrl, requestOptions(apiHeaders));
      if (!beforeResponse.ok) throw new Error("Cloudflare deployment API before health returned HTTP " + beforeResponse.status + ".");
      observed.deploymentBefore = deploymentSnapshot(await beforeResponse.json());

      const healthResponse = await fetchImpl(HEALTH_URL, requestOptions({ accept: "application/json" }));
      if (!healthResponse.ok) throw new Error("Gateway health endpoint returned HTTP " + healthResponse.status + ".");
      const health = await healthResponse.json();
      observed.health = healthSnapshot(health);

      const afterResponse = await fetchImpl(deploymentsUrl, requestOptions(apiHeaders));
      if (!afterResponse.ok) throw new Error("Cloudflare deployment API after health returned HTTP " + afterResponse.status + ".");
      observed.deploymentAfter = deploymentSnapshot(await afterResponse.json());

      const before = observed.deploymentBefore;
      const after = observed.deploymentAfter;
      const failures = [];

      for (const [label, snapshot] of [["before", before], ["after", after]]) {
        if (snapshot.apiSuccess !== true) failures.push("Cloudflare deployment API " + label + " response was not successful");
        if (!snapshot.deploymentId) failures.push("deployment " + label + " ID was missing");
        if (snapshot.activeVersionCount !== 1) failures.push("deployment " + label + " had " + snapshot.activeVersionCount + " active Worker versions; expected exactly one");
        if (snapshot.activePercentage !== 100) failures.push("deployment " + label + " active traffic was " + String(snapshot.activePercentage) + "%; expected 100%");
        if (snapshot.activeVersionId !== expectedVersionId) failures.push("deployment " + label + " active version was " + String(snapshot.activeVersionId) + "; expected " + expectedVersionId);
      }

      if (before.deploymentId !== after.deploymentId) failures.push("active deployment changed during the health check");
      if (before.activeVersionId !== after.activeVersionId) failures.push("active Worker version changed during the health check");

      if (health.ok !== true) failures.push("health ok was not true");
      if (health.environment !== "production") failures.push("health environment was " + String(health.environment) + "; expected production");
      if (health.commit !== expectedCommit) failures.push("health commit was " + String(health.commit) + "; expected " + expectedCommit);
      if (health.documentPathwayV2Enabled !== false) failures.push("Document Pathway V2 enabled was not false");
      if (health.documentPathwayV2Mode !== "disabled") failures.push("Document Pathway V2 mode was not disabled");
      if (health.documentPathwayV2CanaryCount !== 0) failures.push("Document Pathway V2 canary count was not zero");
      if (health.documentIssuanceModuleEnabled !== true) failures.push("Document issuance module was not enabled");
      if (health.documentGovernanceEnforced !== false) failures.push("Document governance enforcement was not false");

      if (failures.length > 0) throw new Error(failures.join("; "));

      const detail = JSON.stringify({
        result: "PASS",
        expected: { commit: expectedCommit, workerVersionId: expectedVersionId, environment: "production", documentPathwayV2Enabled: false, documentPathwayV2Mode: "disabled", documentPathwayV2CanaryCount: 0, activeWorkerVersions: 1, activePercentage: 100 },
        observed,
      });
      onAttempt(attempt, detail);
      return {
        attempts: attempt,
        commit: health.commit,
        workerVersionId: after.activeVersionId,
        deploymentId: after.deploymentId,
        activePercentage: after.activePercentage,
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      const detail = JSON.stringify({
        result: "RETRY",
        expected: { commit: expectedCommit, workerVersionId: expectedVersionId, environment: "production", documentPathwayV2Enabled: false, documentPathwayV2Mode: "disabled", documentPathwayV2CanaryCount: 0, activeWorkerVersions: 1, activePercentage: 100 },
        observed,
        error: lastError,
      });
      onAttempt(attempt, detail);
    }

    const remaining = deadline - now();
    if (remaining <= 0) {
      throw new Error("Gateway final deployment verification failed after " + attempt + " attempts over " + timeoutMs + "ms: " + lastError);
    }
    await sleepImpl(Math.min(intervalMs, remaining));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyGatewayDeployment().then((result) => {
    const summary = [
      "### Verified production Gateway deployment",
      "- Commit: " + result.commit,
      "- Worker version ID: " + result.workerVersionId,
      "- Deployment ID: " + result.deploymentId,
      "- Active traffic: " + result.activePercentage + "%",
      "- Attempts: " + result.attempts,
      "- Document Pathway V2: disabled",
      "- Document Pathway V2 canary count: 0",
      "",
    ].join("\n");
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, [
        "commit=" + result.commit,
        "version_id=" + result.workerVersionId,
        "deployment_id=" + result.deploymentId,
        "active_percentage=" + result.activePercentage,
        "attempts=" + result.attempts,
        "",
      ].join("\n"));
    }
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log("PASS: exact Gateway commit, Worker version, stable 100% traffic and disabled pathway state verified after " + result.attempts + " attempt(s).");
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
