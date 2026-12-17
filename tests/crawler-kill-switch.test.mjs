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
