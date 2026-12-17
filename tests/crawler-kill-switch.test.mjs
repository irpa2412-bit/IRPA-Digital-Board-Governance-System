import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Firebase grant crawler scheduled handler exits before the runner unless explicitly enabled", async () => {
  const source = await read("functions/grantCrawler.js");
  assert.match(source, /async \(\) => \{\s*if \(process\.env\.CRAWLERS_ENABLED !== "true"\) return \{ ok: true, skipped: true, reason: "CRAWLERS_ENABLED=false" \ };\s*return runGrantCrawler\("scheduled"\);/);
});

test("daily MFA audit scheduled handler exits before any audit work unless explicitly enabled", async () => {
  const source = await read("functions/mfaSecurityAudit.js");
  assert.match(source, /async \(\) => \{\s*if \(process\.env\.CRAWLERS_ENABLED !== "true"\) return \{ ok: true, skipped: true, reason: "CRAWLERS_ENABLED=false" \ };\s*return runMfaSecurityAudit/);
});

test("legacy Cloudflare grant crawler exits before scheduling work and has no cron", async () => {
  const [source, config] = await Promise.all([read("cloudflare/grant-crawler/src/index.js"), read("cloudflare/grant-crawler/wrangler.toml")]);
  assert.match(source, /scheduled\(controller,env,ctx\)\{if\(env\.CRAWLERS_ENABLED!=="true"\)return;ctx\.waitUntil\(runCrawler/);
  assert.match(config, /CRAWLERS_ENABLED = "false"/);
  assert.match(config, /\[triggers\]\s+crons = \[\]/);
});

test("Firebase scheduled crawler kill switch defaults off", async () => {
  const env = await read("functions/.env");
  assert.match(env, /^CRAWLERS_ENABLED=false\s*$/);
});

test("grant opportunity UI uses bounded one-time pages and manual refresh instead of global listeners", async () => {
  const [portal, notifications] = await Promise.all([
    read("src/pages/GrantIntelligencePortal.jsx"),
    read("src/components/GrantOpportunityNotifications.jsx")
  ]);
  assert.match(portal, /orderBy\("createdAt","desc"\),limit\(50\)/);
  assert.match(portal, /Refresh records/);
  assert.doesNotMatch(portal, /onSnapshot\(collection\(db,"grantOpportunities"\)/);
  assert.match(notifications, /orderBy\("createdAt","desc"\),limit\(50\)/);
  assert.doesNotMatch(notifications, /onSnapshot/);
});

test("PCU registers use bounded one-time reads and an administrator-only manual refresh", async () => {
  const source = await read("src/pages/PortalsControlUnit.jsx");
  assert.doesNotMatch(source, /onSnapshot/);
  assert.match(source, /getDocs\(query\(collection\(db,base,"nodes"\),limit\(100\)\)\)/);
  assert.match(source, /if\(!isAdmin\|\|!user\?\.uid\)return/);
  assert.match(source, /onClick=\{refreshPcuRegisters\}/);
});
