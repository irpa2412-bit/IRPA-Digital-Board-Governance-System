import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { SourceMapConsumer } from "source-map";
import { authorityRegistry } from "../../drive-gateway/src/authorityRegistry.mjs";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";

const fixtures = [
  {label:"board member",email:"irpa-startup-board@example.test",password:"FixtureOnly-Authority-2026!"},
  {label:"director",email:"irpa-startup-director@example.test",password:"FixtureOnly-Authority-2026!"},
  {label:"staff",email:"irpa-startup-staff@example.test",password:"FixtureOnly-Authority-2026!"},
  {label:"no-role account",email:"irpa-startup-no-role@example.test",password:"FixtureOnly-Authority-2026!"}
];
const sourceMaps = new Map();
for (const file of fs.readdirSync("dist/assets").filter(name => name.endsWith(".js.map"))) {
  sourceMaps.set("/assets/"+file.slice(0,-4), JSON.parse(fs.readFileSync(path.resolve("dist/assets",file),"utf8")));
}
async function mapLocation(url,line,column) {
  if (!url || !line) return null;
  try {
    const raw = sourceMaps.get(new URL(url).pathname);
    if (!raw) return null;
    const consumer = await new SourceMapConsumer(raw);
    const original = consumer.originalPositionFor({line,column:Math.max(0,(column||1)-1)});
    consumer.destroy?.();
    return original;
  } catch { return null; }
}
async function mappedStack(stack) {
  const match = String(stack||"").match(/(https?:\/\/[^\s)]+\.js):(\d+):(\d+)/);
  if (!match) return null;
  return {generated:{url:match[1],line:Number(match[2]),column:Number(match[3])},source:await mapLocation(match[1],Number(match[2]),Number(match[3]))};
}
for (const fixture of fixtures) {
  test(`authenticated startup is clean for ${fixture.label}`, async ({page}) => {
    const errors = [];
    const external = [];
    page.on("pageerror", error => errors.push({kind:"pageerror",message:error.stack||error.message}));
    page.on("console", message => {
      if (message.type()!=="error") return;
      const location=message.location();
      if (message.text().includes("Failed to load resource: net::ERR_FAILED") && location.url && !location.url.startsWith("http://127.0.0.1:4174/")) return;
      errors.push({kind:"console",message:message.text(),location});
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (["localhost","127.0.0.1"].includes(url.hostname)) return route.continue();
      if (url.hostname==="cdnjs.cloudflare.com" && url.pathname.includes("font-awesome")) {
        return route.fulfill({status:200,contentType:"text/css",body:""});
      }
      if (url.pathname==="/api/auth/password-attempt-state" || url.pathname==="/api/auth/password-attempt-clear") {
        return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:true})});
      }
      external.push(url.href);
      return route.abort();
    });
    const authorityTitles = fixture.label === "board member" ? ["Board Member"]
      : fixture.label === "director" ? ["Executive Director"]
      : fixture.label === "staff" ? ["Programme Officer"] : [];
    await mockAccessAuthoritySession(page, authorityRegistry.filter(authority => authorityTitles.includes(authority.title)));
    await page.route("**/api/invitations/session-state", route => route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,session:null})}));
    await page.goto("/");
    await page.locator('.auth-card input[type="email"]').fill(fixture.email);
    await page.locator('.auth-card input[type="password"]').fill(fixture.password);
    await page.getByRole("button",{name:"Sign In Securely"}).click();
    await page.waitForTimeout(1500);
    for (const error of errors) {
      let source = null;
      source = await mappedStack(error.message);
      if (!source && error.location?.url) source = await mapLocation(error.location.url,error.location.lineNumber,error.location.columnNumber);
      console.log("STARTUP_ROLE_DIAGNOSTIC "+JSON.stringify({scenario:fixture.label,...error,source}));
    }
    const state = await page.locator("body").innerText();
    console.log("STARTUP_ROLE_STATE "+JSON.stringify({scenario:fixture.label,url:page.url(),body:state.slice(0,2500),externalRequestsBlocked:external.length}));
    console.log("STARTUP_ROLE_SUMMARY "+JSON.stringify({scenario:fixture.label,consoleErrors:errors.filter(e=>e.kind==="console").length,pageErrors:errors.filter(e=>e.kind==="pageerror").length,externalRequestsBlocked:external.length}));
    const authorityGate = page.locator(".authority-capacity-gate");
    await expect(page.locator(".app-shell"),"authenticated user must reach the permitted workspace shell without a startup crash").toBeVisible({timeout:10000});
    await expect(authorityGate).toHaveCount(0);
    await expect(page.getByText("The workspace encountered a startup error.",{exact:false})).toHaveCount(0);
    expect(errors,"browser console and uncaught errors must be empty").toEqual([]);
  });
}
