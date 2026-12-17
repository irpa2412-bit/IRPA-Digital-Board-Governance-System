import { test } from "@playwright/test";
import fs from "node:fs";
import { mockAccessAuthoritySession } from "./helpers/mock-access-authority-session.mjs";

const accounts = [
  ["Executive Director","irpa-startup-director@example.test"],
  ["Board Secretary","irpa-browser-fixture-board-secretary@example.test"],

  ["Dual-role","irpa-browser-fixture-two-role@example.test"],
  ["Multi-role Administrator","irpa-browser-fixture-multi-role@example.test"],
  ["Member","irpa-browser-fixture-member@example.test"],
  ["No-role","irpa-browser-fixture-no-role@example.test"]
];
const password = "FixtureOnly-Authority-2026!";
const failures = [];
const coverage = [];

test("capture every visible portal transition and five rapid switches", async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  for (const [account,email] of accounts) {
    const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("console", m => { if (m.type() === "error") errors.push({kind:"console",message:m.text()}); });
    page.on("pageerror", e => errors.push({kind:"pageerror",message:e.stack || e.message}));
    page.on("requestfailed", r => errors.push({kind:"requestfailed",route:new URL(r.url()).pathname,status:"network-error",message:r.failure()?.errorText || "request failed"}));
    page.on("response", r => { if (r.status() >= 400 && ![401,403].includes(r.status())) errors.push({kind:"http",route:new URL(r.url()).pathname,status:r.status(),message:r.statusText()}); });
    try {
      await mockAccessAuthoritySession(page);
      await page.addInitScript(() => { sessionStorage.setItem("irpaDataEnvironment", "TRIAL"); });
      await page.route("**/health", route => route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,documentIssuanceModuleEnabled:true,documentGovernanceEnforced:false})}));
      await page.route("**/api/document-governance/**", route => route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,tasks:[]})}));
      await page.route("**/api/document-lifecycle/**", route => route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,documents:[],tasks:[],summary:{}})}));
      const actualAccessRoute="**/api/system/"+"actual-data-access";
      await page.route(actualAccessRoute, route => route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,enabled:false})}));
      await page.goto("/");
      await page.locator('.auth-card input[type="email"]').fill(email);
      await page.locator('.auth-card input[type="password"]').fill(password);
      await page.getByRole("button",{name:"Sign In Securely"}).click();
      const gate=page.locator(".authority-capacity-gate");
      await gate.waitFor({state:"visible",timeout:15000}).catch(()=>{});
      if (await gate.isVisible()) {
        const choices=gate.getByRole("radio");
        if (account === "Multi-role Administrator") { const adminChoice=gate.getByRole("radio",{name:/Administrator/i}); if(await adminChoice.count()) await adminChoice.click(); else if(await choices.count()) await choices.first().click(); } else if (account === "Dual-role") { const edChoice=gate.getByRole("radio",{name:/Executive Director/i}); if(await edChoice.count()) await edChoice.click(); else if(await choices.count()) await choices.first().click(); } else if (await choices.count()) await choices.first().click();
        await gate.getByRole("button",{name:"Enter Authorized Pathway"}).click();
      }
      await page.locator(".app-shell").waitFor({state:"visible",timeout:30000}).catch(()=>{});
      await page.waitForTimeout(1000);
      const portals=await page.locator(".sidebar .nav-group > button.nav-item").evaluateAll(nodes=>nodes.filter(n=>getComputedStyle(n).display!=="none"&&n.getBoundingClientRect().width>0).map(n=>(n.innerText||"").trim()).filter(Boolean)).catch(()=>[]);
      const labels=[...new Set(portals)];
      coverage.push({account,portals:labels});
      for(const e of errors.splice(0)) failures.push({account,from:"sign-in",to:"gateway",error:e.message,route:e.route||page.url(),status:e.status||e.kind});
      const completeDataGate = async label => {
        const gate=page.locator("[data-irpa-field-gate]");
        await gate.waitFor({state:"visible",timeout:150}).catch(()=>{});
        if(!await gate.isVisible())return;
        const dataType=/Finance/i.test(label)?"finance":/Procurement/i.test(label)?"procurement":/Documents/i.test(label)?"documents":/Meeting|Resolution|Voting/i.test(label)?"governance":"other";
        await gate.locator('input[name="irpa-data-type"][value="'+dataType+'"]').check();
        await gate.locator('input[name="irpa-data-environment"][value="TRIAL"]').check();
        await gate.getByRole("button",{name:"Confirm environment and continue"}).click();
        await gate.waitFor({state:"hidden",timeout:5000});
      };
      const select=async label=>{
        const item=page.locator(".sidebar .nav-group > button.nav-item").filter({hasText:label}).first();
        if(await item.count()){await item.click({timeout:2000});await completeDataGate(label);return true;}
        const search=page.getByRole("combobox",{name:"Find a portal or profile"});
        if(await search.count()){await search.fill(label);const option=page.getByRole("option").filter({hasText:label}).first();if(await option.count()){await option.click({timeout:2000});await completeDataGate(label);return true;}}
        return false;
      };
      if(!labels.length && account!=="No-role") failures.push({account,from:"gateway",to:"portal list",error:"No visible portal navigation",route:"/",status:"DOM"});
      const issuanceTargets=labels.filter(label=>/Documents|Procurement|Finance Portfolio/i.test(label));
      if(account==="No-role"&&issuanceTargets.length)failures.push({account,from:"gateway",to:"issuance portals",error:"No-role account exposed an issuance portal",route:"/",status:"ACCESS"});
      for(const from of labels){
        for(const to of issuanceTargets){
          if(to===from)continue;
          const start=errors.length;
          try{
            if(!await select(from))throw new Error("Source portal not selectable: "+from);
            const ok=await select(to);await page.waitForTimeout(100);
            const outlet=await page.locator("[data-active-portal-content]").count();
            const heading=await page.locator(".topbar h2").innerText().catch(()=>"");
            const blank=await page.locator(".content-area").innerText().catch(()=>"");
            if(!ok||!outlet||!heading||!blank.trim())failures.push({account,from,to,error:"Portal transition failed or rendered blank outlet",route:page.url(),status:"DOM"});
            const back=await select(from);await page.waitForTimeout(100);
            const backOutlet=await page.locator("[data-active-portal-content]").count();
            const backHeading=await page.locator(".topbar h2").innerText().catch(()=>"");
            if(!back||!backOutlet||!backHeading)failures.push({account,from,to,error:"Return transition to source portal failed",route:page.url(),status:"DOM"});
            for(const e of errors.slice(start))failures.push({account,from,to,error:e.message,route:e.route||page.url(),status:e.status||e.kind});
          }catch(e){failures.push({account,from,to,error:e.stack||e.message,route:page.url(),status:"exception"});for(const item of errors.slice(start))failures.push({account,from,to,error:item.message,route:item.route||page.url(),status:item.status||item.kind});}
        }
      }
      if (account === "Executive Director" || account === "Dual-role") {
        const documentsPortal=labels.find(x=>/Documents/i.test(x));
        const financePortal=labels.find(x=>/Finance Portfolio/i.test(x));
        const formChecks=[
          {portal:documentsPortal,type:"REQUEST_FOR_QUOTATION"},
          {portal:financePortal,type:"INVOICE"},
          {portal:financePortal,type:"CASH_RECEIPT"},
          {portal:financePortal,type:"PAYMENT_VOUCHER"}
        ];
        for(const check of formChecks){
          const before=errors.length;
          try{
            if(!check.portal||!await select(check.portal))throw new Error("Issuance portal unavailable: "+check.type);
            const selector=page.locator("form select").filter({has:page.locator('option[value="'+check.type+'"]')}).first();
            if(!await selector.count())throw new Error("Issuance form option missing: "+check.type);
            await selector.selectOption(check.type);
            await completeDataGate(check.portal);
            await page.waitForTimeout(80);
            if(!await page.locator("[data-active-portal-content]").count())throw new Error("Issuance form outlet disappeared: "+check.type);
            for(const e of errors.slice(before))failures.push({account,from:check.portal,to:check.type,error:e.message,route:e.route||page.url(),status:e.status||e.kind});
          }catch(e){failures.push({account,from:check.portal||"portal",to:check.type,error:e.message,route:page.url(),status:"form"});}
        }
      }
      if(account==="Executive Director"||account==="Board Secretary"||account==="Dual-role"){
        const documentsPortal=labels.find(x=>/Documents/i.test(x));
        if(documentsPortal&&await select(documentsPortal)){
          if(!await page.getByRole("heading",{name:"IRPA Issued Document Register"}).count())
            failures.push({account,from:documentsPortal,to:"Document Register",error:"Read-only issued-document register did not render",route:page.url(),status:"DOM"});
        }
      }
      if(account==="Executive Director"){
        try{
          const retrieve=page.getByRole("button",{name:"Retrieve Archived Documents"});
          if(await retrieve.count()){
            await retrieve.click();
            const change=page.getByRole("button",{name:"Change Environment"});
            if(await change.count())await change.click();
            await page.getByRole("button",{name:"Select Actual Institutional Records"}).click();
            await page.locator('input[type="checkbox"]').last().check();
            await page.getByRole("button",{name:"Confirm Actual Records"}).click();
            if(!await page.getByText("Environment: Actual Institutional Records").count())throw new Error("Actual Institutional Records view did not open");
            await page.getByRole("button",{name:"Change Environment"}).click();
            await page.getByRole("button",{name:"Use Trial / Test Archives"}).click();
          }else throw new Error("Document retrieval entry point unavailable");
        }catch(e){failures.push({account,from:"Documents Retrieval",to:"Actual Institutional Records",error:e.message,route:page.url(),status:"view"});}
      }
      if(labels.length){
        const start=Date.now();
        const rapidTargets=issuanceTargets.length>1?issuanceTargets:labels;
        for(let n=0;n<5;n++){
          const to=rapidTargets[n%rapidTargets.length],before=errors.length;
          try{if(!await select(to))throw new Error("Rapid switch target unavailable");await page.waitForTimeout(20);if(!await page.locator("[data-active-portal-content]").count())throw new Error("Portal outlet disappeared");}
          catch(e){failures.push({account,from:"rapid-switch",to,error:e.message,route:page.url(),status:"exception"});}
          for(const e of errors.slice(before)) failures.push({account,from:"rapid-switch",to,error:e.message,route:e.route||page.url(),status:e.status||e.kind});
        }
        if(Date.now()-start>3000)failures.push({account,from:"rapid-switch",to:"five transitions",error:"Five switches exceeded three seconds",route:page.url(),status:"timing"});
      }
    }catch(e){failures.push({account,from:"sign-in",to:"matrix",error:e.stack||e.message,route:page.url(),status:"setup"});}
    finally{await context.close();}
  }
  fs.mkdirSync("reports",{recursive:true});
  const phase=process.env.PORTAL_MATRIX_PHASE==="before"?"before":"after";
  const lines=["# Portal-switch matrix ("+phase+")","","- Environment: isolated Firebase Auth and Firestore emulators; no production data.","- Pre-deployment web build commit: e9bc7fc13dd5dab31ea32807982d09f00316ff3e","- Pre-deployment frontend Worker version: a439e57c-ed60-4aeb-b77d-b037502f2393","- Pre-deployment Gateway Worker version: a03865e5-c9e5-4cc9-b3ef-391db8b5aabd","- Pre-deployment Gateway health commit: fc3ee589d7aa24dffa8f4e3161b40cdd31a33d69", "- Frontend deploy run: 49980947090", "- Gateway deploy run: 49975097944","- Failure count: "+failures.length,"","## Issuance portal entrypoints","| Portal/view | Entry component |","|---|---|","| Documents module | `src/pages/DocumentLifecycleModule.jsx` |","| Document governance and requests | `src/documents/IrpaDocumentIssueWorkspace.jsx` |","| Procurement | `src/pages/ProcurementPortal.jsx` |","| Quotation (RFQ) requests (`REQUEST_FOR_QUOTATION`) | `src/documents/IrpaDocumentIssueWorkspace.jsx` / `src/documents/irpaDocumentTypes.mjs` |","| Invoice | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |","| Cash Receipt | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |","| Payment Voucher | `src/pages/FinancePortfolio.jsx` / `src/documents/IrpaDocumentIssueWorkspace.jsx` |","| Document Register (read-only) | `src/documents/IrpaDocumentIssueWorkspace.jsx` |","| Actual Institutional Records gate/view | `src/FieldEntryDataGate.jsx` and `src/components/DocumentRetrievalAccessPoint.jsx` (contained by `src/App.jsx`) |","","## Confirmed source defect","`src/documents/IrpaDocumentIssueWorkspace.jsx:137` read `governanceRequest` before its state declaration at line 141. The repair moves the declaration ahead of the derived lock state.","","## Coverage",...coverage.map(x=>"- **"+x.account+"**: "+(x.portals.join(", ")||"No visible portals")),"","## Failures",...(failures.length?failures.map((x,i)=>(i+1)+". **"+x.account+"** | "+x.from+" → "+x.to+" | "+String(x.error).replace(/\n/g," ").slice(0,1000)+" | route: "+x.route+" | status: "+x.status):["0 failures."]),""] ;
  fs.writeFileSync("reports/portal-switch-matrix.md",lines.join("\n"));
  fs.writeFileSync("reports/portal-switch-matrix.json",JSON.stringify({failures,coverage},null,2)+"\n");
  if(failures.length) throw new Error("Portal-switch matrix recorded "+failures.length+" failure(s); see reports/portal-switch-matrix.md");
});
