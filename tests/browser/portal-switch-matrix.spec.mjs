import { test } from "@playwright/test";
import fs from "node:fs";

const accounts = [
  ["Executive Director","irpa-startup-director@example.test"],
  ["Board Member","irpa-startup-board@example.test"],
  ["Dual-role","irpa-browser-fixture-two-role@example.test"],
  ["Multi-role Administrator","irpa-browser-fixture-multi-role@example.test"],
  ["No-role","irpa-browser-fixture-no-role@example.test"]
];
const password = "FixtureOnly-Authority-2026!";
const failures = [];
const coverage = [];
let matrixCompleted = false;
let reportWritten = false;
let currentAccount = "";
function writeMatrixReport(){
  if(reportWritten)return;
  fs.mkdirSync("reports",{recursive:true});
  const lines=["# Portal-switch matrix","","- Environment: isolated Firebase Auth and Firestore emulators; no production data.","- Failure count: "+failures.length,"","## Coverage",...coverage.map(x=>"- **"+x.account+"**: "+(x.portals.join(", ")||"No visible portals")),"","## Failures",...(failures.length?failures.map((x,i)=>(i+1)+". **"+x.account+"** | "+x.from+" → "+x.to+" | "+String(x.error).replace(/\\n/g," ").slice(0,1000)+" | route: "+x.route+" | status: "+x.status):["0 failures."]),""] ;
  fs.writeFileSync("reports/portal-switch-matrix.md",lines.join("\\n"));
  fs.writeFileSync("reports/portal-switch-matrix.json",JSON.stringify({failures,coverage,matrixCompleted},null,2)+"\\n");
  reportWritten=true;
}

test("capture every visible portal transition and five rapid switches", async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  for (const [account,email] of accounts) {\n    currentAccount=account;
    const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("console", m => { if (m.type() === "error") errors.push({kind:"console",message:m.text()}); });
    page.on("pageerror", e => errors.push({kind:"pageerror",message:e.stack || e.message}));
    page.on("requestfailed", r => errors.push({kind:"requestfailed",route:new URL(r.url()).pathname,status:"network-error",message:r.failure()?.errorText || "request failed"}));
    page.on("response", r => { if (r.status() >= 400) errors.push({kind:"http",route:new URL(r.url()).pathname,status:r.status(),message:r.statusText()}); });
    try {
      await page.goto("/");
      await page.locator('.auth-card input[type="email"]').fill(email);
      await page.locator('.auth-card input[type="password"]').fill(password);
      await page.getByRole("button",{name:"Sign In Securely"}).click();
      const gate=page.locator(".authority-capacity-gate");
      const gateVisible = fixture.account === "No-role" ? false : await gate.waitFor({state:"visible",timeout:45000}).then(()=>true).catch(()=>false);
      if (gateVisible) {
        const choices=gate.getByRole("radio");
        if (account === "Multi-role Administrator") { const adminChoice=gate.getByRole("radio",{name:/Administrator/i}); if(await adminChoice.count()) await adminChoice.click(); else if(await choices.count()) await choices.first().click(); } else if (account === "Dual-role") { const edChoice=gate.getByRole("radio",{name:/Executive Director/i}); if(await edChoice.count()) await edChoice.click(); else if(await choices.count()) await choices.first().click(); } else if (await choices.count()) await choices.first().click();
        await gate.getByRole("button",{name:"Enter Authorized Pathway"}).click();
      }
      await page.locator(".app-shell").waitFor({state:"visible",timeout:30000}).catch(()=>{});
      await page.waitForTimeout(1000);
      const portals=await page.locator(".sidebar .nav-item").evaluateAll(nodes=>nodes.filter(n=>getComputedStyle(n).display!=="none"&&n.getBoundingClientRect().width>0).map(n=>(n.innerText||"").trim()).filter(Boolean)).catch(()=>[]);
      const labels=[...new Set(portals)];
      coverage.push({account,portals:labels});
      for (const e of errors.splice(0)) failures.push({account,from:"initial-load",to:"portal navigation",error:e.message,route:e.route||page.url(),status:e.status||e.kind});
      const select=async label=>{
        const item=page.locator(".sidebar .nav-item").filter({hasText:label}).first();
        if(await item.count()){await item.click({timeout:6000});return true;}
        const search=page.getByRole("combobox",{name:"Find a portal or profile"});
        if(await search.count()){await search.fill(label);const option=page.getByRole("option").filter({hasText:label}).first();if(await option.count()){await option.click({timeout:6000});return true;}}
        return false;
      };
      if(!labels.length && account!=="No-role") failures.push({account,from:"gateway",to:"portal list",error:"No visible portal navigation",route:"/",status:"DOM"});
      for(const from of labels){
        if(!await select(from)){failures.push({account,from,to:from,error:"Source portal not selectable",route:"/",status:"DOM"});continue;}
        for(const to of labels){
          if(to===from)continue;
          const start=errors.length;
          try{
            const ok=await select(to);await page.waitForTimeout(200);
            const outlet=await page.locator("[data-active-portal-content]").count();
            const heading=await page.locator(".topbar h2").innerText().catch(()=>"");
            const blank=await page.locator(".content-area").innerText().catch(()=>"");
            if(!ok||!outlet||!heading||!blank.trim()) failures.push({account,from,to,error:"Portal transition failed or rendered blank outlet",route:page.url(),status:"DOM"});
            for(const e of errors.slice(start)) failures.push({account,from,to,error:e.message,route:e.route||page.url(),status:e.status||e.kind});
          }catch(e){failures.push({account,from,to,error:e.stack||e.message,route:page.url(),status:"exception"});}
        }
      }
      if(labels.length){
        const start=Date.now();
        for(let n=0;n<5;n++){
          const to=labels[n%labels.length],before=errors.length;
          try{if(!await select(to))throw new Error("Rapid switch target unavailable");await page.waitForTimeout(20);if(!await page.locator("[data-active-portal-content]").count())throw new Error("Portal outlet disappeared");}
          catch(e){failures.push({account,from:"rapid-switch",to,error:e.message,route:page.url(),status:"exception"});}
          for(const e of errors.slice(before)) failures.push({account,from:"rapid-switch",to,error:e.message,route:e.route||page.url(),status:e.status||e.kind});
        }
        if(Date.now()-start>3000)failures.push({account,from:"rapid-switch",to:"five transitions",error:"Five switches exceeded three seconds",route:page.url(),status:"timing"});
      }
    }catch(e){failures.push({account,from:"sign-in",to:"matrix",error:e.stack||e.message,route:page.url(),status:"setup"});}
    finally{await context.close().catch(()=>{});}
  }
  matrixCompleted=true;
  writeMatrixReport();
  if(failures.length) throw new Error("Portal-switch matrix recorded "+failures.length+" failure(s); see reports/portal-switch-matrix.md");
});
test.afterAll(()=>{
  if(!matrixCompleted) failures.push({account:currentAccount||"unknown",from:"matrix",to:"completion",error:"Matrix interrupted before all accounts and portal pairs completed.",route:"unknown",status:"incomplete"});
  writeMatrixReport();
});
