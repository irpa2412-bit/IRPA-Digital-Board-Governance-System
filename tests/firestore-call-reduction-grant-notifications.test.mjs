import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldShowGrantOpportunityNotifications } from "../src/components/grantNotificationPolicy.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("grant notification listener scoping is opt-in and preserves legacy behavior when disabled", () => {
  const app = read("../src/App.jsx");
  const notifications = read("../src/components/GrantOpportunityNotifications.jsx");

  assert.match(app, /VITE_GRANT_NOTIFICATION_LISTENER_SCOPE_ENABLED/);
  assert.match(app, /shouldShowGrantOpportunityNotifications\(active,GRANT_NOTIFICATION_LISTENER_SCOPE_ENABLED\)/);
  assert.equal((app.match(/<GrantOpportunityNotifications\s*\/>/g) || []).length, 1);
  assert.equal(shouldShowGrantOpportunityNotifications("Dashboard", false), true);
  assert.equal(shouldShowGrantOpportunityNotifications("Finance Portfolio", false), true);
  assert.equal(shouldShowGrantOpportunityNotifications("Dashboard", true), false);
  assert.equal(shouldShowGrantOpportunityNotifications("Grant Intelligence & Funding Opportunities", true), true);
  assert.match(notifications, /onSnapshot\(collection\(db,"grantOpportunities"\)/);
  assert.match(notifications, /return\(\)=>\{active=false;unsubscribe\(\)\}/);
});
