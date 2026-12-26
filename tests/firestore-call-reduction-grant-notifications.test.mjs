import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("grant notifications consume the grant portal's existing snapshot instead of opening a duplicate listener", () => {
  const app = read("../src/App.jsx");
  const grant = read("../src/pages/GrantIntelligencePortal.jsx");
  const notifications = read("../src/components/GrantOpportunityNotifications.jsx");

  assert.doesNotMatch(app, /import GrantOpportunityNotifications from/);
  assert.doesNotMatch(app, /<GrantOpportunityNotifications\s*\/>/);
  assert.match(grant, /import GrantOpportunityNotifications from ["']\.\.\/components\/GrantOpportunityNotifications(?:\.jsx)?["']/);
  assert.match(grant, /<GrantOpportunityNotifications\s+opportunities=\{records\}\s+uid=\{uid\}\s*\/>/);
  assert.doesNotMatch(notifications, /from ["']firebase\/firestore["']/);
  assert.doesNotMatch(notifications, /onSnapshot\s*\(/);
  assert.match(notifications, /function GrantOpportunityNotifications\(\{\s*opportunities\s*=\s*\[\]\s*,\s*uid\s*=\s*""\s*\}/);
  assert.match(notifications, /\[uid,\s*opportunities\]/);
});
