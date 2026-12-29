import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const script = readFileSync(new URL("../functions/scripts/audit-research-field-sources.cjs", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../.github/workflows/research-field-source-audit.yml", import.meta.url), "utf8");
const preview = readFileSync(new URL("../.github/workflows/firestore-production-preview.yml", import.meta.url), "utf8");

test("production field-source audit performs Firestore reads only", () => {
  assert.match(script, /\.get\(\)/);
  // Scope write checks to Firestore handles. The audit uses ordinary in-memory
  // Map.set() and Set.add() to aggregate metadata, which are not database writes.
  assert.doesNotMatch(
    script,
    /\b(?:db|collection|query|page|snapshot|documentRef|docRef|batch)\s*\.\s*(?:set|create|update|delete|add|commit)\s*\(/i
  );
  assert.doesNotMatch(script, /\bbatch\s*\(|\brunTransaction\s*\(/);
});

test("audit output is aggregate metadata and field names, not record content", () => {
  assert.match(script, /recordCount/);
  assert.match(script, /topLevelFieldNames/);
  assert.match(script, /valuesFieldNames/);
  assert.match(script, /gpsMetadataCount/);
  assert.match(script, /consentFieldPresenceCounts/);
  assert.match(script, /restrictionFieldPresenceCounts/);
  assert.match(script, /safeFieldName/);
  assert.doesNotMatch(script, /process\.stdout\.write\([^\n]*(snapshot\.id|data\.name|data\.email|data\.phone|data\.notes)/i);
  assert.match(script, /Firestore read error code/);
});

test("production audit workflow uses a dedicated read-only identity and does not deploy", () => {
  assert.match(workflow, /FIREBASE_READONLY_AUDIT_SERVICE_ACCOUNT/);
  assert.match(workflow, /environment: production-readonly/);
  assert.doesNotMatch(
    workflow,
    /^\s*(?:firebase-tools|firebase|gcloud firestore|gcloud alpha firestore|gcloud beta firestore|firebaserules)\s+.*\b(?:deploy|create|update|delete)\b/im
  );
  assert.match(workflow, /set -euo pipefail/);
});

test("Firestore preview is a separate read-only workflow using the dedicated read-only identity", () => {
  assert.match(preview, /FIREBASE_READONLY_AUDIT_SERVICE_ACCOUNT/);
  assert.match(preview, /environment: production-readonly/);
  assert.match(preview, /GET\/LIST only/);
  // Match executable mutation commands, not the workflow's own grep guard text.
  assert.doesNotMatch(
    preview,
    /^\s*(?:firebase-tools|firebase|gcloud firestore|gcloud alpha firestore|gcloud beta firestore|firebaserules)\s+.*\b(?:deploy|create|update|delete)\b/im
  );
});
