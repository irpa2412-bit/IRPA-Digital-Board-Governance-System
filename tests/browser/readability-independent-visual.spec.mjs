import {test,expect} from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import {mockAccessAuthoritySession} from "./helpers/mock-access-authority-session.mjs";
import {inspectPage,failures,coverage,blockedRequests} from "../../scripts/independent-visual-readability-engine.mjs";

const roles=[
 {role:"Administrator",email:"irpa-browser-fixture-admin@example.test",password:"FixtureOnly-Password-2026!"},
 {role:"Board Secretary / ED dual authority",email:"irpa-browser-fixture-two-role@example.test",password:"FixtureOnly-Authority-2026!",choice:"Board Secretary"},
 {role:"Board Secretary / ED / Administrator",email:"irpa-browser-fixture-multi-role@example.test",password:"FixtureOnly-Authority-2026!",choice:"Administrator"},
 {role:"Executive Director",email:"irpa-browser-fixture-one-role@example.test",password:"FixtureOnly-Authority-2026!",choice:"Executive Director"},
 {role:"Board Member",email:"irpa-startup-board@example.test",password:"FixtureOnly-Authority-2026!"},
 {role:"Programme Officer",email:"irpa-startup-staff@example.test",password:"FixtureOnly-Authority-2026!"}
];
const applicationRoles=["Accountant","Board Secretary","Communication & Media","Communication and Media","Communications & Media","Communications & Media Officer","Communications Manager","Communications Officer","Communications and Media","Community Development Director","Director Community Development","Director Environment","Director Field Operations","Director Finance & Administration","Director Finance and Administration","Director Human Resources","Director Internal Oversight","Director Livestock","Director Operations","Director Outreach","Director Research","Director of Finance and Administration","Director, Research, Statistics and Knowledge","Environment Director","Environment Officer","Executive Director","Field Assistant","Finance Manager","Finance Officer","Finance Personnel","GIS Officer","GIS Specialist","GIS Technician","HR Manager","IT Specialist","Information Technology Officer","Internal Oversight Director","Livestock Director","Media Manager","Media Officer","Monitoring & Evaluation Officer","Outreach Director","Procurement Manager","Procurement Officer","Procurement Team Member","Project Officer","Public Relations Officer","Rangeland Officer","Research Directorate Director","Research Manager","Research Officer","Research, Statistics & Knowledge Officer","Secretary to the Board"];
for(const role of applicationRoles){const slug=role.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");roles.push({role,email:"irpa-visual-role-"+slug+"@example.test",password:"FixtureOnly-Authority-2026!"})}
const expected=["IT Operations","Dashboard","Role Descriptions","Job Description Administration","Induction and Orientation","Induction Applications","Board Members Registration","Members & Personnel","Invitations","Meetings","Resolutions","Voting","Actions","Documents","Policies and Strategic Plans","Signature Platform","Decisions","Authorization & Approvals","Employee Payments","Research, Statistics and Knowledge","Finance Portfolio","Procurement","Reports","Audit Trail","Grant Intelligence & Funding Opportunities","Communication & Media","GIS Mapping","Downloads","Settings","Add Administrator","Department and Archive Registry","Department Portal Builder","External Auditor Portal","Auditors & Special Invitees","Administrative Profiles & Archives","Executive Director Oversight","Board Secretary Oversight","Meeting Room","Participants","My Documents","Department Documents","Shared With Me","Signing Workspace","Post-Signature Work","Final Archive","Upload Document","Retrieve Archived Documents"];
const loopback=new Set(["127.0.0.1","localhost","::1"]);
const visited=new Set();

async function login(page,fixture){
 await mockAccessAuthoritySession(page);
 await page.route("**/__irpa_gateway/**",async route=>{
  const request=route.request(),url=new URL(request.url()),routePath=url.pathname.replace(/^\/__irpa_gateway/,"");
  const send=(status,body)=>route.fulfill({status,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify(body)});
  if(request.method()==="OPTIONS")return send(204,{});
  if(request.method()!=="GET")return send(405,{ok:false,error:"Read-only independent visual audit fixture."});
  let payload={ok:true,items:[],records:[],tasks:[],data:[],requests:[],forms:[],notifications:[],attendants:[]};
  if(routePath.includes("/api/finance/portfolio/access")){
   const token=String(request.headers().authorization||"").replace(/^Bearer\s+/i,"");
   let claims={};try{claims=JSON.parse(Buffer.from(token.split(".")[1]||"","base64url").toString("utf8"))}catch{}
   const identity=String(claims.email||"").toLowerCase().replace(/[^a-z0-9]/g,"");
   if(!identity)return send(401,{ok:false,allowed:false,error:"Authentication is required."});
   if(identity.includes("executivedirector"))payload={ok:true,allowed:true,financeStaff:false,readOnly:true,roles:["Executive Director"],registerSources:["employees"],identityResolution:"ISOLATED_TEST_FIXTURE"};
   else if(identity.includes("internaloversight"))payload={ok:true,allowed:true,financeStaff:false,readOnly:true,roles:["Director Internal Oversight"],registerSources:["employees"],identityResolution:"ISOLATED_TEST_FIXTURE"};
   else if(identity.includes("finance")||identity.includes("account"))payload={ok:true,allowed:true,financeStaff:true,readOnly:false,roles:["Finance Officer"],registerSources:["employees"],identityResolution:"ISOLATED_TEST_FIXTURE"};
   else return send(403,{ok:false,allowed:false,financeStaff:false,error:"The isolated test identity has no Finance register role.",code:"FINANCE_REGISTER_ROLE_REQUIRED"});
  }else if(routePath.includes("/api/payment-sheets/authorisation-tasks"))payload={ok:true,authority:{role:"Executive Director",capacity:"EXECUTIVE_DIRECTOR"},tasks:[]};
  else if(routePath.includes("/api/payment-sheets/finance-tasks"))payload={ok:true,tasks:[]};
  else if(routePath.includes("/api/payment-sheets/finance-attendants"))payload={ok:true,attendants:[]};
  return send(200,payload);
 });
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(loopback.has(url.hostname))return route.fallback();
  // Open-Meteo is fulfilled locally: no request is allowed to leave the isolated browser.
  if(url.hostname==="api.open-meteo.com"&&url.pathname==="/v1/forecast"&&route.request().method()==="GET"){
   const days=["2026-12-29","2026-12-30","2026-12-31","2027-01-01"];
   return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
    current:{temperature_2m:24,relative_humidity_2m:60,apparent_temperature:25,weather_code:1,wind_speed_10m:8},
    daily:{time:days,weather_code:[1,2,1,3],temperature_2m_max:[29,28,30,27],temperature_2m_min:[19,20,19,18],precipitation_probability_max:[10,20,5,35]}
   })});
  }
  // Font Awesome is a static decorative dependency. Fulfil its stylesheet locally so the
  // audit remains fully offline and does not depend on a CDN or remote font files.
  if(url.hostname==="cdnjs.cloudflare.com"&&url.pathname==="/ajax/libs/font-awesome/7.3.1/css/all.min.css"&&route.request().method()==="GET"){
   return route.fulfill({status:200,contentType:"text/css",body:".fa-solid,.fa-regular,.fa-brands{display:inline-block;width:1em;height:1em;vertical-align:-.125em}.fa-solid::before,.fa-regular::before,.fa-brands::before{content:\"•\";display:inline-block;text-align:center;width:1em;height:1em}"});
  }
  blockedRequests.push({role:fixture.role,fixture:fixture.email,url:url.origin+url.pathname,method:route.request().method()});
  return route.abort("blockedbyclient");
 });
 await page.goto("/");
 await page.locator('.auth-card input[type="email"]').fill(fixture.email);
 await page.locator('.auth-card input[type="password"]').fill(fixture.password);
 await page.getByRole("button",{name:"Sign In Securely"}).click();
 const heading=page.locator(".topbar h2");
 const visualRoleFixture=fixture.email.startsWith("irpa-visual-role-");
 const authorityChoice=fixture.choice||(visualRoleFixture?fixture.role:null);
 if(authorityChoice){
  const gate=page.locator(".authority-capacity-gate");
  if(visualRoleFixture)await expect(gate,"each registered role fixture must select its own authority before portal inspection").toBeVisible({timeout:45000});
  else await expect.poll(async()=>await gate.isVisible().catch(()=>false)||(await heading.count())>0,{timeout:45000}).toBeTruthy();
  if(await gate.isVisible().catch(()=>false)){
   await gate.getByRole("radio",{name:authorityChoice,exact:true}).click();
   await gate.getByRole("button",{name:"Enter Authorized Pathway"}).click();
  }
 }
 await expect(heading).toContainText(/Dashboard|Portal/,{timeout:45000});
}
async function captureNavigationFailure(page,fixture,portal,reason){
 const dir="artifacts/independent-visual-readability";fs.mkdirSync(dir,{recursive:true});
 const key=(fixture.role+"_"+fixture.email+"_"+portal+"_NAV-FAIL").replace(/[^a-z0-9_-]/gi,"_");
 await page.evaluate(message=>{const n=document.createElement("div");n.textContent="VISUAL AUDIT FAIL: "+message;n.setAttribute("data-irpa-visual-audit-marker","true");n.style.cssText="position:fixed;z-index:2147483647;top:4px;left:4px;right:4px;padding:12px;background:#b00020;color:#fff;border:4px solid #fff;font:bold 16px sans-serif";document.body.append(n)},String(reason));
 await page.screenshot({path:path.join(dir,key+".png")});
 await page.evaluate(()=>document.querySelectorAll("[data-irpa-visual-audit-marker]").forEach(n=>n.remove()));
 return key+".png";
}
async function inspectCurrent(page,fixture,viewport,theme,name){
 await inspectPage(page,{role:fixture.role,fixture:fixture.email,portal:name,viewport,theme});
 visited.add(name);
}
async function openMobileNavigation(page){
 const nav=page.locator(".mobile-global-nav");
 if(!await nav.count())return null;
 await nav.getByRole("button",{name:"Portals"}).click();
 return page.getByRole("dialog",{name:"Mobile navigation"});
}
async function closeMobileNavigation(dialog,page){
 const close=dialog.getByRole("button",{name:"Close"});
 if(await close.count())await close.click();else await page.keyboard.press("Escape").catch(()=>{});
}
async function walkPortals(page,fixture,viewport,theme){
 const mobile=page.locator(".mobile-global-nav");
 if(await mobile.count()){
  let dialog=await openMobileNavigation(page);
  const parents=(await dialog.locator(".mobile-nav-sheet-list > button:not(.mobile-nav-subportal)").allTextContents()).map(v=>v.trim()).filter(Boolean);
  await closeMobileNavigation(dialog,page);
  for(const label of parents){
   try{
    dialog=await openMobileNavigation(page);
    const parent=dialog.locator(".mobile-nav-sheet-list > button:not(.mobile-nav-subportal)").filter({hasText:label}).first();
    await parent.click({timeout:2500});await page.waitForTimeout(120);
    const children=(await dialog.locator("button.mobile-nav-subportal").allTextContents()).map(v=>v.trim()).filter(Boolean);
    const title=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||label;
    await closeMobileNavigation(dialog,page);
    await inspectCurrent(page,fixture,viewport,theme,title+" · "+label);visited.add(title);
    for(const child of children){
     try{
      dialog=await openMobileNavigation(page);
      const parentAgain=dialog.locator(".mobile-nav-sheet-list > button:not(.mobile-nav-subportal)").filter({hasText:label}).first();
      await parentAgain.click({timeout:1800});await page.waitForTimeout(70);
      const sub=dialog.locator("button.mobile-nav-subportal").filter({hasText:child}).first();
      await sub.click({timeout:1800});await page.waitForTimeout(120);
      const childTitle=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||child;
      await inspectCurrent(page,fixture,viewport,theme,childTitle+" · "+child);visited.add(child);
      if(await dialog.count())await closeMobileNavigation(dialog,page);
     }catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:child,screen:child,viewport,theme,element:"mobile sub-portal navigation",ratio:null,reason:"Could not open/test: "+error.message,screenshot:await captureNavigationFailure(page,fixture,child,error.message)})}
    }
   }catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:label,screen:label,viewport,theme,element:"mobile portal navigation",ratio:null,reason:"Could not open/test: "+error.message,screenshot:await captureNavigationFailure(page,fixture,label,error.message)})}
  }
 }else{
  const select=page.locator(".desktop-webapp-navigation-roller select");
  if(await select.count()){
   const options=await select.locator("option").evaluateAll(items=>items.map(item=>({value:item.value,label:item.textContent.trim()})));
   for(const option of options){try{await select.selectOption(option.value);await page.waitForTimeout(120);const title=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||option.label;await inspectCurrent(page,fixture,viewport,theme,title+" · "+option.label);visited.add(option.label)}catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:option.label,screen:option.label,viewport,theme,element:"navigation select",ratio:null,reason:error.message,screenshot:await captureNavigationFailure(page,fixture,option.label,error.message)})}}
  }
 }
}
async function walkDesktopSidebar(page,fixture,viewport,theme){
 const sidebar=page.locator(".sidebar");
 if(!await sidebar.count())return;
 const parents=sidebar.locator(".nav-item:not(.nav-child)");
 const parentCount=await parents.count();
 for(let i=0;i<parentCount;i++){
  const parent=parents.nth(i);
  const label=(await parent.innerText().catch(()=>"")).replace(/[›⌄]/g,"").replace(/\s+/g," ").trim();
  if(!label||!await parent.isVisible().catch(()=>false))continue;
  try{
   await parent.click({timeout:2500});await page.waitForTimeout(100);
   const title=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||label;
   await inspectCurrent(page,fixture,viewport,theme,title+" · "+label);visited.add(title);
   const children=sidebar.locator(".nav-item.nav-child");
   const childLabels=(await children.allTextContents()).map(value=>value.replace(/\s+/g," ").trim()).filter(Boolean);
   for(const childLabel of childLabels){
    try{
     const child=sidebar.locator(".nav-item.nav-child").filter({hasText:childLabel}).first();
     if(!await child.isVisible().catch(()=>false))continue;
     await child.click({timeout:2500});await page.waitForTimeout(100);
     const childTitle=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||childLabel;
     await inspectCurrent(page,fixture,viewport,theme,childTitle+" · "+childLabel);visited.add(childTitle);
    }catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:childLabel,screen:childLabel,viewport,theme,element:"desktop sidebar sub-portal navigation",ratio:null,reason:"Could not open/test: "+error.message,screenshot:await captureNavigationFailure(page,fixture,childLabel,error.message)})}
   }
  }catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:label,screen:label,viewport,theme,element:"desktop sidebar portal navigation",ratio:null,reason:"Could not open/test: "+error.message,screenshot:await captureNavigationFailure(page,fixture,label,error.message)})}
 }
}
async function walkBackNext(page,fixture,viewport,theme){
 for(let i=0;i<60;i++){
  const back=page.locator('.page-back-next-navigation button[aria-label^="Back to "]').first();
  if(!await back.count()||await back.isDisabled())break;
  try{await back.click({timeout:1500});await page.waitForTimeout(80)}catch{break}
 }
 for(let i=0;i<60;i++){
  const next=page.locator('.page-back-next-navigation button[aria-label^="Next to "]').first();
  if(!await next.count()||await next.isDisabled())break;
  const label=(await next.getAttribute("aria-label")||"").replace(/^Next to /,"");
  try{
   await next.click({timeout:2500});await page.waitForTimeout(160);
   const title=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||label;
   await inspectCurrent(page,fixture,viewport,theme,title+" · "+label);visited.add(label);
  }catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:label,screen:label,viewport,theme,element:"page back/next navigator",ratio:null,reason:"Could not open/test: "+error.message,screenshot:await captureNavigationFailure(page,fixture,label,error.message)});break}
 }
 const select=page.locator(".desktop-webapp-navigation-roller select").first();
 if(await select.count()){
  const options=await select.locator("option").evaluateAll(items=>items.map(item=>({value:item.value,label:item.textContent.trim()})));
  for(const option of options){if(!option.value)continue;try{await select.selectOption(option.value);await page.waitForTimeout(100);const title=(await page.locator(".topbar h2").first().textContent().catch(()=>""))?.trim()||option.label;await inspectCurrent(page,fixture,viewport,theme,title+" · "+option.label);visited.add(option.label)}catch(error){failures.push({role:fixture.role,fixture:fixture.email,portal:option.label,screen:option.label,viewport,theme,element:"desktop sub-portal selector",ratio:null,reason:error.message,screenshot:await captureNavigationFailure(page,fixture,option.label,error.message)})}}
 }
}

test("proof: invisible sample fails while readable sample passes",async({page})=>{
 const prior=failures.length;
 await page.route("**/__readability-proof.html",route=>route.fulfill({status:200,contentType:"text/html",body:fs.readFileSync("tests/fixtures/readability-proof.html","utf8")}));
 await page.goto("/__readability-proof.html");
 const elements=await inspectPage(page,{role:"PROOF",fixture:"proof",portal:"Proof",viewport:"proof",theme:"light"});
 expect(elements.some(element=>element.text.includes("INTENTIONALLY INVISIBLE"))).toBeTruthy();
 expect(elements.some(element=>element.text.includes("READABLE SAMPLE"))).toBeTruthy();
 expect(failures.some(failure=>failure.fixture==="proof"&&failure.element.includes("#invisible-sample"))).toBeTruthy();
 expect(failures.some(failure=>failure.fixture==="proof"&&failure.element.includes("#readable-sample"))).toBeFalsy();
 failures.splice(prior);
});

for(const [index,fixture] of roles.entries()){
 test("role access and readability smoke: "+fixture.role+" ["+fixture.email+"]",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await login(page,fixture);
  await inspectCurrent(page,fixture,"mobile","light","Dashboard");
  await walkPortals(page,fixture,"mobile","light");
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({colorScheme:"dark"});
  await page.reload();
  await expect(page.locator(".topbar h2")).toContainText(/Dashboard|Portal/,{timeout:45000});
  await inspectCurrent(page,fixture,"desktop","dark","Dashboard");
  if(index===0){await walkBackNext(page,fixture,"desktop","dark");await walkDesktopSidebar(page,fixture,"desktop","dark");}
 });
}

test("complete portal, role-fixture and interaction-state coverage is mandatory",()=>{
 const uncoveredPortals=expected.filter(portal=>![...visited].some(value=>value.toLowerCase().includes(portal.toLowerCase())));
 const coveredFixtures=new Set(coverage.filter(item=>item.fixture&&item.fixture!=="proof").map(item=>item.fixture));
 const uncoveredFixtures=roles.filter(fixture=>!coveredFixtures.has(fixture.email)).map(fixture=>fixture.email);
 const uncoveredStates=coverage.filter(item=>item.fixture!=="proof").flatMap(item=>Object.entries(item.states||{}).filter(([state,status])=>!["tested","not-present"].includes(status)).map(([state,status])=>({fixture:item.fixture,portal:item.portal,state,status})));
 expect(uncoveredPortals,"Every registered portal must be opened and inspected").toEqual([]);
 expect(uncoveredFixtures,"Every declared application role must complete a browser session").toEqual([]);
 expect(uncoveredStates,"Every available interaction state must be measured or explicitly absent").toEqual([]);
 expect(failures,"All rendered readability failures must be repaired").toEqual([]);
 expect(blockedRequests,"No non-loopback browser requests are permitted").toEqual([]);
});

test.afterAll(()=>{
 const dir="artifacts/independent-visual-readability";fs.mkdirSync(dir,{recursive:true});
 const uncoveredPortals=expected.filter(portal=>![...visited].some(value=>value.toLowerCase().includes(portal.toLowerCase())));
 const coveredFixtures=new Set(coverage.filter(item=>item.fixture&&item.fixture!=="proof").map(item=>item.fixture));
 const uncoveredFixtures=roles.filter(fixture=>!coveredFixtures.has(fixture.email)).map(fixture=>fixture.email);
 const uncoveredStates=coverage.filter(item=>item.fixture!=="proof").flatMap(item=>Object.entries(item.states||{}).filter(([state,status])=>!["tested","not-present"].includes(status)).map(([state,status])=>({fixture:item.fixture,portal:item.portal,state,status})));
 for(const portal of uncoveredPortals)failures.push({role:"ALL ROLES",fixture:"",portal,screen:"not opened",viewport:"all",theme:"all",element:"portal coverage",ratio:null,reason:"NOT COVERED — portal was not opened",screenshot:coverage[0]?.screenshot||null});
 for(const fixture of uncoveredFixtures)failures.push({role:"ROLE FIXTURE",fixture,portal:"Role fixture",screen:"login",viewport:"mobile",theme:"light",element:"role browser session",ratio:null,reason:"ROLE NOT COVERED — login or browser audit did not complete",screenshot:null});
 for(const item of uncoveredStates)failures.push({role:"ROLE FIXTURE",fixture:item.fixture,portal:item.portal,screen:item.portal,viewport:"all",theme:"all",element:item.state,ratio:null,reason:"INTERACTION STATE NOT COVERED: "+item.status,screenshot:null});
 for(const request of blockedRequests)failures.push({role:request.role,fixture:request.fixture,portal:"Network",screen:"browser request",viewport:"all",theme:"all",element:request.url,ratio:null,reason:"Non-loopback request attempted: "+request.method,screenshot:null});
 const report={generatedAt:new Date().toISOString(),thresholds:{normal:"4.5:1",large:"3:1",minimumFont:"12px"},coverage,failures,blockedNetworkAttempts:blockedRequests,uncoveredPortals,uncoveredRoleFixtures:uncoveredFixtures,uncoveredStates};
 fs.writeFileSync(path.join(dir,"failure-register.json"),JSON.stringify(report,null,2)+"\n");
 fs.writeFileSync(path.join(dir,"failure-register.csv"),["role,fixture,portal,screen,viewport,theme,element,ratio,reason,screenshot",...failures.map(failure=>[failure.role,failure.fixture||"",failure.portal,failure.screen,failure.viewport||"",failure.theme||"",failure.element,failure.ratio??"",failure.reason,failure.screenshot??""].map(value=>'"'+String(value).replaceAll('"','""')+'"').join(","))].join("\n")+"\n");
 fs.writeFileSync(path.join(dir,"blocked-network-attempts.json"),JSON.stringify(blockedRequests,null,2)+"\n");
});
