import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("grant notification scope flag preserves the global listener by default and opts into active-portal scoping", () => {
  const app = read("../src/App.jsx");
  const notifications = read("../src/components/GrantOpportunityNotifications.jsx");

  assert.ok(app.includes('VITE_GRANT_NOTIFICATION_LISTENER_SCOPE_ENABLED === "true"'));
  assert.ok(app.includes('const shouldShowGrantOpportunityNotifications = activePortal => !GRANT_NOTIFICATION_LISTENER_SCOPE_ENABLED || activePortal === "Grant Intelligence & Funding Opportunities";'));
  assert.ok(app.includes("shouldShowGrantOpportunityNotifications(active)"));
  assert.equal((app.match(/<GrantOpportunityNotifications\s*\/>/g) || []).length, 1);
  assert.match(notifications, /onSnapshot\(collection\(db,"grantOpportunities"\)/);
  assert.match(notifications, /return\(\)=>\{active=false;unsubscribe\(\)\}/);
});
