const fs = require("node:fs");
const { GoogleAuth } = require("google-auth-library");

const PROJECT_ID = "irpa-digital-board-governance";
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
if (serviceAccount.project_id !== PROJECT_ID) throw new Error("FIRESTORE_METRICS_SERVICE_ACCOUNT_PROJECT_MISMATCH");

const end = new Date();
const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
const interval = { startTime: start.toISOString(), endTime: end.toISOString() };
const filters = [
  {
    name: "firestore_quota_usage",
    filter: 'metric.type = "serviceruntime.googleapis.com/quota/allocation/usage" AND resource.type = "consumer_quota" AND resource.labels.service = "firestore.googleapis.com"'
  },
  {
    name: "firestore_quota_limit",
    filter: 'metric.type = "serviceruntime.googleapis.com/quota/allocation/limit" AND resource.type = "consumer_quota" AND resource.labels.service = "firestore.googleapis.com"'
  },
  {
    name: "firestore_document_reads",
    filter: 'metric.type = "firestore.googleapis.com/document/read_count"'
  },
  {
    name: "firestore_document_writes",
    filter: 'metric.type = "firestore.googleapis.com/document/write_count"'
  }
];

function latestValue(series) {
  const point = series.points?.[0];
  if (!point) return null;
  const value = point.value || {};
  return value.int64Value ?? value.doubleValue ?? value.distributionValue?.count ?? null;
}

async function main() {
  const auth = new GoogleAuth({
    credentials: serviceAccount,
    scopes: ["https://www.googleapis.com/auth/monitoring.read"]
  });
  const client = await auth.getClient();
  const access = await client.getAccessToken();
  const token = typeof access === "string" ? access : access?.token;
  if (!token) throw new Error("FIRESTORE_METRICS_ACCESS_TOKEN_UNAVAILABLE");

  const report = [];
  for (const item of filters) {
    const url = new URL("https://monitoring.googleapis.com/v3/projects/" + PROJECT_ID + "/timeSeries");
    url.searchParams.set("filter", item.filter);
    url.searchParams.set("interval.startTime", interval.startTime);
    url.searchParams.set("interval.endTime", interval.endTime);
    url.searchParams.set("view", "FULL");
    url.searchParams.set("pageSize", "100");
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const status = response.status;
      report.push({ metric: item.name, status: "UNAVAILABLE", http: status, reason: detail.error?.status || detail.error?.message || "No detail returned" });
      continue;
    }
    const data = await response.json();
    const series = (data.timeSeries || []).map(row => ({
      metricLabels: row.metric?.labels || {},
      resourceLabels: row.resource?.labels || {},
      latestValue: latestValue(row)
    }));
    report.push({ metric: item.name, status: series.length ? "READ" : "NO_SERIES", seriesCount: series.length, series: series.slice(0, 20) });
  }

  const output = {
    projectId: PROJECT_ID,
    window: { start: interval.startTime, end: interval.endTime },
    accessMode: "read-only existing service account; no Firestore data writes",
    metrics: report
  };
  const json = JSON.stringify(output, null, 2);
  console.log("FIRESTORE_QUOTA_METRICS=" + JSON.stringify(output));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "### Firestore quota and usage metrics (read-only)",
      "- Project: " + PROJECT_ID,
      "- Window: last 24 hours",
      "- Data writes by this metrics step: none",
      ...report.map(row => "- " + row.metric + ": " + row.status + (row.http ? " (HTTP " + row.http + ")" : "") + (row.seriesCount !== undefined ? "; series=" + row.seriesCount : "")),
      "",
      "```json",
      json,
      "```",
      ""
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
  }
  if (report.some(row => row.status === "UNAVAILABLE")) {
    console.warn("FIRESTORE_QUOTA_METRICS_PARTIAL: one or more Monitoring metrics were not readable with the existing service account.");
  }
}

main().catch(error => {
  console.error("FIRESTORE_QUOTA_METRICS_FAILED " + (error?.message || String(error)));
  process.exitCode = 1;
});
