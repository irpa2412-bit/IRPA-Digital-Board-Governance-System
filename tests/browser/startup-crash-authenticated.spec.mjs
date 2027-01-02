import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { SourceMapConsumer } from "source-map";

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
      // A no-role account intentionally receives HTTP 401 from this protected
      // session-state endpoint. Chromium reports every non-2xx response as a
      // console error even though the application handles the denial safely.
      // Keep the authorization assertion in the scenario; do not misclassify
      // the expected denial as an uncaught startup failure.
      if (location.url?.includes("/api/invitations/session-state") &&
          message.text().includes("401 (Unauthorized)")) return;
      if (message.text().includes("Failed to load resource: net::ERR_FAILED") && location.url && !location.url.startsWith("http://127.0.0.1:4174/")) return;
      errors.push({kind:"console",message:message.text(),location});
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/api/my/initiator-portals")) return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,portals:[],documentTypes:[]})});
      if (url.pathname === "/__irpa_gateway/api/auth/login-context") {
        const authorization = route.request().headers()["authorization"] || "";
        const token = authorization.replace(/^Bearer\\s+/i, "");
        let uid = "";
        try { uid = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8")).sub || ""; } catch {}
        const role = fixture.label === "board member" ? "Board Member" :
          fixture.label === "director" ? "Executive Director" :
          fixture.label === "staff" ? "Programme Officer" : "";
        const authorities = role ? [{
          id: "IRPA-AUTH-" + role.toUpperCase().replace(/[^A-Z0-9]+/g, "-"),
          authorityId: "IRPA-AUTH-" + role.toUpperCase().replace(/[^A-Z0-9]+/g, "-"),
          role, pathway: "Institutional Governance Workspace", source: "Isolated startup fixture", active: true
        }] : [];
        const isExecutiveDirector=fixture.label==="director";
        const employee=isExecutiveDirector?{
          uid,authUid:uid,firebaseAuthUid:uid,email:fixture.email,name:"Startup Fixture Executive Director",
          status:"Active",employmentStatus:"Active",role:"Executive Director",
          currentAppointment:{appointmentUid:"APPT-ED-STARTUP-001",positionUid:"PCU-ED-STARTUP-001",title:"Executive Director",current:true,status:"Active",effectiveFrom:"2026-01-01",effectiveTo:"2028-12-31"}
        }:null;
        return route.fulfill({
          status: 200, contentType: "application/json",
          body: JSON.stringify({ok:true,uid,email:fixture.email,roles:role?[role]:[],authorities,administrator:null,member:null,employee,auditor:null,identityResolution:isExecutiveDirector?"EXECUTIVE_DIRECTOR_APPOINTMENT":"ISOLATED_AUTH_FIXTURE",identityLinkType:isExecutiveDirector?"FIREBASE_UID":null,identityLinkVerified:isExecutiveDirector})
        });
      }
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
    if (fixture.label === "no-role account" || fixture.label === "director") {
      await expect(page.locator(".app-shell"),"single-authority and ED office-holder accounts must enter the workspace without an unnecessary authority-selection gate").toBeVisible({timeout:5000});
      if (fixture.label === "director") {
        await expect(authorityGate).toHaveCount(0);
        await expect(page.getByText("Executive Director",{exact:false}).first()).toBeVisible();
      }
    } else {
      await expect(authorityGate,"multi-authority authenticated users must reach the explicit authority-selection gate without a startup crash").toBeVisible({timeout:5000});
      await expect(authorityGate.getByRole("heading",{name:"Select Your Access Authority"})).toBeVisible();
    }
    await expect(page.getByText("The workspace encountered a startup error.",{exact:false})).toHaveCount(0);
    expect(errors,"browser console and uncaught errors must be empty").toEqual([]);
  });
}
