import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("grant notification listener is mounted only while Grant Intelligence is active", () => {
  const app = read("../src/App.jsx");
  const notifications = read("../src/components/GrantOpportunityNotifications.jsx");

  assert.match(app, /active==="Grant Intelligence & Funding Opportunities"&&<GrantOpportunityNotifications\s*\/>/);
  assert.equal((app.match(/<GrantOpportunityNotifications\s*\/>/g) || []).length, 1);
  assert.match(notifications, /onSnapshot\(collection\(db,"grantOpportunities"\)/);
  assert.match(notifications, /return\(\)=>\{active=false;unsubscribe\(\)\}/);
});
