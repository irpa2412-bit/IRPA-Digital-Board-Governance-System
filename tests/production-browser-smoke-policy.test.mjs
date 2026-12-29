import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(new URL("../.github/workflows/production-browser-smoke.yml", import.meta.url), "utf8");

test("production browser smoke is public-only and never enters authenticated signing routes", () => {
  assert.match(workflow, /https:\/\/irpa-digital-board-governance\.web\.app\//);
  assert.match(workflow, /https:\/\/irpa-digital-board-governance-frontend\.irpa-governance\.workers\.dev\//);
  assert.match(workflow, /signingPathChecked: false/);
  assert.match(workflow, /production authentication is outside the approved go-live scope/);
  assert.doesNotMatch(workflow, /Open Signing Workspace/);
  assert.doesNotMatch(workflow, /signed-in Documents/);
});
