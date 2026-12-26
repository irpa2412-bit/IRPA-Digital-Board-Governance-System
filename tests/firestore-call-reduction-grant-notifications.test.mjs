import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("grant notifications are portal-scoped and use a bounded one-shot read", () => {
  const app = read("../src/App.jsx");
  const notifications = read("../src/components/GrantOpportunityNotifications.jsx");

  assert.doesNotMatch(app, /import GrantOpportunityNotifications from/);
  assert.match(app, /active==="Grant Intelligence & Funding Opportunities"&&<GrantOpportunityNotifications\\s*\\/>/);
  assert.match(notifications, /getDocs\\(query\\(collection\\(db,"grantOpportunities"\\),orderBy\\("createdAt","desc"\\),limit\\(50\\)\\)\\)/);
  assert.doesNotMatch(notifications, /onSnapshot\\s*\\(/);
  assert.doesNotMatch(notifications, /setInterval\\s*\\(/);
  assert.match(notifications, /\\[uid\\]/);
});
